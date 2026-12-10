const { load } = require('./helpers');
const { test, expect, beforeAll, afterAll } = require('bun:test');
const express = require('express');

const calls = [];
const record = (name) => (req, res) => {
    calls.push(name);
    res.status(204).end();
};

const passThrough = () => (req, res, next) => next();

let server;
let base;

beforeAll(async () => {
    const router = load('../routes/repoRoutes', {
        '../controllers/repoController': { getRepos: record('repos'), setVisibility: record('visibility') },
        '../controllers/rewriteController': { startRewrite: record('rewrite') },
        '../controllers/restoreController': {
            getBackups: record('backups'),
            startRestore: record('restore'),
            deleteBackup: record('delete'),
        },
        '../controllers/auditController': { getAudit: record('audit') },
        '../controllers/suggestController': { getSuggestion: record('suggest'), getPatch: record('patch') },
        '../middleware/authMiddleware': { requireAuth: passThrough(), requireAuthOrCli: passThrough() },
        '../middleware/rateLimitMiddleware': { rateLimit: passThrough, HOUR: 1 },
    });

    const app = express();
    app.use('/api/repos', router);
    server = app.listen(0);
    base = `http://localhost:${server.address().port}/api/repos`;
});

afterAll(() => server.close());

test.each([
    ['x%2F..%2Fme', 'app'],
    ['me', 'x%2F..%2Fapp'],
    ['-me', 'app'],
    ['me', 'a%20b'],
])('owner %s and repo %s are refused before any handler runs', async (owner, repo) => {
    calls.length = 0;

    const res = await fetch(`${base}/${owner}/${repo}/audit`);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid repository name' });
    expect(calls).toEqual([]);
});

test('an ordinary owner and repo reach the handler', async () => {
    calls.length = 0;

    const res = await fetch(`${base}/octo-cat/my.repo_2/audit`);

    expect(res.status).toBe(204);
    expect((await fetch(`${base}/octo-cat/.github/audit`)).status).toBe(204);
    expect(calls).toEqual(['audit', 'audit']);
});

test('the delete route is POST /:owner/:repo/backups/delete', async () => {
    calls.length = 0;

    const res = await fetch(`${base}/me/app/backups/delete`, { method: 'POST' });

    expect(res.status).toBe(204);
    expect(calls).toEqual(['delete']);
});

test.each(['abc', '..%2F..%2Fuser', 'g'.repeat(40)])('the patch route refuses sha %s before any handler runs', async (sha) => {
    calls.length = 0;

    const res = await fetch(`${base}/me/app/commits/${sha}/patch`);

    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
});

test('a full sha reaches the patch handler', async () => {
    calls.length = 0;

    expect((await fetch(`${base}/me/app/commits/${'a'.repeat(40)}/patch`)).status).toBe(204);
    expect(calls).toEqual(['patch']);
});

test('the commit list route is gone', async () => {
    expect((await fetch(`${base}/me/app/commits`)).status).toBe(404);
});
