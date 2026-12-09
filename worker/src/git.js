const { spawn } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
// p-limit is ESM-only, so require() puts the function on .default.
const pLimit = require('p-limit').default;

// Every git process starts here. Arguments go in as an array, never a shell string.
// The token goes in through the environment, never argv or .git/config.

const WORK_ROOT = process.env.GIT_WORK_ROOT || path.join(os.tmpdir(), 'gitready');
// Downloads outlive the temp clone, so they live outside WORK_ROOT.
const ARTIFACT_ROOT = process.env.GIT_ARTIFACT_ROOT || path.join(os.tmpdir(), 'gitready-artifacts');
const MAX_CONCURRENT_JOBS = Number(process.env.GIT_MAX_CONCURRENT_JOBS || 2);
const MAX_REPO_KB = Number(process.env.GIT_MAX_REPO_KB || 512 * 1024);
const TIMEOUT_MS = Number(process.env.GIT_TIMEOUT_MS || 10 * 60 * 1000);
// Listing is a quick read, so it gets a few slots, a short queue and a short timeout.
const MAX_CONCURRENT_LISTS = Number(process.env.GIT_MAX_CONCURRENT_LISTS || 3);
const MAX_QUEUED_LISTS = Number(process.env.GIT_MAX_QUEUED_LISTS || 6);
const LIST_TIMEOUT_MS = Number(process.env.GIT_LIST_TIMEOUT_MS || 30 * 1000);
// Read at call time so a test can lower them.
const maxCommits = () => Number(process.env.GIT_MAX_COMMITS || 20000);
const maxOutputBytes = () => Number(process.env.GIT_MAX_OUTPUT_BYTES || 64 * 1024 * 1024);
const jobDeadlineMs = () => Number(process.env.GIT_JOB_DEADLINE_MS || 15 * 60 * 1000);
// Carries the running job's abort signal to every git call it makes.
const jobScope = new AsyncLocalStorage();

const SHA = /^[0-9a-f]{40}$/;
// A leading dot is legal on GitHub, as in ".github". "." and ".." are path steps.
const OWNER_OR_REPO = /^(?!\.\.?$)[A-Za-z0-9._][A-Za-z0-9._-]*$/;
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const BACKUP_REF = /^refs\/backup\/[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const JOB_ID = /^[0-9a-f-]{36}$/;

class GitError extends Error {
    constructor(subcommand, code, stderr) {
        super(`git ${subcommand} failed (exit ${code}): ${stderr.trim().slice(0, 500)}`);
        this.name = 'GitError';
        this.subcommand = subcommand;
        this.exitCode = code;
        this.stderr = stderr;
    }
}

// A failure whose message is safe to show the user as is.
class UserError extends Error {
    constructor(message) {
        super(message);
        this.name = 'UserError';
    }
}

// The branch is no longer where the caller planned it. Nothing was pushed.
class BranchMovedError extends UserError {
    constructor() {
        super('The branch changed on GitHub since you planned this. Nothing was pushed. Plan again.');
        this.name = 'BranchMovedError';
        this.code = 'branch-moved';
    }
}

// Thrown when the listing queue is full. The caller should retry shortly.
class BusyError extends Error {
    constructor() {
        super('Too many restore point lookups at once');
        this.name = 'BusyError';
    }
}

function isLeaseRejection(err) {
    return err instanceof GitError && /stale info|fetch first|non-fast-forward/i.test(err.stderr);
}

function check(pattern, value, label) {
    if (typeof value !== 'string' || !pattern.test(value)) {
        throw new Error(`Invalid ${label}`);
    }
    return value;
}

function assertShas(values, label) {
    values.forEach((value) => check(SHA, value, label));
    return values;
}

// The host's git config, such as credential helpers and insteadOf rules, must not
// reach a rewrite, so global and system config point at /dev/null.
function gitEnv(token) {
    const config = [];

    if (token) {
        const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
        config.push([
            'http.https://github.com/.extraHeader',
            `Authorization: Basic ${basic}`,
        ]);
    }

    const env = {
        PATH: process.env.PATH,
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_NOSYSTEM: '1',
        // Not os.devNull: Git for Windows rejects `\\.\nul` but accepts /dev/null.
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        GIT_CONFIG_COUNT: String(config.length),
    };

    config.forEach(([key, value], i) => {
        env[`GIT_CONFIG_KEY_${i}`] = key;
        env[`GIT_CONFIG_VALUE_${i}`] = value;
    });

    return env;
}

function run(args, { cwd, token, input, env, timeoutMs = TIMEOUT_MS, maxBytes = maxOutputBytes() } = {}) {
    const signal = jobScope.getStore()?.signal;

    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new GitError(args[0], -1, 'job deadline reached'));

        const child = spawn('git', args, {
            cwd,
            env: { ...gitEnv(token), ...env },
            timeout: timeoutMs,
        });

        const chunks = [];
        let total = 0;
        let stderr = '';
        let failure = null;

        const stop = (reason) => {
            failure ??= reason;
            child.kill('SIGKILL');
        };
        const onAbort = () => stop('job deadline reached');

        signal?.addEventListener('abort', onAbort, { once: true });

        child.stdout.on('data', (chunk) => {
            total += chunk.length;
            if (total > maxBytes) return stop(`output over ${maxBytes} bytes`);
            chunks.push(chunk);
        });
        child.stderr.on('data', (chunk) => {
            if (stderr.length < 64 * 1024) stderr += chunk;
        });

        child.on('error', (err) => {
            signal?.removeEventListener('abort', onAbort);
            reject(new GitError(args[0], -1, err.message));
        });
        child.on('close', (code, killSignal) => {
            signal?.removeEventListener('abort', onAbort);

            // Never put args or env in an error. Both can carry the token.
            if (failure) return reject(new GitError(args[0], -1, failure));
            if (killSignal) {
                return reject(
                    new GitError(args[0], -1, `timed out after ${timeoutMs}ms (${killSignal})`),
                );
            }
            if (code !== 0) return reject(new GitError(args[0], code, stderr));
            // Decoded once, so a multi-byte character split across chunks stays whole.
            resolve(Buffer.concat(chunks).toString('utf8'));
        });

        // git can exit before it reads stdin. The EPIPE that follows would crash the
        // worker, and the exit code already reports the outcome.
        child.stdin.on('error', () => {});
        child.stdin.end(input ?? '');
    });
}

// Caps parallel clones so two large repos cannot fill the disk at once.
const limit = pLimit(MAX_CONCURRENT_JOBS);

// Older git ignores GIT_CONFIG_GLOBAL/SYSTEM, so the host config would apply.
const MIN_GIT = [2, 32];

async function assertGitAvailable() {
    const version = (await run(['--version'])).trim();
    const [major, minor] = (version.match(/(\d+)\.(\d+)/) || []).slice(1).map(Number);

    if (!(major > MIN_GIT[0] || (major === MIN_GIT[0] && minor >= MIN_GIT[1]))) {
        throw new Error(`git ${MIN_GIT.join('.')} or newer is required, found: ${version}`);
    }

    return version;
}

// Empties rather than removes: in the container this is a mount point, and rm
// fails there with EBUSY.
async function emptyDir(dir) {
    await fs.mkdir(dir, { recursive: true });
    const entries = await fs.readdir(dir);
    await Promise.all(
        entries.map((name) => fs.rm(path.join(dir, name), { recursive: true, force: true }))
    );
}

async function sweepWorkRoot() {
    await emptyDir(WORK_ROOT);
}

// Returns the refusal message, or null when the repo fits.
function overSizeBudget(sizeKb) {
    if (!(sizeKb > MAX_REPO_KB)) return null;

    return (
        `Repository is ${Math.round(sizeKb / 1024)} MB, over the ` +
        `${Math.round(MAX_REPO_KB / 1024)} MB limit for a rewrite`
    );
}

// The HTTP layer calls this to answer 400 early. withRepo checks again, because it
// is the real boundary.
function validateTarget({ owner, repo, branch }) {
    check(OWNER_OR_REPO, owner, 'owner');
    check(OWNER_OR_REPO, repo, 'repo');
    check(BRANCH, branch, 'branch');
}

// `remote` is for tests only. No job payload sets it, so a job cannot redirect a push.
function remoteUrl({ owner, repo, remote }) {
    return remote ?? `https://github.com/${owner}/${repo}.git`;
}

// Clones into a temp folder, runs fn, and always deletes the folder.
async function withRepo({ token, owner, repo, branch, sizeKb, remote, onPhase }, fn) {
    validateTarget({ owner, repo, branch });

    const tooLarge = overSizeBudget(sizeKb);

    if (tooLarge) throw new UserError(tooLarge);

    // Report the wait, or it looks like a hung clone.
    if (limit.activeCount + limit.pendingCount >= limit.concurrency) onPhase?.('queued');

    return limit(async () => {
        onPhase?.('cloning');
        const dir = path.join(WORK_ROOT, crypto.randomUUID());
        const controller = new AbortController();
        let timer;
        // Rejects when the whole job outlives its deadline. The abort kills any git
        // child, and the finally below still removes the clone.
        const deadline = new Promise((_, reject) => {
            timer = setTimeout(() => {
                controller.abort();
                reject(
                    new UserError(
                        'This job took too long and was stopped. If it was pushing, check the branch on GitHub before trying again.',
                    ),
                );
            }, jobDeadlineMs());
        });
        deadline.catch(() => {});

        try {
            return await Promise.race([deadline, jobScope.run(controller, job)]);
        } finally {
            clearTimeout(timer);
            controller.abort();
            // Log, never throw: a throw here would hide the job's own error.
            await fs.rm(dir, { recursive: true, force: true }).catch((err) => {
                console.error('Failed to remove temp clone:', err.message);
            });
        }

        async function job() {
            await fs.mkdir(WORK_ROOT, { recursive: true });
            await run(
                [
                    'clone',
                    // A full clone on purpose. A blobless clone grows larger during the
                    // push, and a shallow push is unproven against GitHub.
                    '--bare',
                    '--single-branch',
                    '--no-tags',
                    '--branch',
                    branch,
                    remoteUrl({ owner, repo, remote }),
                    dir,
                ],
                { token },
            );
            await assertCloneSize(dir);

            return await fn({
                dir,
                readCommits: (options) => readCommits({ dir, branch, ...options }),
                fetchRef: (ref) => fetchRef({ dir, token, ref }),
                rewriteCommits: (options) => rewriteCommits({ dir, ...options }),
                applyRewrite: (options) => applyRewrite({ dir, token, branch, ...options }),
                packageBranch: (options) => packageBranch({ dir, branch, ...options }),
            });
        }
    });
}

// Messages contain newlines, so fields and records use control characters.
const FIELD = String.fromCharCode(31);
const RECORD = String.fromCharCode(30);
const LOG_FORMAT =
    ['%H', '%T', '%P', '%an', '%ae', '%aI', '%cn', '%ce', '%cI', '%B'].join(FIELD) + RECORD;

function parseCommits(stdout) {
    return stdout
        .split(RECORD)
        // Trim the start only. The message's trailing newline is part of the commit,
        // and trimming it would change the SHA of a date-only edit.
        .map((record) => record.trimStart())
        .filter((record) => record.length)
        .map((record) => {
            const [sha, tree, parents, an, ae, ad, cn, ce, cd, message] = record.split(FIELD);

            return {
                sha,
                parents: parents ? parents.split(' ').map((p) => ({ sha: p })) : [],
                commit: {
                    tree: { sha: tree },
                    message,
                    author: { name: an, email: ae, date: ad },
                    committer: { name: cn, email: ce, date: cd },
                },
            };
        });
}

// Edits arrive in UTC ("...Z"). Write them in the commit's own offset so the commit
// keeps its timezone. An edit with an explicit offset is kept as given.
function inOriginalOffset(date, original) {
    if (!/Z$/i.test(date)) return date;

    const match = /([+-])(\d{2}):(\d{2})$/.exec(original ?? '');
    const instant = Date.parse(date);
    if (!match || Number.isNaN(instant)) return date;

    const minutes = (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
    const local = new Date(instant + minutes * 60000).toISOString().slice(0, 19);

    return `${local}${match[1]}${match[2]}:${match[3]}`;
}

// An identity field lands inside a header line, so a newline or angle bracket would
// forge a header or a second identity.
function assertIdentity(value, label, { allowEmpty = false } = {}) {
    if (typeof value !== 'string' || /[\n\r\0<>]/.test(value) || (!allowEmpty && !value.length)) {
        throw new Error(`Invalid ${label} for a rewritten commit`);
    }
    return value;
}

// "2020-01-02T03:04:05+05:30" to "1577919845 +0530". A date without an offset is UTC.
function toGitDate(date) {
    const match =
        /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:(Z)|([+-])(\d{2}):?(\d{2}))?$/i.exec(
            String(date).trim(),
        );
    let instant;
    let sign = '+';
    let hh = '00';
    let mm = '00';

    if (match) {
        if (match[4]) [, , , , sign, hh, mm] = match;
        instant = Date.parse(`${match[1]}T${match[2]}${sign}${hh}:${mm}`);
    } else {
        instant = Date.parse(date);
    }

    if (Number.isNaN(instant)) throw new Error(`Invalid date for a rewritten commit: ${date}`);

    return `${Math.floor(instant / 1000)} ${sign}${hh}${mm}`;
}

function buildCommitObject({ tree, parents, author, committer, message }) {
    assertIdentity(author.name, 'author name');
    assertIdentity(author.email, 'author email', { allowEmpty: true });
    assertIdentity(committer.name, 'committer name');
    assertIdentity(committer.email, 'committer email', { allowEmpty: true });
    if (typeof message !== 'string' || message.includes('\0')) {
        throw new Error('Invalid message for a rewritten commit');
    }

    return [
        `tree ${tree}`,
        ...parents.map((sha) => `parent ${sha}`),
        `author ${author.name} <${author.email}> ${toGitDate(author.date)}`,
        `committer ${committer.name} <${committer.email}> ${toGitDate(committer.date)}`,
        '',
        message,
    ].join('\n');
}

// Returns the oldest edited commit and everything after it, oldest first. Every
// descendant of a rewritten commit gets a new SHA, edited or not. `head` is the tip
// the push leases against.
async function readCommits({ dir, branch, editShas, expectedHead }) {
    if (expectedHead && (await run(['rev-parse', branch], { cwd: dir })).trim() !== expectedHead) {
        throw new BranchMovedError();
    }

    // --topo-order puts every parent before its children. The default date order can
    // list a parent after its child on a branch with merges.
    const count = Number((await run(['rev-list', '--count', branch], { cwd: dir })).trim());

    if (count > maxCommits()) {
        throw new UserError(
            `This branch has more than ${maxCommits().toLocaleString('en-US')} commits, which is more than GitReady can rewrite.`,
        );
    }

    const all = (await run(['rev-list', '--topo-order', '--reverse', branch], { cwd: dir }))
        .trim()
        .split('\n');
    const known = new Set(all);
    const missing = [...editShas].filter((sha) => !known.has(sha));

    if (missing.length) {
        throw new Error(
            `${missing.length} edited commit(s) are no longer on ${branch}; rebuild the plan`,
        );
    }

    const oldest = all.find((sha) => editShas.has(sha));

    if (!oldest) return { commits: [], head: all[all.length - 1] };

    // Excluding `<sha>^@`, its parents, gives sha..head inclusive, even for a root.
    const stdout = await run(
        [
            'log',
            '--topo-order',
            '--reverse',
            `--format=${LOG_FORMAT}`,
            branch,
            '--not',
            `${oldest}^@`,
        ],
        { cwd: dir },
    );

    return { commits: parseCommits(stdout), head: all[all.length - 1] };
}

// Rebuilds each edited commit, and each commit whose parent moved, oldest first.
// Every rebuilt commit reuses its original tree, so file contents cannot change.
//
// A squashed commit gets no commit of its own. Its children adopt its parent through
// `folded`, and keep their own trees, which already hold its changes. Following parent
// links, not list order, keeps merges intact.
//
// Writes objects into the clone only. Returns a map of old SHA to new SHA.
async function rewriteCommits({ dir, commits, edits = new Map() }) {
    const map = new Map();
    // Squashed sha -> { parent a child adopts (null for a root), every sha folded in }.
    const folded = new Map();
    const unclaimed = new Set();

    for (const commit of commits) {
        const edit = edits.get(commit.sha);

        if (edit?.squash) {
            // Squashing a merge would drop one of its parent lines.
            if (commit.parents.length > 1) {
                throw new Error(`Cannot squash merge commit ${commit.sha}`);
            }

            const parent = commit.parents[0]?.sha;
            const below = folded.get(parent);

            folded.set(commit.sha, {
                parent: below ? below.parent : parent ? (map.get(parent) ?? parent) : null,
                shas: [...(below?.shas ?? []), commit.sha],
            });
            unclaimed.delete(parent);
            unclaimed.add(commit.sha);
            continue;
        }

        const originalParents = commit.parents.map((parent) => parent.sha);
        const absorbed = originalParents.flatMap((sha) => folded.get(sha)?.shas ?? []);
        // A Set: merging a squashed commit with its own parent would repeat a parent.
        const parents = [
            ...new Set(
                originalParents
                    .map((sha) => (folded.has(sha) ? folded.get(sha).parent : (map.get(sha) ?? sha)))
                    .filter(Boolean),
            ),
        ];
        const parentsMoved =
            parents.length !== originalParents.length ||
            parents.some((sha, i) => sha !== originalParents[i]);

        if (!edit && !parentsMoved) {
            map.set(commit.sha, commit.sha);
            continue;
        }

        const tree = check(SHA, commit.commit.tree.sha, 'tree sha');
        assertShas(parents, 'parent sha');

        const author = commit.commit.author;
        // When the author also committed, the committer follows the edit, or the old
        // email survives as committer. A separate committer, like web-flow, stays.
        const selfCommitted =
            commit.commit.committer.name === author.name &&
            commit.commit.committer.email.toLowerCase() === author.email.toLowerCase();
        const committer = {
            name: selfCommitted ? (edit?.authorName ?? author.name) : commit.commit.committer.name,
            email: selfCommitted ? (edit?.authorEmail ?? author.email) : commit.commit.committer.email,
            date: commit.commit.committer.date,
        };

        const authorDate = edit?.authorDate
            ? inOriginalOffset(edit.authorDate, author.date)
            : author.date;
        const committerDate = edit?.committerDate
            ? inOriginalOffset(edit.committerDate, committer.date)
            : edit?.authorDate
              ? authorDate
              : committer.date;

        // Written as raw text, because commit-tree strips "crud" like a trailing "."
        // from names and would change authors the user never edited.
        const raw = buildCommitObject({
            tree,
            parents,
            author: {
                name: edit?.authorName ?? author.name,
                email: edit?.authorEmail ?? author.email,
                date: authorDate,
            },
            committer: { ...committer, date: committerDate },
            message: edit?.message ?? commit.commit.message,
        });
        const stdout = await run(['hash-object', '-t', 'commit', '-w', '--stdin'], {
            cwd: dir,
            input: raw,
        });

        const newSha = check(SHA, stdout.trim(), 'rewritten sha');
        map.set(commit.sha, newSha);

        for (const sha of absorbed) map.set(sha, newSha);
        for (const sha of originalParents) unclaimed.delete(sha);
    }

    // The tip has no child to fold into, and dropping it would drop its tree.
    if (unclaimed.size) {
        throw new Error('Squash run has no survivor: the newest commit cannot be squash:true');
    }

    return map;
}

// The only step that writes to the remote. --atomic lands the backup and the branch
// together or not at all. The lease makes GitHub refuse if the branch moved since the
// clone. A fresh clone has no tracking state, so the lease names oldHead explicitly.
async function applyRewrite({ dir, token, branch, oldHead, newHead, kind = 'push' }) {
    check(SHA, oldHead, 'old head');
    check(SHA, newHead, 'new head');

    const backupRef = `refs/backup/${branch}-${Date.now()}${kind === 'restore' ? '-restore' : ''}`;

    await run(
        [
            'push',
            '--atomic',
            `--force-with-lease=refs/heads/${branch}:${oldHead}`,
            'origin',
            `${oldHead}:${backupRef}`,
            `${newHead}:refs/heads/${branch}`,
        ],
        { cwd: dir, token },
    );

    return backupRef;
}

function pushReadme(branch) {
    return [
        `This bundle holds your rewritten "${branch}" history.`,
        '',
        'Nothing has been pushed to GitHub. To apply it yourself, from a clone of the',
        'repo:',
        '',
        '  git bundle verify rewritten.bundle',
        `  git fetch rewritten.bundle ${branch}:${branch}-rewritten`,
        `  git switch ${branch}-rewritten        # look it over first`,
        `  git push --force-with-lease origin ${branch}-rewritten:${branch}`,
        '',
        'The force-with-lease refuses if the branch moved since, so a push from another',
        'machine in the meantime is not silently overwritten. Old commits stay reachable',
        'in existing clones until GitHub garbage-collects them.',
        '',
        'To keep the Verified badge, sign before you push. A rewritten commit is a new',
        'commit, and only your own key can sign it. If your git is set up to sign, run',
        'this after the fetch and before the push:',
        '',
        '  git fetch origin',
        `  sh sign.sh ${branch}-rewritten origin/${branch}`,
        '',
        'It signs every rewritten commit and keeps its files, message, author and dates.',
        'You become the committer, so user.email must be verified on your GitHub account.',
        '',
        "If this rewrite removed co-authors, GitHub keeps showing them in the repo's",
        'contributors list after the push, because that list is cached. It rebuilds when',
        'the default branch is renamed: rename it on GitHub, then rename it straight back.',
        '',
    ].join('\n');
}

// Takes the job's abort signal like run(), so a job past its deadline stops zipping.
function zipStored(zipPath, files) {
    const signal = jobScope.getStore()?.signal;

    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new Error('job deadline reached'));

        const child = spawn('zip', ['-q', '-0', '-j', zipPath, ...files], {
            stdio: 'ignore',
            timeout: TIMEOUT_MS,
        });
        const onAbort = () => child.kill('SIGKILL');

        signal?.addEventListener('abort', onAbort, { once: true });
        child.on('error', reject);
        child.on('close', (code) => {
            signal?.removeEventListener('abort', onAbort);
            code === 0 ? resolve() : reject(new Error(`zip failed (exit ${code})`));
        });
    });
}

const DEFAULT_MAX_ARTIFACT_BYTES = 2 * 1024 * 1024 * 1024;

// Read on every call, so a test or an operator change takes effect without a reload.
function maxArtifactBytes() {
    const value = Number(process.env.GIT_MAX_ARTIFACT_BYTES);
    return value > 0 ? value : DEFAULT_MAX_ARTIFACT_BYTES;
}

// Sums file sizes under a folder. A missing folder is zero bytes.
async function dirBytes(dir) {
    let entries;

    try {
        entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
        return 0;
    }

    const sizes = await Promise.all(
        entries.map(async (entry) => {
            const full = path.join(dir, entry.name);

            if (entry.isDirectory()) return dirBytes(full);
            return fs.stat(full).then((stat) => stat.size, () => 0);
        }),
    );

    return sizes.reduce((sum, size) => sum + size, 0);
}

function artifactBytes() {
    return dirBytes(ARTIFACT_ROOT);
}

// GitHub's reported size can lag the real one, so measure the clone itself.
async function assertCloneSize(dir) {
    const tooLarge = overSizeBudget((await dirBytes(dir)) / 1024);

    if (tooLarge) throw new UserError(tooLarge);
}

// Writes a bundle of the rewritten branch, zipped with push steps and sign.sh.
// Only the zip stays on disk. The bundle is stored uncompressed inside it, and
// openZipEntry serves the standalone .bundle download from there.
// `makeRoom(bytes)` evicts old downloads until `bytes` fit in the total budget.
async function packageBranch({ dir, branch, newHead, jobId, makeRoom }) {
    check(SHA, newHead, 'new head');
    check(JOB_ID, jobId, 'job id');

    const outDir = path.join(ARTIFACT_ROOT, jobId);
    await fs.mkdir(outDir, { recursive: true });

    try {
        // commit-tree left the branch on the old tip, so move it before bundling.
        await run(['update-ref', `refs/heads/${branch}`, newHead], { cwd: dir });

        const bundlePath = path.join(outDir, 'rewritten.bundle');
        await run(['bundle', 'create', bundlePath, branch], { cwd: dir });

        const bundleBytes = (await fs.stat(bundlePath)).size;
        const budget = maxArtifactBytes();

        if (bundleBytes > budget) {
            throw new UserError(
                `This download is ${Math.round(bundleBytes / 1048576)} MB, over the ` +
                    `${Math.round(budget / 1048576)} MB limit for a download`,
            );
        }

        // The bundle is already on disk, so the zip adds one more copy at the peak.
        await makeRoom?.(bundleBytes);
        if ((await artifactBytes()) + bundleBytes > budget) {
            throw new UserError('GitReady is busy with other downloads. Try again in a few minutes.');
        }

        const readmePath = path.join(outDir, 'README.txt');
        await fs.writeFile(readmePath, pushReadme(branch));
        // Force LF: a Windows checkout can add CRLF, and sh rejects it.
        const signScript = await fs.readFile(path.join(__dirname, 'sign.sh'), 'utf8');
        const signPath = path.join(outDir, 'sign.sh');
        await fs.writeFile(signPath, signScript.replace(/\r\n/g, '\n'));

        // zip streams from disk, where an in-memory zip could run a 1 GB box out of
        // memory. -0 skips compression, since a bundle is already compressed.
        const zipPath = path.join(outDir, 'rewritten.zip');
        await zipStored(zipPath, [bundlePath, readmePath, signPath]);
        await fs.rm(bundlePath, { force: true });
        // A job past its deadline has already failed, so its files would have no owner.
        if (jobScope.getStore()?.signal.aborted) throw new Error('job deadline reached');

        return { dir: outDir, zip: zipPath };
    } catch (err) {
        // A failed job gets no cleanup hook, so remove its files here.
        await removeArtifacts(jobId);
        throw err;
    }
}

// Finds a stored (uncompressed) entry in a zip and returns where its bytes sit, so
// the route can stream it without unpacking a second copy to disk.
async function openZipEntry(zipPath, name) {
    const handle = await fs.open(zipPath, 'r');

    try {
        const total = (await handle.stat()).size;
        const header = Buffer.alloc(30);
        let pos = 0;

        while (pos + 30 <= total) {
            await handle.read(header, 0, 30, pos);

            if (header.readUInt32LE(0) !== 0x04034b50) return null;

            const method = header.readUInt16LE(8);
            const size = header.readUInt32LE(18);
            const nameLen = header.readUInt16LE(26);
            const extraLen = header.readUInt16LE(28);
            const nameBuf = Buffer.alloc(nameLen);
            await handle.read(nameBuf, 0, nameLen, pos + 30);

            const start = pos + 30 + nameLen + extraLen;

            // Bit 3 means the sizes follow the data, so this header's size is not real.
            if (method !== 0 || size === 0xffffffff || header.readUInt16LE(6) & 0x8) return null;
            if (nameBuf.toString() === name) return { start, end: start + size - 1, size };

            pos = start + size;
        }

        return null;
    } finally {
        await handle.close();
    }
}

async function removeArtifacts(jobId) {
    if (!JOB_ID.test(jobId)) return;
    await fs.rm(path.join(ARTIFACT_ROOT, jobId), { recursive: true, force: true }).catch(() => {});
}

async function sweepArtifacts() {
    await emptyDir(ARTIFACT_ROOT);
}

const listLimit = pLimit(MAX_CONCURRENT_LISTS);

// Lists backups newest first with ls-remote, which needs no clone. Each call is a git
// process, so a full queue throws BusyError instead of piling up more.
async function listBackups({ token, owner, repo, remote }) {
    check(OWNER_OR_REPO, owner, 'owner');
    check(OWNER_OR_REPO, repo, 'repo');

    if (listLimit.pendingCount >= MAX_QUEUED_LISTS) throw new BusyError();

    const stdout = await listLimit(() =>
        run(['ls-remote', remoteUrl({ owner, repo, remote }), 'refs/backup/*'], {
            cwd: WORK_ROOT,
            token,
            timeoutMs: LIST_TIMEOUT_MS,
        }),
    );

    return stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const [sha, ref] = line.split(/\s+/);
            // Names are `refs/backup/<branch>-<ms>`, plus `-restore` for a restore. A
            // branch can hold dashes, so the timestamp is the last dash segment.
            const kind = ref.endsWith('-restore') ? 'restore' : 'push';
            const stamped = kind === 'restore' ? ref.slice(0, -'-restore'.length) : ref;
            const cut = stamped.lastIndexOf('-');
            const createdAt = Number(stamped.slice(cut + 1));

            return {
                ref,
                sha,
                branch: stamped.slice('refs/backup/'.length, cut),
                createdAt: Number.isFinite(createdAt) ? createdAt : null,
                kind,
            };
        })
        .filter((backup) => SHA.test(backup.sha) && BACKUP_REF.test(backup.ref))
        // Drops refs dated in the future, which would sort above every real backup.
        .filter((backup) => backup.createdAt === null || backup.createdAt <= Date.now() + 5 * 60 * 1000)
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

// The single-branch clone lacks the backup's commits, so fetch them.
async function fetchRef({ dir, token, ref }) {
    check(BACKUP_REF, ref, 'backup ref');

    await run(['fetch', '--no-tags', 'origin', `${ref}:${ref}`], { cwd: dir, token });

    return check(SHA, (await run(['rev-parse', ref], { cwd: dir })).trim(), 'backup sha');
}

module.exports = {
    GitError,
    UserError,
    BranchMovedError,
    MAX_CONCURRENT_JOBS,
    BusyError,
    isLeaseRejection,
    assertGitAvailable,
    sweepWorkRoot,
    sweepArtifacts,
    removeArtifacts,
    ARTIFACT_ROOT,
    artifactBytes,
    maxArtifactBytes,
    openZipEntry,
    assertCloneSize,
    validateTarget,
    overSizeBudget,
    withRepo,
    listBackups,
    readCommits,
    // For tests. Jobs reach these through withRepo.
    rewriteCommits,
    applyRewrite,
    fetchRef,
    packageBranch,
    run,
    MAX_REPO_KB,
};
