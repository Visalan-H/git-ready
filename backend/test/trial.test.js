const { load } = require('./helpers');
const { test, expect, beforeAll, afterAll } = require('bun:test');
const express = require('express');

// Which limiters a suggest request passed through, by name.
const hits = [];
const options = {};
let groqKey;

let server;
let base;

beforeAll(() => {
    const ok = (req, res) => res.status(204).end();
    const signIn = (req, res, next) => {
        req.user = { _id: 'u1', groqKey };
        next();
    };
    const router = load('../routes/repoRoutes', {
        '../controllers/repoController': { getRepos: ok, setVisibility: ok },
        '../controllers/rewriteController': { startRewrite: ok },
        '../controllers/restoreController': { getBackups: ok, startRestore: ok, deleteBackup: ok },
        '../controllers/auditController': { getAudit: ok },
        '../controllers/suggestController': { getSuggestion: ok, getPatch: ok },
        '../middleware/authMiddleware': {
            requireAuth: signIn,
            requireAuthOrCli: signIn,
        },
        '../middleware/rateLimitMiddleware': {
            HOUR: 1,
            rateLimit: (config) => {
                options[config.name] = config;

                return (req, res, next) => {
                    hits.push(config.name);
                    next();
                };
            },
        },
    });

    const app = express();
    app.use('/api/repos', router);
    server = app.listen(0);
    base = `http://localhost:${server.address().port}/api/repos`;
});

afterAll(() => server.close());

async function withSharedKey(value, fn) {
    const before = process.env.GROQ_API_KEY;
    if (value === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = value;

    try {
        await fn();
    } finally {
        if (before === undefined) delete process.env.GROQ_API_KEY;
        else process.env.GROQ_API_KEY = before;
    }
}

test('a user without a key is counted against the daily trial', async () => {
    hits.length = 0;
    groqKey = undefined;

    await withSharedKey('shared-key', async () => {
        expect((await fetch(`${base}/me/app/suggest`, { method: 'POST' })).status).toBe(204);
    });
    expect(hits).toContain('suggest-trial');
});

test('with no shared key there is no trial to count', async () => {
    hits.length = 0;
    groqKey = undefined;

    await withSharedKey(undefined, async () => {
        expect((await fetch(`${base}/me/app/suggest`, { method: 'POST' })).status).toBe(204);
    });
    expect(hits).not.toContain('suggest-trial');
});

test('a user with their own key skips the trial', async () => {
    hits.length = 0;
    groqKey = 'encrypted';

    expect((await fetch(`${base}/me/app/suggest`, { method: 'POST' })).status).toBe(204);
    expect(hits).not.toContain('suggest-trial');
    expect(hits).toContain('suggest-hour');
});

test('the trial gives back its slot when the request fails', () => {
    expect(options['suggest-trial'].refundFailures).toBe(true);
});

test('listing backups has its own limit', async () => {
    hits.length = 0;

    expect((await fetch(`${base}/me/app/backups`)).status).toBe(204);
    expect(hits).toContain('backups');
});
