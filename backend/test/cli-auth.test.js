const { load } = require('./helpers');
const { test, expect, beforeAll, afterAll } = require('bun:test');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

const SECRET = 'test-jwt-secret';
const USER = { _id: 'u1', sessionVersion: 2, groqKey: null };

const calls = [];
const record = (name) => (req, res) => {
    calls.push({ name, viaCli: req.viaCli });
    res.status(204).end();
};

const passThrough = () => (req, res, next) => next();

let server;
let base;

beforeAll(async () => {
    const User = { findById: () => ({ select: async () => USER }) };
    const auth = load('../middleware/authMiddleware', { '../models/User': User });
    const rateLimit = { rateLimit: passThrough, HOUR: 1 };

    const repos = load('../routes/repoRoutes', {
        '../controllers/repoController': { getRepos: record('repos'), setVisibility: record('visibility') },
        '../controllers/rewriteController': { startRewrite: record('rewrite') },
        '../controllers/restoreController': {
            getBackups: record('backups'),
            startRestore: record('restore'),
            deleteBackup: record('delete'),
        },
        '../controllers/auditController': { getAudit: record('audit') },
        '../controllers/suggestController': { getSuggestion: record('suggest'), getPatch: record('patch') },
        '../middleware/authMiddleware': auth,
        '../middleware/rateLimitMiddleware': rateLimit,
    });

    const authRoutes = load('../routes/authRoutes', {
        '../controllers/authController': {
            githubUrl: record('url'),
            callback: record('callback'),
            me: record('me'),
            logout: record('logout'),
            disconnect: record('disconnect'),
        },
        '../controllers/keyController': { saveGroqKey: record('save-key'), deleteGroqKey: record('delete-key') },
        '../middleware/authMiddleware': auth,
        '../middleware/rateLimitMiddleware': rateLimit,
    });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api/repos', repos);
    server = app.listen(0);
    base = `http://localhost:${server.address().port}/api`;
});

afterAll(() => server.close());

const sign = (extra = {}) => jwt.sign({ userId: 'u1', sessionVersion: 2, ...extra }, SECRET);
const cookie = (extra) => ({ cookie: `jwt=${sign(extra)}` });
const bearer = (extra) => ({ authorization: `Bearer ${sign(extra)}` });

const CLI_ROUTES = [
    ['GET', '/auth/me', 'me'],
    ['GET', '/repos', 'repos'],
    ['GET', '/repos/me/app/audit', 'audit'],
    ['POST', '/repos/me/app/suggest', 'suggest'],
    ['POST', '/repos/me/app/rewrite', 'rewrite'],
    ['GET', '/repos/me/app/backups', 'backups'],
];

function send(method, path, headers) {
    calls.length = 0;

    return fetch(`${base}${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: method === 'GET' || method === 'DELETE' ? undefined : '{}',
    });
}

test.each(CLI_ROUTES)('%s %s takes a cookie session and is not marked as CLI', async (method, path, name) => {
    const res = await send(method, path, cookie());

    expect(res.status).toBe(204);
    expect(calls).toEqual([{ name, viaCli: undefined }]);
});

test.each(CLI_ROUTES)('%s %s takes a CLI bearer token and marks the request', async (method, path, name) => {
    const res = await send(method, path, bearer({ kind: 'cli' }));

    expect(res.status).toBe(204);
    expect(calls).toEqual([{ name, viaCli: true }]);
});

test.each([
    ['a bearer token without kind', bearer()],
    ['a bearer token of another kind', bearer({ kind: 'device' })],
    ['a CLI token in the cookie', cookie({ kind: 'cli' })],
    ['a cookie and a bearer token together', { ...cookie(), ...bearer({ kind: 'cli' }) }],
    ['a CLI cookie and a CLI bearer together', { ...cookie({ kind: 'cli' }), ...bearer({ kind: 'cli' }) }],
    ['a bearer token signed with another secret', { authorization: `Bearer ${jwt.sign({ userId: 'u1', kind: 'cli' }, 'other')}` }],
    ['a bearer token from before the last logout', bearer({ kind: 'cli', sessionVersion: 1 })],
    ['a non-bearer authorization header', { authorization: 'Basic abc' }],
    ['no credentials', {}],
])('the CLI routes refuse %s', async (_, headers) => {
    const res = await send('GET', '/repos', headers);

    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
});

test.each([
    ['PUT', '/auth/groq-key'],
    ['DELETE', '/auth/groq-key'],
    ['POST', '/auth/logout'],
    ['POST', '/auth/disconnect'],
    ['GET', `/repos/me/app/commits/${'a'.repeat(40)}/patch`],
    ['POST', '/repos/me/app/restore'],
    ['POST', '/repos/me/app/backups/delete'],
    ['POST', '/repos/me/app/visibility'],
])('%s %s refuses a CLI token', async (method, path) => {
    const res = await send(method, path, bearer({ kind: 'cli' }));

    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
});

test('a cookie session still works on a cookie-only route', async () => {
    expect((await send('PUT', '/auth/groq-key', cookie())).status).toBe(204);
});

test('a cookie-only route refuses a CLI token placed in the cookie', async () => {
    expect((await send('PUT', '/auth/groq-key', cookie({ kind: 'cli' }))).status).toBe(401);
});
