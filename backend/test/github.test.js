const { load } = require('./helpers');
const { test, expect } = require('bun:test');
const { encrypt } = require('../services/crypto');

const stored = encrypt('gho_plain_token');

/**
 * services/github.js with axios swapped for a fake. `routes` maps a URL to the data a
 * GET returns, or to a function of the request params for paginated routes.
 */
function github(routes, revoked = []) {
    const calls = [];
    const axios = {
        create: (config) => ({
            delete: async (url) => {
                calls.push({ url, method: 'delete' });
                return { data: {} };
            },
            get: async (url, options = {}) => {
                calls.push({ url, params: options.params, headers: config.headers });
                const route = routes[url];
                return { data: typeof route === 'function' ? route(options.params) : route };
            },
        }),
    };
    const oauth = { revokeToken: async (token) => revoked.push(token) };
    const service = load('../services/github', { axios, '../utils/githubOAuth': oauth });
    return { service, calls };
}

const repo = (n) => ({
    id: n,
    name: `r${n}`,
    full_name: `me/r${n}`,
    default_branch: 'main',
    private: false,
    pushed_at: '2024-06-01T00:00:00Z',
    extra: 'dropped',
});

test('requests carry the decrypted token, never the stored ciphertext', async () => {
    const { service, calls } = github({ '/repos/me/app': { size: 1, default_branch: 'main', owner: { id: 1 } } });
    await service.getRepo(stored, 'me', 'app');
    expect(calls[0].headers.Authorization).toBe('Bearer gho_plain_token');
});

test('listRepos pages until a short page, and keeps only the fields the UI uses', async () => {
    const { service, calls } = github({
        '/user/repos': ({ page }) =>
            Array.from({ length: page === 1 ? 100 : 3 }, (_, i) => repo(page * 1000 + i)),
    });

    const repos = await service.listRepos(stored);

    expect(calls.map((c) => c.params.page)).toEqual([1, 2]);
    expect(repos).toHaveLength(103);
    expect(repos[0]).toEqual({
        id: 1000,
        name: 'r1000',
        full_name: 'me/r1000',
        default_branch: 'main',
        private: false,
        pushed_at: '2024-06-01T00:00:00Z',
    });
});

test('listRepos stops at ten pages even when every page is full', async () => {
    const { service, calls } = github({
        '/user/repos': () => Array.from({ length: 100 }, (_, i) => repo(i)),
    });

    await service.listRepos(stored);
    expect(calls).toHaveLength(10);
});

test('listEmails keeps verified addresses only, lowercased', async () => {
    const { service } = github({
        '/user/emails': [
            { email: 'Me@Example.com', verified: true },
            { email: 'old@work.com', verified: false },
        ],
    });

    expect(await service.listEmails(stored)).toEqual(['me@example.com']);
});

test('getRepo reports size in KB under the name the size gate reads', async () => {
    const { service } = github({
        '/repos/me/app': {
            full_name: 'me/app',
            owner: { id: 7, login: 'Me' },
            default_branch: 'trunk',
            private: true,
            size: 2048,
        },
    });

    expect(await service.getRepo(stored, 'me', 'app')).toEqual({
        full_name: 'me/app',
        ownerId: 7,
        default_branch: 'trunk',
        private: true,
        sizeKb: 2048,
    });
});

test('listCommits reshapes REST commits into what the UI and audit read', async () => {
    const person = (n) => ({ name: n, email: `${n}@x.com`, date: '2024-01-01T00:00:00Z' });
    const { service, calls } = github({
        '/repos/me/app/commits': [
            {
                sha: 'a1',
                parents: [{ sha: 'p1', url: 'dropped' }],
                commit: {
                    tree: { sha: 't1' },
                    message: 'msg',
                    author: person('au'),
                    committer: person('co'),
                    verification: { verified: true, reason: 'valid' },
                },
            },
        ],
    });

    const [commit] = await service.listCommits(stored, 'me', 'app', 'main', 2);

    expect(calls[0].params).toEqual({ sha: 'main', per_page: 100, page: 2 });
    expect(commit).toEqual({
        sha: 'a1',
        author: null,
        parents: [{ sha: 'p1' }],
        verified: true,
        commit: { tree: { sha: 't1' }, message: 'msg', author: person('au'), committer: person('co') },
    });
});

test('listCommits keeps the linked account and fetches the audit window', async () => {
    const person = { name: 'n', email: 'n@x.com', date: '2024-01-01T00:00:00Z' };
    const entry = (sha, author) => ({
        sha,
        author,
        parents: [],
        commit: { tree: { sha: 't' }, message: 'm', author: person, committer: person },
    });
    const { service, calls } = github({
        '/repos/me/app/commits': [entry('a', { id: 7, login: 'me', type: 'User' }), entry('b', null)],
    });

    const commits = await service.listCommits(stored, 'me', 'app', 'main');

    expect(calls[0].params.per_page).toBe(require('../services/audit').WINDOW);
    expect(commits.map((c) => c.author)).toEqual([{ id: 7, login: 'me' }, null]);
});

const notFound = () => {
    throw Object.assign(new Error('Not Found'), { response: { status: 404 } });
};

// [classic protection, ruleset rules, blocks]. notFound means none of that kind.
test.each([
    ['no protection at all', notFound, notFound, false],
    ['classic protection', { allow_force_pushes: { enabled: false } }, [], true],
    ['classic protection that allows force pushes', { allow_force_pushes: { enabled: true } }, [], false],
    ['a ruleset that blocks force pushes', notFound, [{ type: 'non_fast_forward' }], true],
    ['a ruleset with other rules only', notFound, [{ type: 'deletion' }], false],
])('blocksForcePush with %s', async (_, protection, rules, blocks) => {
    const { service, calls } = github({
        '/repos/me/app/branches/release%2F1/protection': protection,
        '/repos/me/app/rules/branches/release%2F1': rules,
    });

    expect(await service.blocksForcePush(stored, 'me', 'app', 'release/1')).toBe(blocks);
    expect(calls.map((c) => c.url)).toEqual([
        '/repos/me/app/branches/release%2F1/protection',
        '/repos/me/app/rules/branches/release%2F1',
    ]);
});

test('deleteBackupRef deletes git/refs/backup/<rest>', async () => {
    const { service, calls } = github({});

    await service.deleteBackupRef(stored, 'me', 'app', 'refs/backup/main/20260101');

    expect(calls[0]).toEqual({ url: '/repos/me/app/git/refs/backup/main/20260101', method: 'delete' });
});

test('getCommitPatch joins readable patches and still names binary files', async () => {
    const { service } = github({
        '/repos/me/app/commits/abc': {
            commit: { message: 'wip' },
            files: [
                { filename: 'a.js', patch: '+one' },
                { filename: 'logo.png' },
                { filename: 'b.js', patch: '+two' },
            ],
        },
    });

    expect(await service.getCommitPatch(stored, 'me', 'app', 'abc')).toEqual({
        patch: '+one\n+two',
        filenames: ['a.js', 'logo.png', 'b.js'],
        currentMessage: 'wip',
    });
});

test('a commit with no files yields an empty patch, not a crash', async () => {
    const { service } = github({ '/repos/me/app/commits/abc': { commit: { message: 'empty' } } });
    expect(await service.getCommitPatch(stored, 'me', 'app', 'abc')).toEqual({
        patch: '',
        filenames: [],
        currentMessage: 'empty',
    });
});

test('revokeStoredToken revokes the plaintext token at GitHub', async () => {
    const revoked = [];
    const { service } = github({}, revoked);
    await service.revokeStoredToken(stored);
    expect(revoked).toEqual(['gho_plain_token']);
});

test('tokenIsRevoked is true only when GitHub answers 401 for the token', async () => {
    const statuses = [401, 200];
    const axios = {
        create: () => ({
            get: async () => {
                const status = statuses.shift();
                if (status === 200) return { data: {} };
                const err = new Error('failed');
                err.response = { status };
                throw err;
            },
        }),
    };
    const service = load('../services/github', { axios, '../utils/githubOAuth': {} });

    expect(await service.tokenIsRevoked(stored)).toBe(true);
    expect(await service.tokenIsRevoked(stored)).toBe(false);
});
