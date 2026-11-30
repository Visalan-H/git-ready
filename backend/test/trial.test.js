const { load } = require('./helpers');
const { test, expect, beforeAll, afterAll } = require('bun:test');
const express = require('express');

// Which limiters a suggest request passed through, by name.
const hits = [];
let groqKey;

let server;
let base;

beforeAll(() => {
    const ok = (req, res) => res.status(204).end();
    const router = load('../routes/repoRoutes', {
        '../controllers/repoController': { getRepos: ok, getCommits: ok, setVisibility: ok },
        '../controllers/rewriteController': { startRewrite: ok },
        '../controllers/restoreController': { getBackups: ok, startRestore: ok, deleteBackup: ok },
        '../controllers/auditController': { getAudit: ok },
        '../controllers/suggestController': { getSuggestion: ok, getPatch: ok },
        '../middleware/authMiddleware': {
            requireAuth: (req, res, next) => {
                req.user = { _id: 'u1', groqKey };
                next();
            },
        },
        '../middleware/rateLimitMiddleware': {
            HOUR: 1,
            rateLimit: ({ name }) => (req, res, next) => {
                hits.push(name);
                next();
            },
        },
    });

    const app = express();
    app.use('/api/repos', router);
    server = app.listen(0);
    base = `http://localhost:${server.address().port}/api/repos`;
});

afterAll(() => server.close());

test('a user without a key is counted against the daily trial', async () => {
    hits.length = 0;
    groqKey = undefined;

    expect((await fetch(`${base}/me/app/suggest`, { method: 'POST' })).status).toBe(204);
    expect(hits).toContain('suggest-trial');
});

test('a user with their own key skips the trial', async () => {
    hits.length = 0;
    groqKey = 'encrypted';

    expect((await fetch(`${base}/me/app/suggest`, { method: 'POST' })).status).toBe(204);
    expect(hits).not.toContain('suggest-trial');
    expect(hits).toContain('suggest-hour');
});
