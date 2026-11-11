// Live end-to-end run against real GitHub. Opt-in only: `bun test` never picks this
// file up, because it creates a private repository on the token owner's account.
//
// The pipeline tests cover the same code against a local bare remote. This covers what
// a local remote cannot: the HTTPS clone with the token header, GitHub accepting the
// atomic leased push, GitHub keeping refs/backup/*, and GitHub's own wording when a
// lease goes stale, which is what isLeaseRejection() has to match.
//
// Usage:
//   GITHUB_TOKEN=$(gh auth token) bun worker/test/live-github.js
//
// The token needs the repo scope. The script leaves the repository in place and prints
// its name, so the result can be inspected on github.com and deleted by hand.

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Before requiring git.js, which reads these at load. A private work root keeps this
// run clear of any worker already running on the machine.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-live-'));
process.env.GIT_WORK_ROOT = path.join(scratch, 'work');
process.env.GIT_ARTIFACT_ROOT = path.join(scratch, 'artifacts');
fs.mkdirSync(process.env.GIT_WORK_ROOT, { recursive: true });

const { withRepo, listBackups, isLeaseRejection } = require('../src/git');
const { runRewrite, runRestore } = require('../src/run');
const jobs = require('../src/jobs');

const token = process.env.GITHUB_TOKEN;
if (!token) {
    console.error('GITHUB_TOKEN is not set. Try: GITHUB_TOKEN=$(gh auth token) bun worker/test/live-github.js');
    process.exit(1);
}

const BRANCH = 'main';
const SEED = { name: 'Seed Person', email: 'seed@example.com' };
const FRIEND = { name: 'E2E Friend', email: 'friend@example.com' };
const NEW_DATE = '2024-01-15T09:30:00+05:30';

let failures = 0;

function check(label, ok, detail = '') {
    console.log(`${ok ? 'ok' : 'FAIL'}: ${label}${!ok && detail ? ` (${detail})` : ''}`);
    if (!ok) failures += 1;
}

async function api(method, route, body) {
    const res = await fetch(`https://api.github.com${route}`, {
        method,
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${method} ${route} failed: ${res.status} ${await res.text()}`);
    return res.json();
}

/** git with the token in the environment, the same way the worker passes it. */
function git(cwd, args, env = {}) {
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
    return execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: '0',
            GIT_CONFIG_COUNT: '1',
            GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
            GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
            ...env,
        },
    });
}

function commitAs(dir, file, message, who) {
    fs.writeFileSync(path.join(dir, file), `${file}\n`);
    git(dir, ['add', file]);
    git(dir, ['commit', '-q', '-m', message], {
        GIT_AUTHOR_NAME: who.name,
        GIT_AUTHOR_EMAIL: who.email,
        GIT_COMMITTER_NAME: who.name,
        GIT_COMMITTER_EMAIL: who.email,
    });
    return git(dir, ['rev-parse', 'HEAD']).trim();
}

/** Run a job driver to completion and return its terminal event. */
async function runJob(driver, spec) {
    const job = jobs.create();
    await driver(job, spec);
    return job.events[job.events.length - 1];
}

async function remoteHead(owner, repo) {
    return (await api('GET', `/repos/${owner}/${repo}/git/ref/heads/${BRANCH}`)).object.sha;
}

async function main() {
    const { login: owner } = await api('GET', '/user');
    const repo = `gitready-e2e-${Date.now()}`;

    await api('POST', '/user/repos', {
        name: repo,
        private: true,
        description: 'Throwaway repo for the GitReady live end-to-end test. Safe to delete.',
    });
    console.log(`created private repo ${owner}/${repo}`);

    // Seed three commits, all self-committed by one identity.
    const seed = path.join(scratch, 'seed');
    fs.mkdirSync(seed);
    git(seed, ['init', '-q', '-b', BRANCH]);
    const c1 = commitAs(seed, 'one.txt', 'first', SEED);
    const c2 = commitAs(seed, 'two.txt', 'wip', SEED);
    const c3 = commitAs(seed, 'three.txt', 'add the third file', SEED);
    git(seed, ['push', '-q', `https://github.com/${owner}/${repo}.git`, `${BRANCH}:${BRANCH}`]);
    const trees = [c1, c2, c3].map((sha) => git(seed, ['rev-parse', `${sha}^{tree}`]).trim());

    const spec = { token, owner, repo, branch: BRANCH, sizeKb: 1 };

    // 1. Push mode: a date, a message, and an author edit in one rewrite.
    const pushed = await runJob(runRewrite, {
        ...spec,
        edits: {
            [c1]: { authorDate: NEW_DATE },
            [c2]: { message: 'feat: add the second file' },
            [c3]: { authorName: FRIEND.name, authorEmail: FRIEND.email },
        },
    });
    check('rewrite job finishes as done', pushed.type === 'done', JSON.stringify(pushed));

    const log = await api('GET', `/repos/${owner}/${repo}/commits?sha=${BRANCH}&per_page=10`);
    const [n3, n2, n1] = log;
    check('github shows the rewritten head', (await remoteHead(owner, repo)) === pushed.newHead);
    check('every tree is byte-identical', [n1, n2, n3].every((c, i) => c.commit.tree.sha === trees[i]));
    check('the date edit landed', new Date(n1.commit.author.date).getTime() === new Date(NEW_DATE).getTime());
    check('the message edit landed', n2.commit.message === 'feat: add the second file');
    check('the author edit landed', n3.commit.author.name === FRIEND.name && n3.commit.author.email === FRIEND.email);
    check(
        'the committer followed the author edit',
        n3.commit.committer.name === FRIEND.name && n3.commit.committer.email === FRIEND.email,
        `${n3.commit.committer.name} <${n3.commit.committer.email}>`,
    );

    const backups = await listBackups({ token, owner, repo });
    check('github kept the restore point', backups.length === 1 && backups[0].sha === c3, JSON.stringify(backups));

    // 2. Download mode: packages the rewrite and leaves GitHub alone.
    const headBefore = await remoteHead(owner, repo);
    const downloaded = await runJob(runRewrite, {
        ...spec,
        output: 'download',
        edits: { [pushed.newHead]: { message: 'download only' } },
    });
    check('download job finishes as done', downloaded.type === 'done', JSON.stringify(downloaded));
    check('download mode leaves the remote untouched', (await remoteHead(owner, repo)) === headBefore);

    // 3. A real stale lease: someone pushes after the clone but before our push.
    const lease = await withRepo(spec, async ({ readCommits, rewriteCommits, applyRewrite }) => {
        const { commits, head } = await readCommits({ editShas: new Set([headBefore]) });
        const map = await rewriteCommits({ commits, edits: new Map([[headBefore, { message: 'racing edit' }]]) });

        // The "laptop push" lands on GitHub while this clone still holds the old head.
        git(seed, ['fetch', '-q', `https://github.com/${owner}/${repo}.git`, BRANCH]);
        git(seed, ['reset', '-q', '--hard', 'FETCH_HEAD']);
        commitAs(seed, 'four.txt', 'pushed from a laptop', SEED);
        git(seed, ['push', '-q', `https://github.com/${owner}/${repo}.git`, `${BRANCH}:${BRANCH}`]);

        try {
            await applyRewrite({ oldHead: head, newHead: map.get(head) });
            return { pushed: true };
        } catch (err) {
            return { pushed: false, matched: isLeaseRejection(err), stderr: err.stderr };
        }
    });
    check('github rejects the stale push', !lease.pushed);
    check("isLeaseRejection matches github's wording", lease.matched === true, lease.stderr?.trim());

    // 4. Restore to the first restore point, over the laptop commit.
    const restored = await runJob(runRestore, { ...spec, backupRef: backups[0].ref });
    check('restore job finishes as done', restored.type === 'done', JSON.stringify(restored));
    check('the branch is back on the original head', (await remoteHead(owner, repo)) === c3);
    check('the restore cut a restore point of its own', (await listBackups({ token, owner, repo })).length === 2);

    console.log(`\n${failures ? `${failures} check(s) failed` : 'all live checks passed'}`);
    console.log(`repo left in place for inspection: https://github.com/${owner}/${repo}`);
}

main()
    .catch((err) => {
        failures += 1;
        console.error('FAIL:', err.message);
    })
    .finally(() => {
        fs.rmSync(scratch, { recursive: true, force: true });
        process.exit(failures ? 1 : 0);
    });
