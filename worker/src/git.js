const { spawn } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
// p-limit is ESM-only; Node 22 and Bun both require() it fine, but the interop
// lands the callable on .default.
const pLimit = require('p-limit').default;

// Every git subprocess in the system is spawned from this module (PRD 2.3). Two rules
// hold everywhere below: arguments go in as an array, never a shell string, and the
// token goes in through the environment, never argv and never .git/config.
//
// The token arrives already decrypted: the API decrypts it and sends it in the job
// payload, so ENCRYPTION_KEY never reaches this box and nothing here can read the
// database. See PRD 2.2.

const WORK_ROOT = process.env.GIT_WORK_ROOT || path.join(os.tmpdir(), 'gitready');
// Download-mode artifacts live here, not under WORK_ROOT: the temp clone is deleted the
// moment the rewrite finishes, but a bundle has to outlive it until the browser fetches it.
const ARTIFACT_ROOT = process.env.GIT_ARTIFACT_ROOT || path.join(os.tmpdir(), 'gitready-artifacts');
const MAX_CONCURRENT_JOBS = Number(process.env.GIT_MAX_CONCURRENT_JOBS || 2);
const MAX_REPO_KB = Number(process.env.GIT_MAX_REPO_KB || 512 * 1024);
const TIMEOUT_MS = Number(process.env.GIT_TIMEOUT_MS || 10 * 60 * 1000);

const SHA = /^[0-9a-f]{40}$/;
// A leading dot is legal on GitHub, as in ".github". "." and ".." are path steps.
const OWNER_OR_REPO = /^(?!\.\.?$)[A-Za-z0-9._][A-Za-z0-9._-]*$/;
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const BACKUP_REF = /^refs\/backup\/[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const JOB_ID = /^[0-9a-f-]{36}$/; // crypto.randomUUID, and the only thing that names an artifact dir

class GitError extends Error {
    constructor(subcommand, code, stderr) {
        super(`git ${subcommand} failed (exit ${code}): ${stderr.trim().slice(0, 500)}`);
        this.name = 'GitError';
        this.subcommand = subcommand;
        this.exitCode = code;
        this.stderr = stderr;
    }
}

/** The remote branch moved since the plan was built — the lease did its job. */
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

/**
 * Config git reads from the environment rather than from any file on disk.
 * GIT_CONFIG_GLOBAL/SYSTEM point at /dev/null so the host's own git config — user
 * identity, credential helpers, insteadOf rewrites — cannot influence a rewrite.
 */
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
        // Literal '/dev/null', not os.devNull: on Windows the latter is `\\.\nul`,
        // which Git for Windows rejects outright ("unable to access"). It
        // understands the POSIX path on both platforms.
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

function run(args, { cwd, token, input, env } = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn('git', args, {
            cwd,
            env: { ...gitEnv(token), ...env },
            timeout: TIMEOUT_MS,
        });

        let stdout = '';
        let stderr = '';

        child.stdout.on('data', (chunk) => {
            stdout += chunk;
        });
        child.stderr.on('data', (chunk) => {
            stderr += chunk;
        });

        child.on('error', (err) => reject(new GitError(args[0], -1, err.message)));
        child.on('close', (code, signal) => {
            // Never surface args or env here — both can carry the token.
            if (signal) {
                // spawn's timeout kills with a signal and reports a null exit code,
                // which would otherwise read as "exit null" and look like a crash.
                return reject(
                    new GitError(args[0], -1, `timed out after ${TIMEOUT_MS}ms (${signal})`),
                );
            }
            if (code !== 0) return reject(new GitError(args[0], code, stderr));
            resolve(stdout);
        });

        // git can exit before reading its input. The write then fails with EPIPE, and
        // an unhandled error on the pipe would take the whole worker down. The exit
        // code above already reports the outcome.
        child.stdin.on('error', () => {});
        child.stdin.end(input ?? '');
    });
}

// Clones are the only expensive thing this box does. Cap them so two large repos
// cannot fill the disk at once.
const limit = pLimit(MAX_CONCURRENT_JOBS);

// --- lifecycle -------------------------------------------------------------

// 2.32 introduced GIT_CONFIG_GLOBAL/SYSTEM. On older git those are ignored rather
// than rejected, so the host's own gitconfig would silently apply to every rewrite.
const MIN_GIT = [2, 32];

async function assertGitAvailable() {
    const version = (await run(['--version'])).trim();
    const [major, minor] = (version.match(/(\d+)\.(\d+)/) || []).slice(1).map(Number);

    if (!(major > MIN_GIT[0] || (major === MIN_GIT[0] && minor >= MIN_GIT[1]))) {
        throw new Error(`git ${MIN_GIT.join('.')} or newer is required, found: ${version}`);
    }

    return version;
}

/**
 * Nothing under the work root is ever meant to survive a request, so anything
 * present at boot is debris from a crash or a hard kill.
 */
// Empties the directory rather than removing it: in the container it is a volume
// mount point, and rm on a mount point fails with EBUSY.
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

/**
 * Whether a repo is over the disk budget, as a message, or null when it fits.
 *
 * Shared with the HTTP layer so the refusal happens at the door with the real number
 * (PRD 4.4) rather than as a failure event after a job id was already handed out —
 * and so the limit and its wording have exactly one definition.
 */
function overSizeBudget(sizeKb) {
    if (!(sizeKb > MAX_REPO_KB)) return null;

    return (
        `Repository is ${Math.round(sizeKb / 1024)} MB, over the ` +
        `${Math.round(MAX_REPO_KB / 1024)} MB limit for a rewrite`
    );
}

/**
 * The same format checks withRepo enforces, callable before a job is accepted.
 *
 * This module stays the single source of truth for what may reach a git argv; the
 * HTTP layer calls this so a malformed target fails as a 400 at the door rather than
 * as a failure event after a job id has already been handed out. withRepo repeats
 * the checks regardless — it is the actual boundary, and it does not get to assume
 * anyone called ahead.
 */
function validateTarget({ owner, repo, branch }) {
    check(OWNER_OR_REPO, owner, 'owner');
    check(OWNER_OR_REPO, repo, 'repo');
    check(BRANCH, branch, 'branch');
}

/**
 * The remote a job clones and pushes to. Production always builds the github.com URL
 * from owner/repo; `remote` is a test-only override so the rewrite and restore paths can
 * run against a local path with no network. It is never read from a job payload (run.js
 * and server.js pass owner/repo, never remote), so a job cannot redirect the worker.
 */
function remoteUrl({ owner, repo, remote }) {
    return remote ?? `https://github.com/${owner}/${repo}.git`;
}

/**
 * Clone into a scratch directory, hand it to `fn`, and delete it — whatever happens.
 * Nothing reaches the remote until applyRewrite, so an abort here costs a directory.
 */
async function withRepo({ token, owner, repo, branch, sizeKb, remote, onPhase }, fn) {
    validateTarget({ owner, repo, branch });

    const tooLarge = overSizeBudget(sizeKb);

    if (tooLarge) throw new Error(tooLarge);

    // Every slot is taken, so this job waits. Without saying so, the wait reads as a
    // clone that hangs.
    if (limit.activeCount + limit.pendingCount >= limit.concurrency) onPhase?.('queued');

    return limit(async () => {
        onPhase?.('cloning');
        const dir = path.join(WORK_ROOT, crypto.randomUUID());

        try {
            await fs.mkdir(WORK_ROOT, { recursive: true });
            await run(
                [
                    'clone',
                    // A plain full clone of one branch. Both clever alternatives were
                    // tried and dropped: --filter=blob:none ends up LARGER than a full
                    // clone because push faults the blobs back in, and --depth requires
                    // shallow-push support we have not verified against GitHub. Disk is
                    // the only real constraint and it is not close (PRD 2.1).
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

            return await fn({
                dir,
                readCommits: (options) => readCommits({ dir, branch, ...options }),
                fetchRef: (ref) => fetchRef({ dir, token, ref }),
                rewriteCommits: (options) => rewriteCommits({ dir, ...options }),
                applyRewrite: (options) => applyRewrite({ dir, token, branch, ...options }),
                packageBranch: (options) => packageBranch({ dir, branch, ...options }),
            });
        } finally {
            // Logged, not swallowed: a failed cleanup is a disk leak, and the
            // startup sweep only catches it on the next restart — which on a box
            // meant to run for months is not a recovery. Still must not throw, or
            // it would mask whatever the job actually failed with.
            await fs.rm(dir, { recursive: true, force: true }).catch((err) => {
                console.error('Failed to remove temp clone:', err.message);
            });
        }
    });
}

// --- reading the window ----------------------------------------------------

// Messages contain newlines, so records need a separator that cannot appear in one.
const FIELD = String.fromCharCode(31);
const RECORD = String.fromCharCode(30);
const LOG_FORMAT =
    ['%H', '%T', '%P', '%an', '%ae', '%aI', '%cn', '%ce', '%cI', '%B'].join(FIELD) + RECORD;

function parseCommits(stdout) {
    return stdout
        .split(RECORD)
        // Records start with a SHA, so stripping leading whitespace is safe. The
        // trailing end is left alone on purpose: the last field is the raw message
        // and its own trailing newline is part of the commit, so trimming it would
        // change the SHA of any commit rewritten for its date alone.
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

// The website only sees UTC dates from GitHub, so an edit arrives as "...Z". Writing
// that as-is would silently move the commit out of its own timezone. An explicit
// offset in the edit is taken as given.
function inOriginalOffset(date, original) {
    if (!/Z$/i.test(date)) return date;

    const match = /([+-])(\d{2}):(\d{2})$/.exec(original ?? '');
    const instant = Date.parse(date);
    if (!match || Number.isNaN(instant)) return date;

    const minutes = (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
    const local = new Date(instant + minutes * 60000).toISOString().slice(0, 19);

    return `${local}${match[1]}${match[2]}:${match[3]}`;
}

/**
 * The commits that have to be rebuilt, oldest first, read from the clone itself.
 *
 * Scope is derived rather than fixed: rebuilding starts at the oldest edited commit
 * and runs to the head, because every descendant of a rewritten commit gets a new
 * SHA whether or not it was edited. Editing only the newest commit rebuilds one;
 * editing one 400 back rebuilds 400.
 *
 * @returns { commits, head } — head is the branch tip the push will lease against.
 */
async function readCommits({ dir, branch, editShas }) {
    // Just SHAs, 41 bytes each, so this stays cheap even on a long history.
    //
    // --topo-order, here and in the log below, lists a parent before all of its
    // children. The default walk sorts by commit date, and on a branch with merges a
    // parent dated after its child comes out after it. rewriteCommits would then
    // rebuild the child on the parent's old sha and leave the original in the history.
    const all = (await run(['rev-list', '--topo-order', '--reverse', branch], { cwd: dir }))
        .trim()
        .split('\n');
    const known = new Set(all);
    const missing = [...editShas].filter((sha) => !known.has(sha));

    // The plan was built against commits this branch no longer contains, so the
    // history moved under the user. Say so now rather than rewriting the wrong thing.
    if (missing.length) {
        throw new Error(
            `${missing.length} edited commit(s) are no longer on ${branch}; rebuild the plan`,
        );
    }

    const oldest = all.find((sha) => editShas.has(sha));

    if (!oldest) return { commits: [], head: all[all.length - 1] };

    // `<sha>^@` is "all parents of sha", so excluding it yields sha..head inclusive
    // and degrades correctly to the whole history when sha is a root commit.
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

// --- the rewrite -----------------------------------------------------------

/**
 * Rebuild each commit that was edited or whose parent moved, oldest first.
 *
 * The tree SHA is reused verbatim, which is what makes this safe: `git diff old new`
 * is empty by construction for every rewritten commit, so a rewrite provably cannot
 * change file content, and a metadata rewrite can never produce a merge conflict.
 *
 * Squash rides the same loop rather than a pass of its own. `edit.squash` on a commit
 * means "fold me into my children". A squash commit never gets a commit-tree call of
 * its own: `folded` remembers the parent its children should adopt in its place, and
 * a child that adopts it is the survivor. The survivor keeps its own tree, which
 * already holds the squashed commit's changes, and reads its message the normal way,
 * so squash needs no message handling here. The combined text arrives as an ordinary
 * `message` edit on the survivor.
 *
 * On a linear branch the child is the next newer commit, and a run of consecutive
 * squash commits folds into the first commit above the run. Following parent links
 * rather than list order is what keeps a branch with merges intact: a squashed fork
 * point folds into each branch that grew from it, and a commit squashed under a merge
 * folds into the merge.
 *
 * Writes detached objects into the clone only. Nothing is applied here.
 *
 * @param commits GitHub REST commit objects, every parent before its children.
 * @param edits   Map of original SHA -> { message, authorName, authorEmail,
 *                authorDate, committerDate, squash }; any field may be omitted.
 * @returns Map of original SHA -> new SHA (unchanged commits map to themselves, and
 *          a squashed commit maps to the survivor it folded into).
 */
async function rewriteCommits({ dir, commits, edits = new Map() }) {
    const map = new Map();
    // Squashed sha -> { parent, shas }. `parent` is what a child uses in its place,
    // null when the squashed commit was a root. `shas` is every commit folded along
    // with it, itself included.
    const folded = new Map();
    // Squashed commits no child has adopted yet.
    const unclaimed = new Set();

    for (const commit of commits) {
        const edit = edits.get(commit.sha);

        if (edit?.squash) {
            // Squashing a merge would silently drop one of its parent lines, so this
            // is refused outright rather than guessed at.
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
        // A Set, because a merge of a squashed commit with that commit's own parent
        // would otherwise name the same parent twice.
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
        // A commit the author also committed records their identity twice. Rewriting
        // only the author would leave the old email behind as the committer, so the
        // committer follows the edit. A distinct committer, like GitHub's web-flow,
        // stays as recorded.
        const selfCommitted =
            commit.commit.committer.name === author.name &&
            commit.commit.committer.email.toLowerCase() === author.email.toLowerCase();
        const committer = {
            name: selfCommitted ? (edit?.authorName ?? author.name) : commit.commit.committer.name,
            email: selfCommitted ? (edit?.authorEmail ?? author.email) : commit.commit.committer.email,
            date: commit.commit.committer.date,
        };

        const stdout = await run(
            ['commit-tree', tree, ...parents.flatMap((sha) => ['-p', sha])],
            {
                cwd: dir,
                // The message goes in over stdin: it is user-controlled, and stdin
                // sidesteps both quoting and argv length limits.
                input: edit?.message ?? commit.commit.message,
                env: {
                    GIT_AUTHOR_NAME: edit?.authorName ?? author.name,
                    GIT_AUTHOR_EMAIL: edit?.authorEmail ?? author.email,
                    GIT_AUTHOR_DATE: edit?.authorDate
                        ? inOriginalOffset(edit.authorDate, author.date)
                        : author.date,
                    GIT_COMMITTER_NAME: committer.name,
                    GIT_COMMITTER_EMAIL: committer.email,
                    GIT_COMMITTER_DATE: edit?.committerDate
                        ? inOriginalOffset(edit.committerDate, committer.date)
                        : edit?.authorDate
                          ? inOriginalOffset(edit.authorDate, author.date)
                          : committer.date,
                },
            },
        );

        const newSha = check(SHA, stdout.trim(), 'rewritten sha');
        map.set(commit.sha, newSha);

        for (const sha of absorbed) map.set(sha, newSha);
        for (const sha of originalParents) unclaimed.delete(sha);
    }

    // Only the branch tip has no child to fold into, and dropping it would drop its
    // tree, the one thing a rewrite must never change.
    if (unclaimed.size) {
        throw new Error('Squash run has no survivor: the newest commit cannot be squash:true');
    }

    return map;
}

/**
 * The only step that touches the remote.
 *
 * One push does three things: --atomic means the restore point and the branch move
 * land together or not at all, and --force-with-lease means the branch moves only if
 * the remote is still exactly oldHead — checked by the server, so the "user pushed
 * from their laptop while the tab sat open" race is genuinely closed.
 *
 * The explicit <ref>:<expect> lease form is required: a freshly created clone has no
 * meaningful remote-tracking state for the bare --force-with-lease to rely on.
 */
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
            `${oldHead}:${backupRef}`, // a create, so it needs no lease of its own
            `${newHead}:refs/heads/${branch}`,
        ],
        { cwd: dir, token },
    );

    return backupRef;
}

// --- packaging (download instead of push) ----------------------------------

// Copy-paste steps that ship inside the zip so a non-expert can put the rewritten
// history on GitHub themselves. Kept deliberately plain: verify, fetch into a scratch
// branch to inspect, then a leased force-push, the same safety the app itself uses.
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

function zipStored(zipPath, files) {
    return new Promise((resolve, reject) => {
        const child = spawn('zip', ['-q', '-0', '-j', zipPath, ...files], {
            stdio: 'ignore',
            timeout: TIMEOUT_MS,
        });

        child.on('error', reject);
        child.on('close', (code) =>
            code === 0 ? resolve() : reject(new Error(`zip failed (exit ${code})`)),
        );
    });
}

/**
 * Package the rewritten branch as files to download instead of pushing it. Writes a git
 * bundle of the branch and a zip wrapping that bundle with push instructions, into a
 * per-job directory under ARTIFACT_ROOT that survives the temp clone's cleanup.
 *
 * rewriteCommits only writes objects, so the clone's branch ref still points at the old
 * head; it is moved to newHead here before the bundle is cut, so the bundle carries the
 * rewritten history under the branch name the user already knows.
 */
async function packageBranch({ dir, branch, newHead, jobId }) {
    check(SHA, newHead, 'new head');
    check(JOB_ID, jobId, 'job id');

    const outDir = path.join(ARTIFACT_ROOT, jobId);
    await fs.mkdir(outDir, { recursive: true });

    try {
        // Point the local branch at the rewritten tip, then bundle it. commit-tree left
        // the ref untouched, so without this the bundle would carry the original history.
        await run(['update-ref', `refs/heads/${branch}`, newHead], { cwd: dir });

        const bundlePath = path.join(outDir, 'rewritten.bundle');
        await run(['bundle', 'create', bundlePath, branch], { cwd: dir });

        const readmePath = path.join(outDir, 'README.txt');
        await fs.writeFile(readmePath, pushReadme(branch));
        // Line endings are forced to LF: a checkout on Windows can hand this file over
        // with CRLF, and sh refuses a script that has them.
        const signScript = await fs.readFile(path.join(__dirname, 'sign.sh'), 'utf8');
        const signPath = path.join(outDir, 'sign.sh');
        await fs.writeFile(signPath, signScript.replace(/\r\n/g, '\n'));

        // zip streams from disk, where an in-memory archive would hold the bundle
        // several times over and OOM a 1 GB box. -0 stores rather than deflates: a
        // bundle is already compressed.
        const zipPath = path.join(outDir, 'rewritten.zip');
        await zipStored(zipPath, [bundlePath, readmePath, signPath]);

        return { dir: outDir, bundle: bundlePath, zip: zipPath };
    } catch (err) {
        // A failed job never gets a cleanup hook, so nothing else would remove this.
        await removeArtifacts(jobId);
        throw err;
    }
}

/** Remove one job's artifact directory. Called when the job is swept from memory. */
async function removeArtifacts(jobId) {
    if (!JOB_ID.test(jobId)) return;
    await fs.rm(path.join(ARTIFACT_ROOT, jobId), { recursive: true, force: true }).catch(() => {});
}

/** Clear any artifacts a crash or hard kill left behind, mirroring sweepWorkRoot. */
async function sweepArtifacts() {
    await emptyDir(ARTIFACT_ROOT);
}

// --- restore points --------------------------------------------------------

/**
 * Every restore point on the remote, newest first.
 *
 * Reads with ls-remote, which needs no clone and no disk: it is one network round
 * trip against a repository this box may never have cloned. That is the whole reason
 * listing is separate from restoring.
 *
 * @returns [{ ref, sha, branch, createdAt, kind }] where createdAt is the ms timestamp
 *          applyRewrite stamped into the ref name.
 */
async function listBackups({ token, owner, repo, remote }) {
    check(OWNER_OR_REPO, owner, 'owner');
    check(OWNER_OR_REPO, repo, 'repo');

    const stdout = await run(
        ['ls-remote', remoteUrl({ owner, repo, remote }), 'refs/backup/*'],
        { cwd: WORK_ROOT, token },
    );

    return stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const [sha, ref] = line.split(/\s+/);
            // applyRewrite names these `refs/backup/<branch>-<ms>`, or
            // `<branch>-<ms>-restore` for a restore. A push ref always ends in digits, so
            // a branch named "x-restore" is not misread. A branch may itself contain
            // dashes and slashes, so the timestamp is the last segment left and the
            // branch is everything before it.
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
        // A clock-skewed or forged ref would sort above every real restore point.
        .filter((backup) => backup.createdAt === null || backup.createdAt <= Date.now() + 5 * 60 * 1000)
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

/**
 * Fetch one backup ref into the clone and return the commit it points at.
 *
 * The clone was made with --single-branch, so the backup's tip is not in it yet.
 * The fetch is cheap regardless: the backup shares all but the rewritten commits
 * with the branch already on disk, so only those few objects travel.
 */
async function fetchRef({ dir, token, ref }) {
    check(BACKUP_REF, ref, 'backup ref');

    await run(['fetch', '--no-tags', 'origin', `${ref}:${ref}`], { cwd: dir, token });

    return check(SHA, (await run(['rev-parse', ref], { cwd: dir })).trim(), 'backup sha');
}

module.exports = {
    GitError,
    isLeaseRejection,
    assertGitAvailable,
    sweepWorkRoot,
    sweepArtifacts,
    removeArtifacts,
    validateTarget,
    overSizeBudget,
    withRepo,
    listBackups,
    readCommits,
    // Exported for tests only — jobs reach these through withRepo, which owns the clone
    // and the cleanup. rewriteCommits is a pure local-object write against a directory
    // the caller already has; applyRewrite and fetchRef operate on a dir and token the
    // caller supplies. Exposing them lets a test drive the full clone-rewrite-push-restore
    // pipeline against a local remote, and escalates nothing over what withRepo already does.
    rewriteCommits,
    applyRewrite,
    fetchRef,
    packageBranch,
    run,
    MAX_REPO_KB,
};
