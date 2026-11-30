// The guards and readers in git.js that the pipeline tests pass through but never
// push on: target validation, the size gate, lease detection, and how readCommits and
// listBackups behave at their edges. Everything runs against local repos.

const { test, expect, setDefaultTimeout } = require('bun:test');

// Real clones and pushes run past bun's 5 second default under plain `bun test`.
setDefaultTimeout(30000);

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    GitError,
    isLeaseRejection,
    validateTarget,
    overSizeBudget,
    withRepo,
    listBackups,
    rewriteCommits,
    run,
    MAX_REPO_KB,
} = require('../src/git');

function git(dir, args) {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
}

/** A bare remote holding `messages.length` commits on main, oldest first. */
function seedRemote(messages) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-units-'));
    const work = path.join(root, 'work');
    const remote = path.join(root, 'remote.git');

    git(root, ['init', '-q', '--bare', remote]);
    git(root, ['init', '-q', '-b', 'main', work]);
    git(work, ['config', 'user.email', 'test@example.com']);
    git(work, ['config', 'user.name', 'Test']);

    const shas = messages.map((message, i) => {
        fs.writeFileSync(path.join(work, `f${i}.txt`), `${i}\n`);
        git(work, ['add', '.']);
        git(work, ['commit', '-q', '-m', message]);
        return git(work, ['rev-parse', 'HEAD']).trim();
    });
    git(work, ['push', '-q', remote, 'main']);

    return { root, work, remote, shas };
}

const target = (remote) => ({ token: null, owner: 'test', repo: 'repo', branch: 'main', sizeKb: 1, remote });

// --- validateTarget ---------------------------------------------------------------

test('ordinary owners, repos and branches pass', () => {
    expect(() => validateTarget({ owner: 'Visalan-H', repo: 'git.ready_2', branch: 'feature/x-1' })).not.toThrow();
    expect(() => validateTarget({ owner: 'o', repo: '.github', branch: 'main' })).not.toThrow();
});

test.each([
    ['owner', { owner: '-flag', repo: 'r', branch: 'main' }],
    ['owner', { owner: 'a b', repo: 'r', branch: 'main' }],
    ['repo', { owner: 'o', repo: '../etc', branch: 'main' }],
    ['repo', { owner: 'o', repo: '..', branch: 'main' }],
    ['repo', { owner: 'o', repo: '.', branch: 'main' }],
    ['branch', { owner: 'o', repo: 'r', branch: '--upload-pack=x' }],
    ['branch', { owner: 'o', repo: 'r', branch: 'main;rm' }],
    ['owner', { owner: undefined, repo: 'r', branch: 'main' }],
])('a %s that could reach git as a flag or path is refused', (field, spec) => {
    expect(() => validateTarget(spec)).toThrow(`Invalid ${field}`);
});

// --- overSizeBudget ---------------------------------------------------------------

test('a repo at the limit fits, one over is refused with real numbers', () => {
    expect(overSizeBudget(MAX_REPO_KB)).toBeNull();
    expect(overSizeBudget(MAX_REPO_KB + 1024)).toMatch(/^Repository is \d+ MB, over the \d+ MB limit/);
});

test('withRepo refuses an oversized repo before cloning anything', async () => {
    await expect(withRepo({ ...target('/nowhere'), sizeKb: MAX_REPO_KB + 1 }, async () => {})).rejects.toThrow(
        /over the/,
    );
});

test('a job waiting for a free clone slot reports queued, then cloning once it starts', async () => {
    const { remote } = seedRemote(['one']);
    const slots = Number(process.env.GIT_MAX_CONCURRENT_JOBS || 2);
    let release;
    const held = new Promise((resolve) => (release = resolve));
    const busy = Array.from({ length: slots }, () => withRepo(target(remote), () => held));

    const phases = [];
    const waiting = withRepo({ ...target(remote), onPhase: (phase) => phases.push(phase) }, async () => {});
    const queued = [...phases];

    release();
    await Promise.all([...busy, waiting]);
    expect(queued).toEqual(['queued']);
    expect(phases).toEqual(['queued', 'cloning']);
});

// --- isLeaseRejection -------------------------------------------------------------

test.each([
    ['! [rejected] main -> main (stale info)'],
    ['! [rejected] main -> main (fetch first)'],
    ['! [rejected] main -> main (non-fast-forward)'],
])('a push rejected with "%s" counts as a moved branch', (stderr) => {
    expect(isLeaseRejection(new GitError('push', 1, stderr))).toBe(true);
});

test('other git failures and plain errors are not lease rejections', () => {
    expect(isLeaseRejection(new GitError('push', 128, 'fatal: Authentication failed'))).toBe(false);
    expect(isLeaseRejection(new Error('stale info'))).toBe(false);
});

test('a git failure message names the subcommand and exit code, and caps stderr', () => {
    const err = new GitError('clone', 128, `fatal: ${'x'.repeat(1000)}`);
    expect(err.message).toStartWith('git clone failed (exit 128): fatal: ');
    expect(err.message.length).toBeLessThan(600);
});

// --- readCommits --------------------------------------------------------------------

test('scope starts at the oldest edited commit and runs to the head', async () => {
    const { root, remote, shas } = seedRemote(['one', 'two', 'three', 'four']);

    const { commits, head } = await withRepo(target(remote), ({ readCommits }) =>
        readCommits({ editShas: new Set([shas[2]]) }),
    );

    expect(head).toBe(shas[3]);
    expect(commits.map((c) => c.sha)).toEqual([shas[2], shas[3]]);
    fs.rmSync(root, { recursive: true, force: true });
});

test('editing the root commit rebuilds the whole history', async () => {
    const { root, remote, shas } = seedRemote(['one', 'two']);

    const { commits } = await withRepo(target(remote), ({ readCommits }) =>
        readCommits({ editShas: new Set([shas[0]]) }),
    );

    expect(commits.map((c) => c.sha)).toEqual(shas);
    expect(commits[0].parents).toEqual([]);
    fs.rmSync(root, { recursive: true, force: true });
});

test('an edit for a commit no longer on the branch stops the job before any rewrite', async () => {
    const { root, remote } = seedRemote(['one', 'two']);

    await expect(
        withRepo(target(remote), ({ readCommits }) => readCommits({ editShas: new Set(['f'.repeat(40)]) })),
    ).rejects.toThrow(/no longer on main; rebuild the plan/);
    fs.rmSync(root, { recursive: true, force: true });
});

test('commits read back with full metadata, multi-line messages intact', async () => {
    const { root, remote, shas } = seedRemote(['subject\n\nbody line one\nbody line two']);

    const { commits } = await withRepo(target(remote), ({ readCommits }) =>
        readCommits({ editShas: new Set([shas[0]]) }),
    );

    expect(commits[0].commit.message).toBe('subject\n\nbody line one\nbody line two\n');
    expect(commits[0].commit.author).toMatchObject({ name: 'Test', email: 'test@example.com' });
    expect(commits[0].commit.tree.sha).toMatch(/^[0-9a-f]{40}$/);
    fs.rmSync(root, { recursive: true, force: true });
});

test('a date-only edit keeps the message byte for byte', async () => {
    const { root, remote, shas } = seedRemote(['subject\n\nbody']);

    const message = await withRepo(target(remote), async ({ dir, readCommits }) => {
        const { commits } = await readCommits({ editShas: new Set([shas[0]]) });
        const map = await rewriteCommits({
            dir,
            commits,
            edits: new Map([[shas[0], { authorDate: '2024-01-15T09:30:00+05:30' }]]),
        });
        return git(dir, ['cat-file', '-p', map.get(shas[0])]).split('\n\n').slice(1).join('\n\n');
    });

    expect(message).toBe('subject\n\nbody\n');
    fs.rmSync(root, { recursive: true, force: true });
});

// --- listBackups --------------------------------------------------------------------

test('restore points list newest first, and dashed branch names survive the parse', async () => {
    const { root, work, remote, shas } = seedRemote(['one', 'two']);
    git(work, ['push', '-q', remote, `${shas[0]}:refs/backup/feature-x-1000`]);
    git(work, ['push', '-q', remote, `${shas[1]}:refs/backup/feature-x-3000`]);
    git(work, ['push', '-q', remote, `${shas[1]}:refs/backup/main-2000`]);

    const backups = await listBackups({ token: null, owner: 'test', repo: 'repo', remote });

    expect(backups.map((b) => b.createdAt)).toEqual([3000, 2000, 1000]);
    expect(backups[0]).toEqual({ ref: 'refs/backup/feature-x-3000', sha: shas[1], branch: 'feature-x', createdAt: 3000, kind: 'push' });
    fs.rmSync(root, { recursive: true, force: true });
});

test('a repo with no restore points lists none', async () => {
    const { root, remote } = seedRemote(['one']);
    expect(await listBackups({ token: null, owner: 'test', repo: 'repo', remote })).toEqual([]);
    fs.rmSync(root, { recursive: true, force: true });
});

test('git exiting before it reads its input does not crash the worker', async () => {
    // --version never reads stdin, so writing this much hits a closed pipe (EPIPE).
    const output = await run(['--version'], { input: 'x'.repeat(16 * 1024 * 1024) });
    expect(output).toStartWith('git version');
});

test('a restore backup parses its branch and kind, and a future-dated ref is dropped', async () => {
    const { root, work, remote, shas } = seedRemote(['one']);
    const future = Date.now() + 60 * 60 * 1000;
    git(work, ['push', '-q', remote, `${shas[0]}:refs/backup/feature-x-5000-restore`]);
    git(work, ['push', '-q', remote, `${shas[0]}:refs/backup/x-restore-4500`]);
    git(work, ['push', '-q', remote, `${shas[0]}:refs/backup/main-4000`]);
    git(work, ['push', '-q', remote, `${shas[0]}:refs/backup/main-${future}`]);

    const backups = await listBackups({ token: null, owner: 'test', repo: 'repo', remote });

    expect(backups).toEqual([
        { ref: 'refs/backup/feature-x-5000-restore', sha: shas[0], branch: 'feature-x', createdAt: 5000, kind: 'restore' },
        { ref: 'refs/backup/x-restore-4500', sha: shas[0], branch: 'x-restore', createdAt: 4500, kind: 'push' },
        { ref: 'refs/backup/main-4000', sha: shas[0], branch: 'main', createdAt: 4000, kind: 'push' },
    ]);
    fs.rmSync(root, { recursive: true, force: true });
});

async function datesAfter(edit) {
    const { root, remote, shas } = seedRemote(['subject']);
    const out = await withRepo(target(remote), async ({ dir, readCommits }) => {
        const { commits } = await readCommits({ editShas: new Set([shas[0]]) });
        commits[0].commit.author.date = '2024-01-15T23:30:00+05:30';
        commits[0].commit.committer.date = '2024-01-15T23:30:00+05:30';
        const map = await rewriteCommits({ dir, commits, edits: new Map([[shas[0], edit]]) });
        return git(dir, ['log', '-1', '--format=%aI|%cI', map.get(shas[0])]).trim();
    });
    fs.rmSync(root, { recursive: true, force: true });
    return out;
}

test('a Z date keeps the original commit offset', async () => {
    // 23:30 +0530 is 18:00Z, so one hour later is 19:00Z = 00:30 +0530 the next day.
    expect(await datesAfter({ authorDate: '2024-01-15T19:00:00Z' })).toBe(
        '2024-01-16T00:30:00+05:30|2024-01-16T00:30:00+05:30',
    );
});

test('an explicit offset in the edit is used as given', async () => {
    expect(await datesAfter({ authorDate: '2024-01-15T19:00:00+00:00' })).toBe(
        '2024-01-15T19:00:00+00:00|2024-01-15T19:00:00+00:00',
    );
});

test('a full listing queue throws BusyError instead of starting more git processes', async () => {
    const { root, remote } = seedRemote(['one']);
    const calls = Array.from({ length: 20 }, () =>
        listBackups({ token: null, owner: 'test', repo: 'repo', remote }),
    );
    const results = await Promise.allSettled(calls);
    const busy = results.filter((r) => r.status === 'rejected' && r.reason.name === 'BusyError');

    expect(busy.length).toBeGreaterThan(0);
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeGreaterThan(0);
    fs.rmSync(root, { recursive: true, force: true });
});
