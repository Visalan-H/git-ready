// The full rewrite pipeline against a local remote: clone, rewrite, atomic leased push,
// list backups, restore. rewrite.test.js covers rewriteCommits in isolation; this drives
// the real withRepo/applyRewrite/fetchRef/listBackups end to end with no network, using
// the test-only `remote` override so the clone and push target a bare repo on disk. Run
// with `bun test`.

const { test, expect, beforeAll, afterAll, setDefaultTimeout } = require('bun:test');

// Real clones and pushes run past bun's 5 second default under plain `bun test`.
setDefaultTimeout(30000);

const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    withRepo,
    listBackups,
    isLeaseRejection,
    BranchMovedError,
    sweepWorkRoot,
    removeArtifacts,
    openZipEntry,
} = require('../src/git');

function git(dir, args, env) {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: env ?? process.env });
}

const bases = [];

/**
 * A bare "remote" with a linear history pushed to it. `commits` is oldest first, each
 * { message, name?, email?, date? }. Returns the remote as a file:// URL plus the
 * original shas in the same order.
 */
function seedRemote(commits) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-pipeline-'));
    bases.push(base);

    const remote = path.join(base, 'remote.git');
    const work = path.join(base, 'work');
    execFileSync('git', ['init', '--bare', '-b', 'main', remote]);
    fs.mkdirSync(work);
    git(work, ['init', '-q', '-b', 'main']);

    const shas = [];
    commits.forEach((commit, i) => {
        fs.writeFileSync(path.join(work, `file-${i}.txt`), `${i}\n`);
        git(work, ['add', '.']);
        const stamp = commit.date ?? `2020-01-0${i + 1}T12:00:00+00:00`;
        git(work, ['commit', '-q', '-m', commit.message], {
            ...process.env,
            GIT_AUTHOR_NAME: commit.name ?? 'Seed',
            GIT_AUTHOR_EMAIL: commit.email ?? 'seed@example.com',
            GIT_AUTHOR_DATE: stamp,
            GIT_COMMITTER_NAME: 'Seed',
            GIT_COMMITTER_EMAIL: 'seed@example.com',
            GIT_COMMITTER_DATE: stamp,
        });
        shas.push(git(work, ['rev-parse', 'HEAD']).trim());
    });

    const url = pathToFileURL(remote).href;
    git(work, ['remote', 'add', 'origin', url]);
    git(work, ['push', '-q', 'origin', 'main']);
    return { remote: url, shas };
}

function remoteRef(remote, pattern) {
    return execFileSync('git', ['ls-remote', remote, pattern], { encoding: 'utf8' }).trim();
}

function remoteHead(remote) {
    return remoteRef(remote, 'refs/heads/main').split(/\s+/)[0];
}

// A stable target for a job: owner/repo pass validateTarget, and `remote` sends the clone
// and push to the local bare repo instead of github.com.
const target = (remote) => ({ token: null, owner: 'test', repo: 'repo', branch: 'main', sizeKb: 0, remote });

beforeAll(() => sweepWorkRoot());

afterAll(() => {
    for (const base of bases) fs.rmSync(base, { recursive: true, force: true });
    return sweepWorkRoot();
});

test('message edit clones, rewrites, and pushes the branch, cutting a backup', async () => {
    const { remote, shas } = seedRemote([{ message: 'first' }, { message: 'second' }]);
    const oldHead = shas[1];

    const backupRef = await withRepo(target(remote), async ({ readCommits, rewriteCommits, applyRewrite }) => {
        const { commits, head } = await readCommits({ editShas: new Set([oldHead]) });
        expect(head).toBe(oldHead);
        expect(commits.length).toBe(1); // only the tip is edited, so only it rebuilds

        const map = await rewriteCommits({
            commits,
            edits: new Map([[oldHead, { message: 'second, edited' }]]),
        });
        const newHead = map.get(head);
        expect(newHead).not.toBe(oldHead);

        return applyRewrite({ oldHead: head, newHead });
    });

    // The branch moved on the remote and the backup ref holds the pre-rewrite head.
    expect(remoteHead(remote)).not.toBe(oldHead);
    const backup = remoteRef(remote, 'refs/backup/*');
    expect(backup).toContain(oldHead);
    expect(backup).toContain(backupRef);
});

test('squash pushes a collapsed history to the remote', async () => {
    const { remote, shas } = seedRemote([
        { message: 'first' },
        { message: 'second' },
        { message: 'third' },
        { message: 'fourth' },
    ]);
    const [root, a, b, survivor] = shas;

    const newHead = await withRepo(target(remote), async ({ readCommits, rewriteCommits, applyRewrite }) => {
        const { commits, head } = await readCommits({ editShas: new Set([a, b, survivor]) });
        const map = await rewriteCommits({
            commits,
            edits: new Map([
                [a, { squash: true }],
                [b, { squash: true }],
                [survivor, { message: 'second through fourth, combined' }],
            ]),
        });
        const tip = map.get(head);
        await applyRewrite({ oldHead: head, newHead: tip });
        return tip;
    });

    // On the remote the run is gone: root plus the one survivor, folded onto root.
    expect(remoteHead(remote)).toBe(newHead);
    const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-verify-'));
    bases.push(clone);
    execFileSync('git', ['clone', '-q', remote, clone]);
    const log = git(clone, ['log', '--format=%H', 'main']).trim().split('\n');
    expect(log.length).toBe(2);
    expect(git(clone, ['rev-list', '--parents', '-n', '1', 'main']).trim().split(' ')[1]).toBe(root);
});

test('restore rolls the branch back to a backup and cuts a new one', async () => {
    const { remote, shas } = seedRemote([{ message: 'first' }, { message: 'second' }]);
    const originalHead = shas[1];

    // Rewrite once so there is a backup to restore from.
    await withRepo(target(remote), async ({ readCommits, rewriteCommits, applyRewrite }) => {
        const { commits, head } = await readCommits({ editShas: new Set([originalHead]) });
        const map = await rewriteCommits({
            commits,
            edits: new Map([[originalHead, { message: 'second, edited' }]]),
        });
        await applyRewrite({ oldHead: head, newHead: map.get(head) });
    });

    const movedHead = remoteHead(remote);
    expect(movedHead).not.toBe(originalHead);

    const backups = await listBackups({ token: null, owner: 'test', repo: 'repo', remote });
    expect(backups.length).toBeGreaterThan(0);
    const restorePoint = backups.find((b) => b.sha === originalHead);
    expect(restorePoint).toBeDefined();

    // Roll back: fetch the backup, then push it over the branch with the live lease.
    await withRepo(target(remote), async ({ readCommits, fetchRef, applyRewrite }) => {
        const { head } = await readCommits({ editShas: new Set() });
        const restored = await fetchRef(restorePoint.ref);
        expect(restored).toBe(originalHead);
        await applyRewrite({ oldHead: head, newHead: restored });
    });

    // The branch is back on the original commit, and the rollback cut its own backup.
    expect(remoteHead(remote)).toBe(originalHead);
    expect(remoteRef(remote, 'refs/backup/*').trim().split('\n').length).toBeGreaterThan(1);
});

test('a stale lease is rejected, nothing moves', async () => {
    const { remote, shas } = seedRemote([{ message: 'first' }, { message: 'second' }]);
    const staleHead = '0'.repeat(40); // a head the remote never had

    let rejected = false;
    await withRepo(target(remote), async ({ readCommits, rewriteCommits, applyRewrite }) => {
        const { commits, head } = await readCommits({ editShas: new Set([shas[1]]) });
        const map = await rewriteCommits({
            commits,
            edits: new Map([[shas[1], { message: 'second, edited' }]]),
        });
        try {
            // Lease against a head the branch is not on, so the server refuses the push.
            await applyRewrite({ oldHead: staleHead, newHead: map.get(head) });
        } catch (err) {
            rejected = isLeaseRejection(err);
        }
    });

    expect(rejected).toBe(true);
    expect(remoteHead(remote)).toBe(shas[1]); // untouched
});

test('a matching expectedHead reads the branch as before', async () => {
    const { remote, shas } = seedRemote([{ message: 'first' }, { message: 'second' }]);

    const { head } = await withRepo(target(remote), ({ readCommits }) =>
        readCommits({ editShas: new Set([shas[1]]), expectedHead: shas[1] }),
    );

    expect(head).toBe(shas[1]);
});

test('an expectedHead behind the tip fails as branch-moved', async () => {
    const { remote, shas } = seedRemote([{ message: 'first' }, { message: 'second' }]);

    const err = await withRepo(target(remote), ({ readCommits }) =>
        readCommits({ editShas: new Set([shas[0]]), expectedHead: shas[0] }),
    ).catch((e) => e);

    expect(err).toBeInstanceOf(BranchMovedError);
    expect(remoteHead(remote)).toBe(shas[1]);
});

test('an expectedHead whose edited commits were force-pushed away fails as branch-moved', async () => {
    const { remote, shas } = seedRemote([{ message: 'first' }, { message: 'second' }]);
    const work = path.join(bases[bases.length - 1], 'work');
    git(work, ['commit', '-q', '--amend', '-m', 'second, rewritten elsewhere']);
    git(work, ['push', '-q', '--force', 'origin', 'main']);

    const err = await withRepo(target(remote), ({ readCommits }) =>
        readCommits({ editShas: new Set([shas[1]]), expectedHead: shas[1] }),
    ).catch((e) => e);

    expect(err).toBeInstanceOf(BranchMovedError);
});

// The image installs zip and zipinfo. A dev box without them skips this test.
function hasZip() {
    try {
        execFileSync('zip', ['-v'], { stdio: 'ignore' });
        execFileSync('zipinfo', ['-v'], { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
}

test.skipIf(!hasZip())('download mode packages the rewrite as a bundle and zip, and leaves the remote alone', async () => {
    const { remote, shas } = seedRemote([{ message: 'first' }, { message: 'second' }]);
    const oldHead = shas[1];
    const jobId = crypto.randomUUID();

    const artifacts = await withRepo(target(remote), async ({ readCommits, rewriteCommits, packageBranch }) => {
        const { commits, head } = await readCommits({ editShas: new Set([oldHead]) });
        const map = await rewriteCommits({
            commits,
            edits: new Map([[oldHead, { message: 'second, edited' }]]),
        });
        return { ...(await packageBranch({ newHead: map.get(head), jobId })), newHead: map.get(head) };
    });

    // The remote never moved: download mode does not touch GitHub.
    expect(remoteHead(remote)).toBe(oldHead);

    // The bundle reconstructs the rewritten history: cloning from it lands the branch on
    // the new head with the edited message.
    // Only the zip stays on disk: the standalone bundle is deleted after zipping.
    expect(fs.existsSync(path.join(artifacts.dir, 'rewritten.bundle'))).toBe(false);
    const entry = await openZipEntry(artifacts.zip, 'rewritten.bundle');
    const bundlePath = path.join(os.tmpdir(), `gitready-${jobId}.bundle`);
    fs.writeFileSync(bundlePath, fs.readFileSync(artifacts.zip).subarray(entry.start, entry.end + 1));
    bases.push(bundlePath);
    const restored = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-frombundle-'));
    bases.push(restored);
    execFileSync('git', ['clone', '-q', '--branch', 'main', bundlePath, restored]);
    expect(git(restored, ['rev-parse', 'HEAD']).trim()).toBe(artifacts.newHead);
    expect(git(restored, ['log', '-1', '--format=%B', 'HEAD'])).toBe('second, edited\n');

    // The zip carries the bundle plus the human-readable push instructions, flat. The
    // bundle is stored as is: it is already compressed, and deflating it again costs
    // memory and time for nothing.
    const listing = execFileSync('zipinfo', [artifacts.zip], { encoding: 'utf8' });
    const entries = execFileSync('zipinfo', ['-1', artifacts.zip], { encoding: 'utf8' }).trim().split('\n');
    expect(entries.sort()).toEqual(['README.txt', 'rewritten.bundle', 'sign.sh']);
    expect(listing).toMatch(/ stor .*rewritten\.bundle/);

    await removeArtifacts(jobId);
    expect(fs.existsSync(artifacts.zip)).toBe(false);
});

test('a failed packaging leaves no artifact directory behind', async () => {
    const { remote } = seedRemote([{ message: 'first' }]);
    const jobId = crypto.randomUUID();
    const artifactRoot = process.env.GIT_ARTIFACT_ROOT || path.join(os.tmpdir(), 'gitready-artifacts');

    // A well-formed sha that is not in the repo, so update-ref fails after the artifact
    // directory exists.
    const packaging = withRepo(target(remote), ({ packageBranch }) =>
        packageBranch({ newHead: 'f'.repeat(40), jobId }),
    );

    await expect(packaging).rejects.toThrow('update-ref');
    expect(fs.existsSync(path.join(artifactRoot, jobId))).toBe(false);
});
