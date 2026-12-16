// The worker's HTTP door: the shared secret, payload validation, the size gate, and
// the job-token guard on the two browser-facing routes. Nothing here reaches a valid
// job, so no clone ever starts.

process.env.WORKER_SHARED_SECRET = 'test-shared-secret';
process.env.FRONTEND_URL = 'http://app.test';

const { test, expect, beforeAll, afterAll } = require('bun:test');
const { app } = require('../src/server');
const jobs = require('../src/jobs');
const { MAX_REPO_KB } = require('../src/git');

let server;
let base;

beforeAll(async () => {
    await new Promise((resolve) => {
        server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => server.close());

const SHA = 'a'.repeat(40);
const valid = {
    owner: 'me',
    repo: 'app',
    branch: 'main',
    sizeKb: 1,
    token: 'gho_x',
    edits: { [SHA]: { message: 'feat: x' } },
};

function post(route, body, secret = 'test-shared-secret') {
    return fetch(`${base}${route}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(secret === null ? {} : { Authorization: `Bearer ${secret}` }),
        },
        body: JSON.stringify(body),
    });
}

test('health answers without a secret', async () => {
    const res = await fetch(`${base}/health`);
    expect(await res.json()).toEqual({ status: 'ok' });
});

test.each([
    ['/jobs', valid],
    ['/restores', { ...valid, backupRef: 'refs/backup/main-1' }],
    ['/backups', { owner: 'me', repo: 'app', token: 'gho_x' }],
])('POST %s without the shared secret is a 401', async (route, body) => {
    expect((await post(route, body, null)).status).toBe(401);
});

test('a wrong secret of the same length is still a 401', async () => {
    expect((await post('/jobs', valid, 'test-shared-secreT')).status).toBe(401);
});

test('a job with no edits is a 400 that names the problem', async () => {
    const res = await post('/jobs', { ...valid, edits: {} });
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.problems.join()).toContain('edits must not be empty');
});

test('a branch that could reach git as a flag is a 400 at the door', async () => {
    const res = await post('/jobs', { ...valid, branch: '--upload-pack=evil' });
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.problems.join()).toContain('Invalid branch');
});

test.each(['abc', 'A'.repeat(40), 'a'.repeat(41)])('expectedHead %p is a 400', async (expectedHead) => {
    expect((await post('/jobs', { ...valid, expectedHead })).status).toBe(400);
});

test('an unknown output mode is a 400', async () => {
    expect((await post('/jobs', { ...valid, output: 'email' })).status).toBe(400);
});

test('an oversized repo is a 413 with the size in the message, and no job is made', async () => {
    const res = await post('/jobs', { ...valid, sizeKb: MAX_REPO_KB + 1024 });
    const body = await res.json();

    expect(res.status).toBe(413);
    expect(body.error).toMatch(/MB limit/);
    expect(body.jobId).toBeUndefined();
});

test('a restore to any ref outside refs/backup/ is a 400', async () => {
    const res = await post('/restores', { ...valid, backupRef: 'refs/heads/main' });
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.problems.join()).toContain('not a restore point ref');
});

test('reading a job needs the secret, and an unknown id is a 404', async () => {
    const job = jobs.create();

    expect((await fetch(`${base}/jobs/${job.id}`)).status).toBe(401);

    const res = await fetch(`${base}/jobs/no-such-job`, {
        headers: { Authorization: 'Bearer test-shared-secret' },
    });
    expect(res.status).toBe(404);
});

test('a job reads back its status and events with the secret', async () => {
    const job = jobs.create();
    jobs.finish(job, 'noop');

    const res = await fetch(`${base}/jobs/${job.id}`, {
        headers: { Authorization: 'Bearer test-shared-secret' },
    });

    expect(await res.json()).toMatchObject({ jobId: job.id, status: 'noop' });
});

test('the event stream answers a wrong token with the same 404 as a missing job', async () => {
    const job = jobs.create();

    const wrong = await fetch(`${base}/jobs/${job.id}/events?token=nope`);
    const missing = await fetch(`${base}/jobs/no-such-job/events?token=nope`);

    expect(wrong.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await wrong.json()).toEqual(await missing.json());
});

test('the event stream replays a finished job and closes', async () => {
    const job = jobs.create();
    jobs.publish(job, 'progress', { phase: 'cloning' });
    jobs.finish(job, 'done', { newHead: SHA });

    const res = await fetch(`${base}/jobs/${job.id}/events?token=${job.token}`);
    const text = await res.text();

    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(text).toContain('event: progress');
    expect(text).toContain('event: done');
});

test('a push job has no artifact to download', async () => {
    const job = jobs.create();
    jobs.finish(job, 'done', { newHead: SHA });

    expect((await fetch(`${base}/jobs/${job.id}/artifact?token=${job.token}`)).status).toBe(404);
});

test('a malformed body is a plain 400, never a stack trace', async () => {
    const quiet = console.error;
    console.error = () => {};
    const res = await post('/jobs', 'not json at all');
    const text = await res.text();
    console.error = quiet;

    expect(res.status).toBe(400);
    expect(JSON.parse(text)).toEqual({ error: 'Bad request' });
    expect(text).not.toContain('at ');
    expect(text).not.toContain('node_modules');
});

test('a caller without the secret gets a 401 before its body is parsed', async () => {
    expect((await post('/jobs', 'not json at all', null)).status).toBe(401);
});

test('a message with no subject line is a 400', async () => {
    for (const message of ['', '   \n ', '\n\nbody kept', '  \r\nbody']) {
        const res = await post('/jobs', { ...valid, edits: { [SHA]: { message } } });
        expect(res.status).toBe(400);
    }
});

test.each(['a b@c.d', 'a@b@c', '@c.d', 'a@', '<a@c.d>', 'plain'])('authorEmail %p is a 400', async (authorEmail) => {
    const res = await post('/jobs', { ...valid, edits: { [SHA]: { authorEmail } } });
    expect(res.status).toBe(400);
});

test('a browser asking for an expired download gets a 410 page, an API call a JSON 404', async () => {
    const id = '00000000-0000-0000-0000-000000000000';
    const page = await fetch(`${base}/jobs/${id}/artifact?token=x`, { headers: { Accept: 'text/html,*/*' } });

    expect(page.status).toBe(410);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toContain('This download has expired');

    const api = await fetch(`${base}/jobs/${id}/artifact?token=x`, { headers: { Accept: 'application/json' } });
    expect(api.status).toBe(404);
});

test('a wrong token on a live job answers like an unknown id', async () => {
    const job = jobs.create();
    const page = await fetch(`${base}/jobs/${job.id}/artifact?token=nope`, { headers: { Accept: 'text/html' } });
    expect(page.status).toBe(410);

    const api = await fetch(`${base}/jobs/${job.id}/artifact?token=nope`, { headers: { Accept: 'application/json' } });
    expect(api.status).toBe(404);
});
