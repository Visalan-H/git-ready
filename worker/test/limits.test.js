// The launch guards: the commit cap, the output cap, the whole-job deadline, the
// per-user limit, and the full queue. Git runs against local repos. The HTTP guards
// swap in a driver that holds, so no clone starts.

process.env.WORKER_SHARED_SECRET = 'test-shared-secret';
process.env.FRONTEND_URL = 'http://app.test';

const { test, expect, beforeAll, afterAll, afterEach, setDefaultTimeout } = require('bun:test');

setDefaultTimeout(30000);

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, drivers } = require('../src/server');
const { withRepo, run, UserError, MAX_CONCURRENT_JOBS } = require('../src/git');
const { friendlyMessage } = require('../src/run');

function git(dir, args) {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
}

function seedRemote(count) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-limits-'));
    const work = path.join(root, 'work');
    const remote = path.join(root, 'remote.git');

    git(root, ['init', '-q', '--bare', remote]);
    git(root, ['init', '-q', '-b', 'main', work]);
    git(work, ['config', 'user.email', 'test@example.com']);
    git(work, ['config', 'user.name', 'Test']);

    for (let i = 0; i < count; i++) {
        git(work, ['commit', '-q', '--allow-empty', '-m', `c${i}`]);
    }
    git(work, ['push', '-q', remote, 'main']);

    return remote;
}

const target = (remote) => ({ token: null, owner: 'test', repo: 'repo', branch: 'main', sizeKb: 1, remote });

afterEach(() => {
    delete process.env.GIT_MAX_COMMITS;
    delete process.env.GIT_MAX_QUEUED_JOBS;
    delete process.env.GIT_JOB_DEADLINE_MS;
});

// --- git guards ---------------------------------------------------------------------

test('a branch over the commit cap is refused with a message the user sees', async () => {
    const remote = seedRemote(4);
    process.env.GIT_MAX_COMMITS = '3';

    const err = await withRepo(target(remote), ({ readCommits }) =>
        readCommits({ editShas: new Set() }),
    ).catch((e) => e);

    expect(err).toBeInstanceOf(UserError);
    expect(err.message).toBe('This branch has more than 3 commits, which is more than GitReady can rewrite.');
    expect(friendlyMessage(err, 'cloning')).toBe(err.message);
});

test('a branch at the commit cap still reads', async () => {
    const remote = seedRemote(3);
    process.env.GIT_MAX_COMMITS = '3';

    const { head } = await withRepo(target(remote), ({ readCommits }) =>
        readCommits({ editShas: new Set() }),
    );

    expect(head).toMatch(/^[0-9a-f]{40}$/);
});

test('git output past the cap kills the child and rejects without the output', async () => {
    const err = await run(['--version'], { maxBytes: 3 }).catch((e) => e);

    expect(err.name).toBe('GitError');
    expect(err.message).toContain('output over 3 bytes');
    expect(err.message).not.toContain('git version');
});

test('a multi-byte character survives being read in several chunks', async () => {
    const remote = seedRemote(1);
    const work = path.join(path.dirname(remote), 'work');
    const subject = 'ü'.repeat(70000);

    execFileSync('git', ['commit', '-q', '--allow-empty', '-F', '-'], { cwd: work, input: subject });

    const out = await run(['log', '-1', '--format=%s', 'HEAD'], { cwd: work });

    expect(out.trim()).toBe(subject);
});

test('a job past its deadline fails with a plain message and removes its clone', async () => {
    const remote = seedRemote(1);
    process.env.GIT_JOB_DEADLINE_MS = '200';
    let dir;

    const err = await withRepo(target(remote), async (ctx) => {
        dir = ctx.dir;
        await new Promise((resolve) => setTimeout(resolve, 2000));
    }).catch((e) => e);

    expect(err).toBeInstanceOf(UserError);
    expect(err.message).toMatch(/took too long/);
    expect(fs.existsSync(dir)).toBe(false);
});

// --- HTTP guards --------------------------------------------------------------------

let server;
let base;
const realDrivers = { ...drivers };
let release;
let held;

beforeAll(async () => {
    await new Promise((resolve) => {
        server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => {
    Object.assign(drivers, realDrivers);
    server.close();
});

function hold() {
    held = new Promise((resolve) => (release = resolve));
    drivers.rewrite = () => held;
}

const SHA = 'a'.repeat(40);
const valid = {
    owner: 'me',
    repo: 'app',
    branch: 'main',
    sizeKb: 1,
    token: 'gho_x',
    edits: { [SHA]: { message: 'feat: x' } },
};

const post = (body) =>
    fetch(`${base}/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-shared-secret' },
        body: JSON.stringify(body),
    });

test('a second job from the same user is a 429, and the slot frees when the first ends', async () => {
    hold();

    expect((await post({ ...valid, userId: '42' })).status).toBe(202);

    const second = await post({ ...valid, userId: '42' });
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ error: 'You already have a job running. Wait for it to finish.' });

    // Another user, and a caller with no userId, are not held back.
    expect((await post({ ...valid, userId: '43' })).status).toBe(202);

    release();
    await held;
    await new Promise((resolve) => setTimeout(resolve, 10));

    hold();
    expect((await post({ ...valid, userId: '42' })).status).toBe(202);
    release();
    await held;
    await new Promise((resolve) => setTimeout(resolve, 10));
});

test('a userId that is not a number is a 400', async () => {
    expect((await post({ ...valid, userId: 'abc' })).status).toBe(400);
});

test('a full queue answers 503 with Retry-After', async () => {
    hold();
    process.env.GIT_MAX_QUEUED_JOBS = '1';

    // The running slots plus one queued job.
    for (let i = 0; i < MAX_CONCURRENT_JOBS + 1; i++) {
        expect((await post(valid)).status).toBe(202);
    }

    const res = await post(valid);
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('30');
    expect(await res.json()).toEqual({ error: 'Busy, try again in a few seconds' });

    release();
    await held;
    await new Promise((resolve) => setTimeout(resolve, 10));
});

test('responses carry nosniff and no x-powered-by', async () => {
    const res = await fetch(`${base}/health`);

    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-powered-by')).toBeNull();
});
