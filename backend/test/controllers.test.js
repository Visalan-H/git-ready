const { load, fakeRes, httpError } = require('./helpers');
const { test, expect } = require('bun:test');

const META = { full_name: 'me/app', ownerId: 7, default_branch: 'trunk', private: false, sizeKb: 42 };
const SHA = 'a'.repeat(40);
const JOB = { jobId: 'j1', jobToken: 't1' };

/** The repo-scoped request every route under /api/repos/:owner/:repo receives. */
function req({ body, query = {}, params = {} } = {}) {
    return {
        user: { accessToken: 'stored-token', githubId: '7' },
        params: { owner: 'me', repo: 'app', ...params },
        query,
        body,
    };
}

const worker = (overrides = {}) => ({
    dispatchRewrite: async () => JOB,
    dispatchRestore: async () => JOB,
    listBackups: async () => [],
    streamUrl: ({ jobId }) => `stream:${jobId}`,
    artifactUrl: ({ jobId }, format) => `artifact:${jobId}:${format}`,
    ...overrides,
});

const github = (overrides = {}) => ({
    getRepo: async () => META,
    listCommits: async () => [],
    listEmails: async () => [],
    listRepos: async () => [],
    getCommitPatch: async () => ({ patch: '+x', filenames: ['a.js'], currentMessage: 'wip' }),
    blocksForcePush: async () => false,
    deleteBackupRef: async () => {},
    ...overrides,
});

// --- rewrite ------------------------------------------------------------------

function rewriteController(gh = github(), wk = worker()) {
    return load('../controllers/rewriteController', {
        '../services/github': gh,
        '../services/worker': wk,
    });
}

test('a push rewrite answers 202 with a stream and no download links', async () => {
    const sent = [];
    const { startRewrite } = rewriteController(
        github(),
        worker({ dispatchRewrite: async (_, spec) => (sent.push(spec), JOB) }),
    );
    const res = fakeRes();

    await startRewrite(req({ body: { edits: { abc: { message: 'x' } } } }), res);

    expect(res.statusCode).toBe(202);
    expect(res.body).toEqual({ jobId: 'j1', streamUrl: 'stream:j1', downloads: undefined });
    // The default branch and the size gate both come from GitHub, not the browser.
    expect(sent[0]).toMatchObject({ branch: 'trunk', sizeKb: 42, output: 'push' });
});

test('a download rewrite hands back both artifact links up front', async () => {
    const { startRewrite } = rewriteController();
    const res = fakeRes();

    await startRewrite(req({ body: { edits: {}, output: 'download' } }), res);

    expect(res.body.downloads).toEqual({ zip: 'artifact:j1:zip', bundle: 'artifact:j1:bundle' });
});

test('an output value other than download is treated as push', async () => {
    const sent = [];
    const { startRewrite } = rewriteController(
        github(),
        worker({ dispatchRewrite: async (_, spec) => (sent.push(spec), JOB) }),
    );

    await startRewrite(req({ body: { edits: {}, output: 'anything' } }), fakeRes());
    expect(sent[0].output).toBe('push');
});

test.each([
    ['a push to the default branch', { refreshContributors: true }, true],
    ['a push to the default branch named explicitly', { refreshContributors: true, branch: 'trunk' }, true],
    ['a push to another branch', { refreshContributors: true, branch: 'feature' }, false],
    ['a download', { refreshContributors: true, output: 'download' }, false],
    ['a request that did not ask', {}, false],
    ['a truthy value that is not true', { refreshContributors: 'yes' }, false],
])('the contributors refresh runs for %s: %p', async (_, body, expected) => {
    const sent = [];
    const { startRewrite } = rewriteController(
        github(),
        worker({ dispatchRewrite: async (__, spec) => (sent.push(spec), JOB) }),
    );

    await startRewrite(req({ body: { edits: {}, ...body } }), fakeRes());
    expect(sent[0].refreshContributors).toBe(expected);
});

test.each([
    [401, 401, 'GitHub token is no longer valid'],
    [404, 404, 'Repository or branch not found'],
    [500, 502, 'Could not reach GitHub'],
])('a GitHub %i on rewrite becomes %i', async (upstream, status, error) => {
    const { startRewrite } = rewriteController(
        github({ getRepo: async () => Promise.reject(httpError(upstream)) }),
    );
    const res = fakeRes();

    await startRewrite(req({ body: { edits: {} } }), res);

    expect(res.statusCode).toBe(status);
    expect(res.body.error).toBe(error);
});

test("the worker's size refusal reaches the user with its own wording", async () => {
    const { startRewrite } = rewriteController(
        github(),
        worker({ dispatchRewrite: async () => Promise.reject(httpError(413, { error: 'Repository is 900 MB' })) }),
    );
    const res = fakeRes();

    await startRewrite(req({ body: { edits: {} } }), res);

    expect(res.statusCode).toBe(413);
    expect(res.body.error).toBe('Repository is 900 MB');
});

test.each([
    ['rewrite', () => rewriteController, 'startRewrite', 'dispatchRewrite', { edits: {} }],
    ['restore', () => restoreController, 'startRestore', 'dispatchRestore', { backupRef: 'refs/backup/trunk-1' }],
])('a %s on a repo the user does not own is a 403 and reaches no worker', async (_, controller, handler, dispatch, body) => {
    let dispatched = false;
    const ctl = controller()(
        github({ getRepo: async () => ({ ...META, ownerId: 8 }) }),
        worker({ [dispatch]: async () => ((dispatched = true), JOB) }),
    );
    const res = fakeRes();

    await ctl[handler](req({ body }), res);

    expect(res.statusCode).toBe(403);
    expect(dispatched).toBe(false);
});

test.each([
    ['rewrite', () => rewriteController, 'startRewrite', 'dispatchRewrite', { edits: {} }],
    ['restore', () => restoreController, 'startRestore', 'dispatchRestore', { backupRef: 'refs/backup/trunk-1' }],
])('a worker 400, 401 or 404 on a %s is a 502, never a GitHub or user error', async (_, controller, handler, dispatch, body) => {
    for (const status of [400, 401, 404]) {
        const ctl = controller()(
            github(),
            worker({ [dispatch]: async () => Promise.reject(httpError(status, { error: 'worker said no' })) }),
        );
        const res = fakeRes();

        await ctl[handler](req({ body }), res);

        expect(res.statusCode).toBe(502);
        expect(res.body.error).not.toContain('worker said no');
    }
});

const PROTECTED = 'This branch blocks force pushes on GitHub. Allow force pushes in its protection rules, or download the rewrite instead.';

test('a push to a protected branch is a 409 and reaches no worker', async () => {
    let dispatched = false;
    const asked = [];
    const { startRewrite } = rewriteController(
        github({ blocksForcePush: async (...args) => (asked.push(args), true) }),
        worker({ dispatchRewrite: async () => ((dispatched = true), JOB) }),
    );
    const res = fakeRes();

    await startRewrite(req({ body: { edits: {}, branch: 'release/1' } }), res);

    expect(res.statusCode).toBe(409);
    expect(res.body.error).toBe(PROTECTED);
    expect(dispatched).toBe(false);
    expect(asked[0]).toEqual(['stored-token', 'me', 'app', 'release/1']);
});

test('a rewrite refusal carries a stable code', async () => {
    const notOwner = fakeRes();
    await rewriteController(github({ getRepo: async () => ({ ...META, ownerId: 8 }) })).startRewrite(
        req({ body: { edits: {} } }),
        notOwner,
    );
    expect(notOwner.body.code).toBe('not-owner');

    const protectedRes = fakeRes();
    await rewriteController(github({ blocksForcePush: async () => true })).startRewrite(
        req({ body: { edits: {} } }),
        protectedRes,
    );
    expect(protectedRes.body.code).toBe('protected-branch');
});

test('expectedHead is forwarded to the worker when it is a 40-character SHA', async () => {
    const sent = [];
    const { startRewrite } = rewriteController(
        github(),
        worker({ dispatchRewrite: async (_, spec) => (sent.push(spec), JOB) }),
    );
    const expectedHead = 'a'.repeat(40);

    await startRewrite(req({ body: { edits: {}, expectedHead } }), fakeRes());
    await startRewrite(req({ body: { edits: {} } }), fakeRes());

    expect(sent[0].expectedHead).toBe(expectedHead);
    expect(sent[1].expectedHead).toBeUndefined();
});

test.each(['abc', 'A'.repeat(40), 'a'.repeat(41), 7, {}])('expectedHead %p is a 400 and reaches no worker', async (expectedHead) => {
    let dispatched = false;
    const { startRewrite } = rewriteController(
        github(),
        worker({ dispatchRewrite: async () => ((dispatched = true), JOB) }),
    );
    const res = fakeRes();

    await startRewrite(req({ body: { edits: {}, expectedHead } }), res);

    expect(res.statusCode).toBe(400);
    expect(dispatched).toBe(false);
});

test('a download never asks about branch protection', async () => {
    let asked = false;
    const { startRewrite } = rewriteController(
        github({ blocksForcePush: async () => ((asked = true), true) }),
    );
    const res = fakeRes();

    await startRewrite(req({ body: { edits: {}, output: 'download' } }), res);

    expect(res.statusCode).toBe(202);
    expect(asked).toBe(false);
});

test('a failed protection check does not block a rewrite', async () => {
    const { startRewrite } = rewriteController(
        github({ blocksForcePush: async () => Promise.reject(httpError(404)) }),
    );
    const res = fakeRes();

    await startRewrite(req({ body: { edits: {} } }), res);
    expect(res.statusCode).toBe(202);
});

// --- restore ------------------------------------------------------------------

function restoreController(gh = github(), wk = worker()) {
    return load('../controllers/restoreController', {
        '../services/github': gh,
        '../services/worker': wk,
    });
}

test('a restore without a backup ref is a 400 before anything is called', async () => {
    let called = false;
    const { startRestore } = restoreController(github({ getRepo: async () => ((called = true), META) }));
    const res = fakeRes();

    await startRestore(req({ body: {} }), res);

    expect(res.statusCode).toBe(400);
    expect(called).toBe(false);
});

test('a restore answers 202 against the default branch', async () => {
    const sent = [];
    const { startRestore } = restoreController(
        github(),
        worker({ dispatchRestore: async (_, spec) => (sent.push(spec), JOB) }),
    );
    const res = fakeRes();

    await startRestore(req({ body: { backupRef: 'refs/backup/trunk-1' } }), res);

    expect(res.statusCode).toBe(202);
    expect(res.body).toEqual({ jobId: 'j1', streamUrl: 'stream:j1' });
    expect(sent[0]).toMatchObject({ branch: 'trunk', backupRef: 'refs/backup/trunk-1', sizeKb: 42 });
});

test('a restore onto a protected branch is a 409 and reaches no worker', async () => {
    let dispatched = false;
    const { startRestore } = restoreController(
        github({ blocksForcePush: async () => true }),
        worker({ dispatchRestore: async () => ((dispatched = true), JOB) }),
    );
    const res = fakeRes();

    await startRestore(req({ body: { backupRef: 'refs/backup/trunk-1' } }), res);

    expect(res.statusCode).toBe(409);
    expect(res.body.error).toBe(PROTECTED);
    expect(dispatched).toBe(false);
});

test('a failed protection check does not block a restore', async () => {
    const { startRestore } = restoreController(
        github({ blocksForcePush: async () => Promise.reject(new Error('down')) }),
    );
    const res = fakeRes();

    await startRestore(req({ body: { backupRef: 'refs/backup/trunk-1' } }), res);
    expect(res.statusCode).toBe(202);
});

test('listing restore points passes the worker kind through untouched', async () => {
    const backups = [{ ref: 'refs/backup/trunk-1', kind: 'push' }, { ref: 'refs/backup/trunk-2', kind: 'restore' }];
    const { getBackups } = restoreController(github(), worker({ listBackups: async () => backups }));
    const res = fakeRes();

    await getBackups(req(), res);
    expect(res.body.map((b) => b.kind)).toEqual(['push', 'restore']);
});

test('listing restore points returns what the worker found', async () => {
    const backups = [{ ref: 'refs/backup/trunk-1' }];
    const { getBackups } = restoreController(github(), worker({ listBackups: async () => backups }));
    const res = fakeRes();

    await getBackups(req(), res);
    expect(res.body).toEqual(backups);
});

test('a worker 401 on listing is a 502, not a GitHub token error', async () => {
    const { getBackups } = restoreController(
        github(),
        worker({ listBackups: async () => Promise.reject(httpError(401)) }),
    );
    const res = fakeRes();

    await getBackups(req(), res);
    expect(res.statusCode).toBe(502);
});

test('an unreachable worker on listing is a 502', async () => {
    const { getBackups } = restoreController(
        github(),
        worker({ listBackups: async () => Promise.reject(new Error('ECONNREFUSED')) }),
    );
    const res = fakeRes();

    await getBackups(req(), res);
    expect(res.statusCode).toBe(502);
});

// --- delete a backup ------------------------------------------------------------

test('deleting a backup answers 204 and names the ref to GitHub', async () => {
    const deleted = [];
    const { deleteBackup } = restoreController(
        github({ deleteBackupRef: async (...args) => deleted.push(args) }),
    );
    const res = fakeRes();

    await deleteBackup(req({ body: { backupRef: 'refs/backup/trunk-20260101' } }), res);

    expect(res.statusCode).toBe(204);
    expect(res.ended).toBe(true);
    expect(deleted).toEqual([['stored-token', 'me', 'app', 'refs/backup/trunk-20260101']]);
});

test.each([
    [undefined],
    [42],
    ['refs/heads/main'],
    ['refs/backup/'],
    ['refs/backup/../heads/main'],
    ['refs/backup/a/../../heads/main'],
    ['refs/backup/-x'],
    ['refs/backup/a b'],
    ['refs/backup/a?b'],
])('a backup ref of %p is a 400 and reaches nothing', async (backupRef) => {
    let called = false;
    const { deleteBackup } = restoreController(github({ getRepo: async () => ((called = true), META) }));
    const res = fakeRes();

    await deleteBackup(req({ body: { backupRef } }), res);

    expect(res.statusCode).toBe(400);
    expect(called).toBe(false);
});

test('deleting a backup on a repo the user does not own is a 403', async () => {
    let deleted = false;
    const { deleteBackup } = restoreController(
        github({ getRepo: async () => ({ ...META, ownerId: 8 }), deleteBackupRef: async () => (deleted = true) }),
    );
    const res = fakeRes();

    await deleteBackup(req({ body: { backupRef: 'refs/backup/trunk-1' } }), res);

    expect(res.statusCode).toBe(403);
    expect(deleted).toBe(false);
});

test.each([404, 422])('GitHub %i on a delete means the backup is already gone', async (upstream) => {
    const { deleteBackup } = restoreController(
        github({ deleteBackupRef: async () => Promise.reject(httpError(upstream)) }),
    );
    const res = fakeRes();

    await deleteBackup(req({ body: { backupRef: 'refs/backup/trunk-1' } }), res);

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'That backup no longer exists' });
});

test.each([
    [401, 401, 'GitHub token is no longer valid'],
    [500, 502, 'Could not reach GitHub'],
])('GitHub %i on a delete becomes %i', async (upstream, status, error) => {
    const { deleteBackup } = restoreController(
        github({ deleteBackupRef: async () => Promise.reject(httpError(upstream)) }),
    );
    const res = fakeRes();

    await deleteBackup(req({ body: { backupRef: 'refs/backup/trunk-1' } }), res);

    expect(res.statusCode).toBe(status);
    expect(res.body.error).toBe(error);
});

// --- suggest --------------------------------------------------------------------

function suggestController(gh = github(), suggest = async () => 'feat: suggested') {
    return load('../controllers/suggestController', {
        '../services/github': gh,
        '../services/suggest': { suggestMessage: suggest, MAX_PATCH_CHARS: 10 },
    });
}

function withKey(fn) {
    return async () => {
        const before = process.env.GROQ_API_KEY;
        process.env.GROQ_API_KEY = 'test-key';
        try {
            await fn();
        } finally {
            if (before === undefined) delete process.env.GROQ_API_KEY;
            else process.env.GROQ_API_KEY = before;
        }
    };
}

test('a suggestion without a sha is a 400', async () => {
    const { getSuggestion } = suggestController();
    const res = fakeRes();

    await getSuggestion(req({ body: {} }), res);
    expect(res.statusCode).toBe(400);
});

test.each([['abc'], ['../x'], [123], [{}]])('a suggestion for the bad sha %p is a 400 before GitHub is asked', async (sha) => {
    let asked = false;
    const { getSuggestion } = suggestController(github({ getCommitPatch: async () => ((asked = true), {}) }));
    const res = fakeRes();

    await getSuggestion(req({ body: { sha } }), res);
    expect(res.statusCode).toBe(400);
    expect(asked).toBe(false);
});

test('a suggestion request with no body at all is a 400, not a crash', async () => {
    const { getSuggestion } = suggestController();
    const res = fakeRes();

    await getSuggestion(req(), res);
    expect(res.statusCode).toBe(400);
});

test('with no API key the feature reports itself unavailable', async () => {
    const before = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;
    const { getSuggestion } = suggestController();
    const res = fakeRes();

    await getSuggestion(req({ body: { sha: SHA } }), res);

    if (before !== undefined) process.env.GROQ_API_KEY = before;
    expect(res.statusCode).toBe(503);
});

test(
    'a small diff is sent whole and the answer says it came from the diff',
    withKey(async () => {
        const seen = [];
        const { getSuggestion } = suggestController(github(), async (input) => (seen.push(input), 'feat: x'));
        const res = fakeRes();

        await getSuggestion(req({ body: { sha: SHA } }), res);

        expect(res.body).toEqual({ message: 'feat: x', source: 'diff' });
        expect(seen[0]).toEqual({ patch: '+x', filenames: ['a.js'], currentMessage: 'wip' });
    }),
);

test(
    'an oversized diff falls back to filenames only',
    withKey(async () => {
        const seen = [];
        const { getSuggestion } = suggestController(
            github({ getCommitPatch: async () => ({ patch: '+'.repeat(11), filenames: ['big.js'], currentMessage: 'wip' }) }),
            async (input) => (seen.push(input), 'chore: big'),
        );
        const res = fakeRes();

        await getSuggestion(req({ body: { sha: SHA } }), res);

        expect(res.body.source).toBe('filenames');
        expect(seen[0].patch).toBeNull();
    }),
);

test(
    'an LLM failure is a 503, the same answer as a missing key',
    withKey(async () => {
        const { getSuggestion } = suggestController(github(), async () => Promise.reject(new Error('overloaded')));
        const res = fakeRes();

        await getSuggestion(req({ body: { sha: SHA } }), res);
        expect(res.statusCode).toBe(503);
    }),
);

test(
    'a missing commit is a 404',
    withKey(async () => {
        const { getSuggestion } = suggestController(
            github({ getCommitPatch: async () => Promise.reject(httpError(404)) }),
        );
        const res = fakeRes();

        await getSuggestion(req({ body: { sha: SHA } }), res);
        expect(res.statusCode).toBe(404);
    }),
);

test('the patch route returns the diff without the message', async () => {
    const { getPatch } = suggestController();
    const res = fakeRes();

    await getPatch(req({ params: { sha: SHA } }), res);
    expect(res.body).toEqual({ patch: '+x', filenames: ['a.js'] });
});

// --- audit ----------------------------------------------------------------------

function auditController(gh = github()) {
    return load('../controllers/auditController', { '../services/github': gh });
}

const commit = (sha, message, email) => ({
    sha,
    parents: [],
    commit: {
        tree: { sha: 't' },
        message,
        author: { name: 'Me', email, date: '2024-01-01T10:00:00Z' },
        committer: { name: 'Me', email, date: '2024-01-01T10:00:00Z' },
    },
});

test('an audit returns the branch, the commits, and findings over them', async () => {
    const commits = [commit('a', 'wip', 'me@x.com'), commit('b', 'fix', 'me@x.com')];
    const { getAudit } = auditController(github({ listCommits: async () => commits }));
    const res = fakeRes();

    await getAudit(req(), res);

    expect(res.body.branch).toBe('trunk');
    expect(res.body.commits).toBe(commits);
    expect(res.body.findings.map((f) => f.id)).toContain('vague-message');
});

test('the audit tells the audit who is signed in', async () => {
    const commits = [
        { ...commit('a', 'feat: mine', 'me@x.com'), author: { id: 7, login: 'octo' } },
        {
            ...commit('b', 'feat: theirs', 'sam@x.com'),
            author: { id: 99, login: 'sam' },
            commit: { ...commit('b', 'feat: theirs', 'sam@x.com').commit, author: { name: 'Sam', email: 'sam@x.com', date: 'd' } },
        },
    ];
    const { getAudit } = auditController(
        github({ listCommits: async () => commits, listEmails: async () => ['me@x.com'] }),
    );
    const res = fakeRes();

    await getAudit({ ...req(), user: { accessToken: 't', githubId: '7', username: 'octo' } }, res);

    const ids = res.body.findings.map((f) => f.id);
    expect(ids).not.toContain('unlinked-email');
    expect(ids).not.toContain('inconsistent-name');
});

test('an explicit branch in the query wins over the default', async () => {
    let asked;
    const { getAudit } = auditController(
        github({ listCommits: async (_, __, ___, branch) => ((asked = branch), []) }),
    );

    await getAudit(req({ query: { branch: 'dev' } }), fakeRes());
    expect(asked).toBe('dev');
});

test('an unreadable email list skips that check instead of failing the audit', async () => {
    const { getAudit } = auditController(
        github({
            listCommits: async () => [commit('a', 'feat: real work', 'old@work.com')],
            listEmails: async () => Promise.reject(httpError(403)),
        }),
    );
    const res = fakeRes();

    await getAudit(req(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.findings.map((f) => f.id)).not.toContain('unlinked-email');
});

test("GitHub's 409 for an empty repository is an empty audit, not an error", async () => {
    const { getAudit } = auditController(github({ listCommits: async () => Promise.reject(httpError(409)) }));
    const res = fakeRes();

    await getAudit(req(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ branch: null, head: null, commits: [], window: 0, findings: [] });
});

// --- repos ----------------------------------------------------------------------

function repoController(gh = github()) {
    return load('../controllers/repoController', { '../services/github': gh });
}

test.each([
    [401, 401],
    [500, 502],
])('a GitHub %i listing repos becomes %i', async (upstream, status) => {
    const { getRepos } = repoController(github({ listRepos: async () => Promise.reject(httpError(upstream)) }));
    const res = fakeRes();

    await getRepos(req(), res);
    expect(res.statusCode).toBe(status);
});

test.each([
    ['rewrite', () => rewriteController, 'startRewrite', 'dispatchRewrite', { edits: {} }],
    ['restore', () => restoreController, 'startRestore', 'dispatchRestore', { backupRef: 'refs/backup/trunk-1' }],
])("a %s hands the user's GitHub id to the worker", async (_, controller, handler, dispatch, body) => {
    const sent = [];
    const ctl = controller()(github(), worker({ [dispatch]: async (_, spec) => (sent.push(spec), JOB) }));

    await ctl[handler](req({ body }), fakeRes());

    expect(sent[0].userId).toBe('7');
});

test.each([
    ['rewrite', () => rewriteController, 'startRewrite', 'dispatchRewrite', { edits: {} }],
    ['restore', () => restoreController, 'startRestore', 'dispatchRestore', { backupRef: 'refs/backup/trunk-1' }],
])('a worker 429 on a %s reaches the user with its message', async (_, controller, handler, dispatch, body) => {
    const message = 'You already have a job running. Wait for it to finish.';
    const ctl = controller()(github(), worker({ [dispatch]: async () => Promise.reject(httpError(429, { error: message })) }));
    const res = fakeRes();

    await ctl[handler](req({ body }), res);

    expect(res.statusCode).toBe(429);
    expect(res.body.error).toBe(message);
});

test('a worker busy 503 keeps its status, message and Retry-After', async () => {
    const err = httpError(503, { error: 'Busy' });
    err.response.headers = { 'retry-after': '30' };
    const ctl = restoreController(github(), worker({ dispatchRestore: async () => Promise.reject(err) }));
    const res = fakeRes();
    res.set = (name, value) => ((res.headers = { ...res.headers, [name]: value }), res);

    await ctl.startRestore(req({ body: { backupRef: 'refs/backup/trunk-1' } }), res);

    expect(res.statusCode).toBe(503);
    expect(res.body.error).toBe('Busy');
    expect(res.headers['Retry-After']).toBe('30');
});

test.each([
    ['trunk', 'refs/backup/trunk-1700000000000'],
    ['trunk', 'refs/backup/trunk-1700000000000-restore'],
    ['fix-123-a', 'refs/backup/fix-123-a-1700000000000'],
    ['feat/x-y', 'refs/backup/feat/x-y-1700000000000-restore'],
])('a restore of %s accepts %s', async (target, backupRef) => {
    const { startRestore } = restoreController();
    const res = fakeRes();

    await startRestore(req({ body: { branch: target, backupRef } }), res);

    expect(res.statusCode).toBe(202);
});

test.each([
    ['trunk', 'refs/backup/main-1700000000000'],
    ['main', 'refs/backup/main-old-1700000000000'],
    ['main-old', 'refs/backup/main-1700000000000-restore'],
    ['trunk', 'refs/backup/trunk'],
])('a restore of %s refuses %s with a 400 and reaches no worker', async (target, backupRef) => {
    let dispatched = false;
    const { startRestore } = restoreController(github(), worker({ dispatchRestore: async () => ((dispatched = true), JOB) }));
    const res = fakeRes();

    await startRestore(req({ body: { branch: target, backupRef } }), res);

    expect(res.statusCode).toBe(400);
    expect(dispatched).toBe(false);
});

// --- CLI sign-ins -----------------------------------------------------------------

const cli = (options) => ({ ...req(options), viaCli: true });
const STRANGER = { ...META, ownerId: 99 };
const NOT_OWNER = { code: 'not-owner' };

test('the audit answer carries the branch tip, the first commit GitHub lists', async () => {
    const commits = [commit('tip', 'feat: new', 'me@x.com'), commit('old', 'feat: old', 'me@x.com')];
    const { getAudit } = auditController(github({ listCommits: async () => commits }));
    const res = fakeRes();

    await getAudit(req(), res);
    expect(res.body.head).toBe('tip');
});

test('an audit of an empty repository has no head', async () => {
    const { getAudit } = auditController(github({ listCommits: async () => Promise.reject(httpError(409)) }));
    const res = fakeRes();

    await getAudit(req(), res);
    expect(res.body.head).toBeNull();
});

test('a CLI audit asks GitHub for refs/heads/<branch>, so a tag never wins', async () => {
    let asked;
    const { getAudit } = auditController(github({ listCommits: async (_, __, ___, branch) => ((asked = branch), []) }));
    const res = fakeRes();

    await getAudit(cli({ query: { branch: 'dev' } }), res);
    expect(asked).toBe('refs/heads/dev');
    expect(res.body.branch).toBe('dev');

    await getAudit(cli(), fakeRes());
    expect(asked).toBe('refs/heads/trunk');
});

test('a CLI audit of a repository the user does not own is refused before commits are read', async () => {
    let read = false;
    const { getAudit } = auditController(
        github({ getRepo: async () => STRANGER, listCommits: async () => ((read = true), []) }),
    );
    const res = fakeRes();

    await getAudit(cli(), res);

    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject(NOT_OWNER);
    expect(read).toBe(false);
});

test('a website audit of a repository the user does not own still runs', async () => {
    const { getAudit } = auditController(github({ getRepo: async () => STRANGER }));
    const res = fakeRes();

    await getAudit(req(), res);
    expect(res.statusCode).toBe(200);
});

test('a CLI suggestion for a repository the user does not own is refused before the diff is read', async () => {
    let read = false;
    const { getSuggestion } = suggestController(
        github({ getRepo: async () => STRANGER, getCommitPatch: async () => ((read = true), {}) }),
    );
    const res = fakeRes();

    await getSuggestion(cli({ body: { sha: SHA } }), res);

    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject(NOT_OWNER);
    expect(read).toBe(false);
});

test(
    'a CLI suggestion for an owned repository goes through',
    withKey(async () => {
        const { getSuggestion } = suggestController();
        const res = fakeRes();

        await getSuggestion(cli({ body: { sha: SHA } }), res);
        expect(res.body.message).toBe('feat: suggested');
    }),
);

test('a website suggestion does not look the repository up', async () => {
    let looked = false;
    const { getSuggestion } = suggestController(github({ getRepo: async () => ((looked = true), META) }));

    await getSuggestion(req({ body: { sha: SHA } }), fakeRes());
    expect(looked).toBe(false);
});

test('CLI backups of a repository the user does not own are refused before the worker is asked', async () => {
    let asked = false;
    const { getBackups } = restoreController(
        github({ getRepo: async () => STRANGER }),
        worker({ listBackups: async () => ((asked = true), []) }),
    );
    const res = fakeRes();

    await getBackups(cli(), res);

    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject(NOT_OWNER);
    expect(asked).toBe(false);
});

test('CLI backups of an owned repository are listed', async () => {
    const { getBackups } = restoreController(github(), worker({ listBackups: async () => [{ ref: 'refs/backup/trunk-1' }] }));
    const res = fakeRes();

    await getBackups(cli(), res);
    expect(res.body).toEqual([{ ref: 'refs/backup/trunk-1' }]);
});

test('website backups do not look the repository up', async () => {
    let looked = false;
    const { getBackups } = restoreController(github({ getRepo: async () => ((looked = true), META) }));

    await getBackups(req(), fakeRes());
    expect(looked).toBe(false);
});

const EDITS = { [SHA]: { message: 'feat: better' } };

test('a CLI rewrite sends a message-only push, pinned to expectedHead, with no contributor refresh', async () => {
    const sent = [];
    const { startRewrite } = rewriteController(
        github(),
        worker({ dispatchRewrite: async (_, spec) => (sent.push(spec), JOB) }),
    );
    const res = fakeRes();

    await startRewrite(cli({ body: { branch: 'trunk', edits: EDITS, expectedHead: SHA } }), res);

    expect(res.statusCode).toBe(202);
    expect(sent[0]).toMatchObject({ edits: EDITS, expectedHead: SHA, output: 'push', refreshContributors: false });
});

test.each([
    ['no expectedHead', { edits: EDITS }],
    ['no edits', { expectedHead: SHA }],
    ['edits that are a list', { edits: [], expectedHead: SHA }],
    ['an edit that is not an object', { edits: { [SHA]: 'feat: x' }, expectedHead: SHA }],
    ['an edit with an author', { edits: { [SHA]: { message: 'x', authorName: 'A' } }, expectedHead: SHA }],
    ['an edit with no message', { edits: { [SHA]: {} }, expectedHead: SHA }],
    ['an edit with a date only', { edits: { [SHA]: { authorDate: 'x' } }, expectedHead: SHA }],
    ['a download output', { edits: EDITS, expectedHead: SHA, output: 'download' }],
    ['a push output', { edits: EDITS, expectedHead: SHA, output: 'push' }],
    ['a contributor refresh', { edits: EDITS, expectedHead: SHA, refreshContributors: true }],
    ['a squash', { edits: EDITS, expectedHead: SHA, squash: [] }],
    ['no body', undefined],
])('a CLI rewrite with %s is a 400 and reaches no GitHub or worker', async (_, body) => {
    let touched = false;
    const { startRewrite } = rewriteController(
        github({ getRepo: async () => ((touched = true), META) }),
        worker({ dispatchRewrite: async () => ((touched = true), JOB) }),
    );
    const res = fakeRes();

    await startRewrite(cli({ body }), res);

    expect(res.statusCode).toBe(400);
    expect(touched).toBe(false);
});

test('a website rewrite still needs no expectedHead and may carry any edit', async () => {
    const sent = [];
    const { startRewrite } = rewriteController(
        github(),
        worker({ dispatchRewrite: async (_, spec) => (sent.push(spec), JOB) }),
    );
    const res = fakeRes();

    await startRewrite(req({ body: { edits: { [SHA]: { authorName: 'A' } }, refreshContributors: true } }), res);

    expect(res.statusCode).toBe(202);
    expect(sent[0]).toMatchObject({ refreshContributors: true });
});
