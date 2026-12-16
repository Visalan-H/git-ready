const { load } = require('./helpers');
const { test, expect, beforeAll, afterAll, beforeEach } = require('bun:test');
const express = require('express');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const APP = 'http://app.test';
const SECRET = 'test-jwt-secret';
const ALPHABET = /^[BCDFGHJKLMNPQRSTVWXZ2-9]{4}-[BCDFGHJKLMNPQRSTVWXZ2-9]{4}$/;

// --- in-memory stand-ins for the collections --------------------------------------------

function matches(doc, filter) {
    return Object.entries(filter).every(([key, want]) => {
        if (key === '$or') return want.some((branch) => matches(doc, branch));

        const have = doc[key];

        if (want && typeof want === 'object' && !(want instanceof Date)) {
            return Object.entries(want).every(([op, value]) => {
                if (op === '$gt') return have > value;
                if (op === '$lte') return have <= value;
                throw new Error(`unsupported operator ${op}`);
            });
        }

        if (want === null) return have == null;
        return String(have) === String(want);
    });
}

function fakeCliLogin() {
    const docs = [];
    let next = 1;

    const find = (filter) => docs.find((doc) => matches(doc, filter)) ?? null;

    return {
        docs,
        create: async (data) => {
            for (const field of ['deviceHash', 'userCode']) {
                if (docs.some((doc) => doc[field] === data[field])) {
                    throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
                }
            }

            const doc = { status: 'pending', ...data, _id: String(next++).padStart(24, '0'), createdAt: new Date() };
            docs.push(doc);
            return doc;
        },
        findOne: async (filter) => find(filter),
        findOneAndUpdate: async (filter, update) => {
            const doc = find(filter);
            if (doc) Object.assign(doc, update.$set);
            return doc;
        },
        findOneAndDelete: async (filter) => {
            const doc = find(filter);
            if (doc) docs.splice(docs.indexOf(doc), 1);
            return doc;
        },
    };
}

function fakeRateLimit() {
    const counts = new Map();

    return {
        counts,
        findOneAndUpdate: async ({ _id }) => {
            counts.set(_id, (counts.get(_id) ?? 0) + 1);
            return { count: counts.get(_id) };
        },
        updateOne: async () => {},
    };
}

const USER = { _id: 'u1', githubId: 'g1', username: 'octo', sessionVersion: 2 };
const users = { u1: USER };
const User = {
    findById: (id) => {
        const found = users[id] ?? null;
        return Object.assign(Promise.resolve(found), { select: async () => found });
    },
};

let CliLogin;
let RateLimit;
let server;
let base;

beforeAll(async () => {
    CliLogin = fakeCliLogin();
    RateLimit = fakeRateLimit();

    const limits = load('../middleware/rateLimitMiddleware', { '../models/RateLimit': RateLimit });
    const auth = load('../middleware/authMiddleware', { '../models/User': User });
    const controller = load('../controllers/cliController', {
        '../models/CliLogin': CliLogin,
        '../models/User': User,
    });
    const routes = load('../routes/cliRoutes', {
        '../controllers/cliController': controller,
        '../middleware/authMiddleware': auth,
        '../middleware/rateLimitMiddleware': limits,
    });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use('/api/cli', routes);
    server = app.listen(0);
    base = `http://localhost:${server.address().port}/api/cli`;
});

afterAll(() => server.close());

beforeEach(() => {
    CliLogin.docs.length = 0;
    RateLimit.counts.clear();
    USER.sessionVersion = 2;
});

const session = (extra = {}) => ({ cookie: `jwt=${jwt.sign({ userId: 'u1', sessionVersion: 2, ...extra }, SECRET)}` });
const fromApp = { origin: APP };
const signedIn = { ...session(), ...fromApp };

async function post(path, body, headers = {}) {
    const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
    });

    return { res, body: await res.json().catch(() => undefined) };
}

const create = (device = 'my-laptop') => post('/login', { device });
const poll = (deviceCode) => post('/login/token', { deviceCode });

async function started(device) {
    const { body } = await create(device);
    const doc = CliLogin.docs.at(-1);
    return { ...body, doc };
}

async function approved() {
    const login = await started();
    const lookup = await post('/login/lookup', { userCode: login.userCode }, signedIn);
    await post('/login/approve', { requestId: lookup.body.requestId, userCode: login.userCode }, signedIn);
    return login;
}

// --- creating a request ------------------------------------------------------------------

test('creating a login answers a device code, a dashed user code and a bare verify URL', async () => {
    const { res, body } = await create('my-laptop');

    expect(res.status).toBe(200);
    expect(body.deviceCode).toMatch(/^[0-9a-f]{64}$/);
    expect(body.userCode).toMatch(ALPHABET);
    expect(body).toMatchObject({ verifyUrl: `${APP}/cli`, interval: 5, expiresIn: 600 });
});

test('the store keeps a hash of the device code and the user code without its dash', async () => {
    const { deviceCode, userCode, doc } = await started('my-laptop');

    expect(doc.deviceHash).toBe(crypto.createHash('sha256').update(deviceCode).digest('hex'));
    expect(JSON.stringify(doc)).not.toContain(deviceCode);
    expect(doc.userCode).toBe(userCode.replace('-', ''));
    expect(doc.status).toBe('pending');
    expect(doc.expiresAt.getTime() - Date.now()).toBeGreaterThan(9 * 60 * 1000);
    expect(doc.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(10 * 60 * 1000);
});

test('the device name is trimmed to 60 printable characters', async () => {
    const long = await started(`  ${'a'.repeat(80)}\n  `);
    expect(long.doc.device).toBe('a'.repeat(60));

    const odd = await started('lap\u0000top\u001b[31m');
    expect(odd.doc.device).toBe('laptop[31m');

    const none = await started(null);
    expect(none.doc.device).toBe('Unknown device');
});

// --- looking up a code ---------------------------------------------------------------------

test('lookup answers the request behind a typed code, in any case and with or without the dash', async () => {
    const { userCode, doc } = await started('my-laptop');

    for (const typed of [userCode, userCode.toLowerCase(), userCode.replace('-', ''), ` ${userCode.toLowerCase()} `]) {
        const { res, body } = await post('/login/lookup', { userCode: typed }, signedIn);

        expect(res.status).toBe(200);
        expect(body).toEqual({ requestId: doc._id, device: 'my-laptop', createdAt: doc.createdAt.toISOString() });
    }
});

test('lookup of a code nobody started, a malformed code and an expired request is a 404', async () => {
    const { userCode, doc } = await started();
    doc.expiresAt = new Date(Date.now() - 1000);

    for (const typed of [userCode, 'BBBB-BBBB', 'nope', '', undefined, 42]) {
        expect((await post('/login/lookup', { userCode: typed }, signedIn)).res.status).toBe(404);
    }
});

test('lookup of a request that is already approved is a 404', async () => {
    const { userCode } = await approved();

    expect((await post('/login/lookup', { userCode }, signedIn)).res.status).toBe(404);
});

test.each(['lookup', 'approve', 'deny'])('%s needs a session', async (name) => {
    const { res } = await post(`/login/${name}`, { userCode: 'ABCD-EFGH', requestId: '1' }, fromApp);

    expect(res.status).toBe(401);
});

test.each(['lookup', 'approve', 'deny'])('%s refuses a CLI token in place of the session cookie', async (name) => {
    const { res } = await post(`/login/${name}`, { userCode: 'ABCD-EFGH', requestId: '1' }, { ...session({ kind: 'cli' }), ...fromApp });

    expect(res.status).toBe(401);
});

// --- origin ----------------------------------------------------------------------------------

test.each(['lookup', 'approve', 'deny'])('%s refuses another origin and a missing origin', async (name) => {
    const { userCode, doc } = await started();
    const body = { userCode, requestId: doc._id };

    expect((await post(`/login/${name}`, body, { ...session(), origin: 'http://evil.test' })).res.status).toBe(403);
    expect((await post(`/login/${name}`, body, session())).res.status).toBe(403);
    expect(doc.status).toBe('pending');
});

// --- approving and denying --------------------------------------------------------------------

test('approve marks the request approved for the signed-in user and their session version', async () => {
    const { userCode, doc } = await started();

    const { res } = await post('/login/approve', { requestId: doc._id, userCode }, signedIn);

    expect(res.status).toBe(200);
    expect(doc).toMatchObject({ status: 'approved', userId: 'u1', sessionVersion: 2 });
});

test('deny marks the request denied and approve cannot undo it', async () => {
    const { userCode, doc } = await started();

    expect((await post('/login/deny', { requestId: doc._id, userCode }, signedIn)).res.status).toBe(200);
    expect(doc.status).toBe('denied');
    expect((await post('/login/approve', { requestId: doc._id, userCode }, signedIn)).res.status).toBe(404);
    expect(doc.status).toBe('denied');
});

test('a request is approved once, and a second approve is a 404', async () => {
    const { userCode, doc } = await started();

    expect((await post('/login/approve', { requestId: doc._id, userCode }, signedIn)).res.status).toBe(200);
    expect((await post('/login/approve', { requestId: doc._id, userCode }, signedIn)).res.status).toBe(404);
});

test('approve needs the request id and the user code to agree, and a live request', async () => {
    const first = await started();
    const second = await started();

    for (const body of [
        { requestId: first.doc._id, userCode: second.userCode },
        { requestId: 'zzz', userCode: first.userCode },
        { requestId: first.doc._id },
        {},
    ]) {
        expect((await post('/login/approve', body, signedIn)).res.status).toBe(404);
    }

    first.doc.expiresAt = new Date(Date.now() - 1000);
    expect((await post('/login/approve', { requestId: first.doc._id, userCode: first.userCode }, signedIn)).res.status).toBe(404);
    expect(first.doc.status).toBe('pending');
});

// --- polling ------------------------------------------------------------------------------------

test('a poll for a pending request answers pending, and an unknown device code is expired', async () => {
    const { deviceCode } = await started();

    expect((await poll(deviceCode)).body).toEqual({ status: 'pending' });
    expect((await poll('f'.repeat(64))).body).toEqual({ status: 'expired' });
    expect((await poll(undefined)).body).toEqual({ status: 'expired' });
});

test('a second poll inside the interval is a 429 that says when to retry', async () => {
    const { deviceCode } = await started();

    await poll(deviceCode);
    const { res, body } = await poll(deviceCode);

    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(Number(res.headers.get('retry-after'))).toBeLessThanOrEqual(5);
    expect(body.error).toBeString();
});

test('a poll once the interval has passed is answered again', async () => {
    const { deviceCode, doc } = await started();

    await poll(deviceCode);
    doc.lastPolledAt = new Date(Date.now() - 5001);

    expect((await poll(deviceCode)).body).toEqual({ status: 'pending' });
});

test('a poll after a denial answers denied', async () => {
    const { deviceCode, userCode, doc } = await started();
    await post('/login/deny', { requestId: doc._id, userCode }, signedIn);

    expect((await poll(deviceCode)).body).toEqual({ status: 'denied' });
});

test('an approved poll answers a 30-day CLI token and the username, once', async () => {
    const { deviceCode } = await approved();

    const { res, body } = await poll(deviceCode);

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: 'approved', username: 'octo' });
    const claims = jwt.verify(body.token, SECRET);
    expect(claims).toMatchObject({ userId: 'u1', sessionVersion: 2, kind: 'cli' });
    expect(claims.exp - claims.iat).toBe(30 * 24 * 60 * 60);
    expect(CliLogin.docs).toHaveLength(0);

    expect((await poll(deviceCode)).body).toEqual({ status: 'expired' });
});

test('two polls at once hand out at most one token', async () => {
    const { deviceCode } = await approved();

    const replies = await Promise.all([poll(deviceCode), poll(deviceCode)]);

    expect(replies.filter((r) => r.body.token)).toHaveLength(1);
});

test('the token is withheld when the session version changed after approval', async () => {
    const { deviceCode } = await approved();
    USER.sessionVersion = 3;

    const { body } = await poll(deviceCode);

    expect(body).toEqual({ status: 'expired' });
    expect(CliLogin.docs).toHaveLength(0);
});

test('an expired request that the TTL monitor has not deleted yet gives no token', async () => {
    const { deviceCode, doc } = await approved();
    doc.expiresAt = new Date(Date.now() - 1000);

    expect((await poll(deviceCode)).body).toEqual({ status: 'expired' });
    expect(CliLogin.docs).toHaveLength(1);
});

test('the token a login hands out passes the CLI-only auth', async () => {
    const { deviceCode } = await approved();
    const { body } = await poll(deviceCode);
    const auth = load('../middleware/authMiddleware', { '../models/User': User });
    const req = { headers: { authorization: `Bearer ${body.token}` }, cookies: {} };
    let passed = false;

    await auth.requireAuthOrCli(req, {}, () => {
        passed = true;
    });

    expect(passed).toBe(true);
    expect(req.viaCli).toBe(true);
});

// --- limits ----------------------------------------------------------------------------------------

test('a 31st login creation from one address in an hour is a 429', async () => {
    for (let i = 0; i < 30; i++) expect((await create()).res.status).toBe(200);

    const { res } = await create();

    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBeString();
});

test('the poll limit counts per address and is 1,200 an hour', async () => {
    const { deviceCode, doc } = await started();

    for (let i = 0; i < 1200; i++) {
        doc.lastPolledAt = null;
        expect((await poll(deviceCode)).res.status).toBe(200);
    }

    doc.lastPolledAt = null;
    expect((await poll(deviceCode)).res.status).toBe(429);
});

test('lookup, approve and deny share 20 tries an hour per account', async () => {
    const { userCode } = await started();

    for (let i = 0; i < 20; i++) {
        const name = ['lookup', 'approve', 'deny'][i % 3];
        expect((await post(`/login/${name}`, { userCode, requestId: 'x' }, signedIn)).res.status).not.toBe(429);
    }

    const { res } = await post('/login/lookup', { userCode }, signedIn);

    expect(res.status).toBe(429);
});
