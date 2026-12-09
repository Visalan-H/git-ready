const { load, fakeRes, httpError } = require('./helpers');
const { test, expect } = require('bun:test');
const jwt = require('jsonwebtoken');
const { decrypt } = require('../services/crypto');
const { buildAuthorizeUrl } = require('../utils/githubOAuth');

// --- the sign-in URL --------------------------------------------------------------

test('the authorize URL carries the client, callback, scope and state', () => {
    const url = new URL(buildAuthorizeUrl('state-123'));

    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('test-client-id');
    expect(url.searchParams.get('redirect_uri')).toBe('http://api.test/api/auth/github/callback');
    expect(url.searchParams.get('state')).toBe('state-123');
});

test('the requested scope never includes deleting repositories', () => {
    const scope = new URL(buildAuthorizeUrl('s')).searchParams.get('scope');
    expect(scope).toBe('repo,user:email');
    expect(scope).not.toContain('delete_repo');
});

// --- the callback and session ----------------------------------------------------------

/** authController with GitHub and the database swapped for fakes. */
function authController({
    tokenData = { access_token: 'gho_new' },
    revoke,
    saved = [],
    deleted = [],
    updated = [],
    revoked = async () => true,
    exchange,
} = {}) {
    const User = {
        findOneAndUpdate: async (filter, update) => {
            saved.push({ filter, update });
            return { _id: 'user-1', sessionVersion: 3, ...update };
        },
        deleteOne: async (filter) => deleted.push(filter),
        updateOne: async (filter, update) => updated.push({ filter, update }),
    };
    const oauth = {
        buildAuthorizeUrl: (state) => `https://github.test/authorize?state=${state}`,
        exchangeCodeForToken: exchange ?? (async () => tokenData),
        fetchGitHubUser: async () => ({ id: 42, login: 'octo', email: 'o@x.com', avatar_url: 'a.png' }),
    };
    const github = { revokeStoredToken: revoke ?? (async () => {}), tokenIsRevoked: revoked };

    return load('../controllers/authController', {
        '../models/User': User,
        '../utils/githubOAuth': oauth,
        '../services/github': github,
    });
}

const callbackReq = (query, cookieState) => ({ query, cookies: { oauth_state: cookieState } });

test('starting sign-in sets a state cookie and redirects with the same state', () => {
    const { githubUrl } = authController();
    const res = fakeRes();

    githubUrl({ query: {} }, res);

    const state = res.cookies.oauth_state.value;
    expect(state).toMatch(/^[0-9a-f]{32}$/);
    expect(res.redirectedTo).toBe(`https://github.test/authorize?state=${state}`);
});

test('a callback whose state does not match the cookie is refused', async () => {
    const saved = [];
    const { callback } = authController({ saved });
    const res = fakeRes();

    await callback(callbackReq({ code: 'c', state: 'forged' }, 'real'), res);

    expect(res.redirectedTo).toBe('http://app.test/?error=state');
    expect(saved).toHaveLength(0);
    expect(res.cleared).toContain('oauth_state');
});

test('a callback with no state cookie at all is refused', async () => {
    const { callback } = authController();
    const res = fakeRes();

    await callback(callbackReq({ code: 'c', state: 's' }, undefined), res);
    expect(res.redirectedTo).toBe('http://app.test/?error=state');
});

test('a callback with no code is a cancelled sign-in', async () => {
    const { callback } = authController();
    const res = fakeRes();

    await callback(callbackReq({ state: 's' }, 's'), res);
    expect(res.redirectedTo).toBe('http://app.test/?error=cancelled');
});

test('an error on the callback sends a short code, never text from the query string', async () => {
    const { callback } = authController();
    const res = fakeRes();

    await callback(callbackReq({ error: 'access_denied', error_description: 'Call +1 555 0100' }, 's'), res);
    expect(res.redirectedTo).toBe('http://app.test/?error=cancelled');

    await callback(callbackReq({ error: 'Visit evil.example' }, 's'), res);
    expect(res.redirectedTo).toBe('http://app.test/?error=github');
});

test('a rejected code exchange redirects with the github code instead of signing in', async () => {
    const { callback } = authController({ tokenData: { error: 'bad_verification_code' } });
    const res = fakeRes();

    await callback(callbackReq({ code: 'c', state: 's' }, 's'), res);
    expect(res.redirectedTo).toBe('http://app.test/?error=github');
});

test('a GitHub HTTP failure during sign-in is the github code, anything else is server', async () => {
    for (const [failure, code] of [[httpError(502), 'github'], [new Error('db down'), 'server']]) {
        const { callback } = authController({ exchange: async () => Promise.reject(failure) });
        const res = fakeRes();

        await callback(callbackReq({ code: 'c', state: 's' }, 's'), res);
        expect(res.redirectedTo).toBe(`http://app.test/?error=${code}`);
    }
});

test('a good callback stores the token encrypted and sets a session cookie', async () => {
    const saved = [];
    const { callback } = authController({ saved });
    const res = fakeRes();

    await callback(callbackReq({ code: 'c', state: 's' }, 's'), res);

    expect(res.redirectedTo).toBe('http://app.test/dashboard');
    expect(saved[0].filter).toEqual({ githubId: '42' });
    expect(saved[0].update.accessToken).not.toBe('gho_new');
    expect(decrypt(saved[0].update.accessToken)).toBe('gho_new');
    const session = jwt.verify(res.cookies.jwt.value, 'test-jwt-secret');
    expect(session.userId).toBe('user-1');
    expect(session.sessionVersion).toBe(3);
    expect(res.cookies.jwt.options.httpOnly).toBe(true);
});

test('logout clears the session even when GitHub refuses the revoke', async () => {
    const { logout } = authController({ revoke: async () => Promise.reject(new Error('down')) });
    const res = fakeRes();

    await logout({ user: { _id: 'user-1', accessToken: 'stored' } }, res);

    expect(res.cleared).toContain('jwt');
    expect(res.body).toEqual({ message: 'Logged out' });
});

test('logout answers 500 and keeps the cookie when the session version cannot be bumped', async () => {
    const res = fakeRes();
    const User = { updateOne: async () => Promise.reject(new Error('db down')) };
    const ctl = load('../controllers/authController', {
        '../models/User': User,
        '../services/github': { revokeStoredToken: async () => {}, tokenIsRevoked: async () => true },
    });

    await ctl.logout({ user: { _id: 'user-1', accessToken: 'stored' } }, res);

    expect(res.statusCode).toBe(500);
    expect(res.cleared).not.toContain('jwt');
});

test('logout bumps the session version before it clears the cookie', async () => {
    const order = [];
    const res = fakeRes();
    res.clearCookie = (name) => order.push(`clear ${name}`);
    const User = { updateOne: async () => order.push('bump') };
    const ctl = load('../controllers/authController', {
        '../models/User': User,
        '../services/github': { revokeStoredToken: async () => {}, tokenIsRevoked: async () => true },
    });

    await ctl.logout({ user: { _id: 'user-1', accessToken: 'stored' } }, res);

    expect(order).toEqual(['bump', 'clear jwt']);
});

test('sign-in remembers a request to return to /cli, and nothing else', () => {
    const { githubUrl } = authController();

    const cli = fakeRes();
    githubUrl({ query: { next: 'cli' } }, cli);
    expect(cli.cookies.cli_next.value).toBe('1');

    for (const next of [undefined, 'dashboard', 'https://evil.test', ['cli', 'cli']]) {
        const res = fakeRes();
        githubUrl({ query: { next } }, res);
        expect(res.cookies.cli_next).toBeUndefined();
        expect(res.cleared).toContain('cli_next');
    }
});

test('a good callback returns to /cli only when sign-in asked for it, and clears the flag', async () => {
    const { callback } = authController();

    const asked = fakeRes();
    await callback({ query: { code: 'c', state: 's' }, cookies: { oauth_state: 's', cli_next: '1' } }, asked);
    expect(asked.redirectedTo).toBe('http://app.test/cli');
    expect(asked.cleared).toContain('cli_next');

    const plain = fakeRes();
    await callback({ query: { code: 'c', state: 's', next: 'cli' }, cookies: { oauth_state: 's' } }, plain);
    expect(plain.redirectedTo).toBe('http://app.test/dashboard');
});

test('a failed callback never lands on /cli', async () => {
    const { callback } = authController();
    const res = fakeRes();

    await callback({ query: { error: 'access_denied' }, cookies: { oauth_state: 's', cli_next: '1' } }, res);

    expect(res.redirectedTo).toBe('http://app.test/?error=cancelled');
    expect(res.cleared).toContain('cli_next');
});

test('logout bumps the session version, so every other session for the account ends', async () => {
    const updated = [];
    const { logout } = authController({ updated });

    await logout({ user: { _id: 'user-1', accessToken: 'stored' } }, fakeRes());

    expect(updated).toEqual([{ filter: { _id: 'user-1' }, update: { $inc: { sessionVersion: 1 } } }]);
});

test('disconnect keeps the account when the revoke fails, so it can be retried', async () => {
    const deleted = [];
    const { disconnect } = authController({ revoke: async () => Promise.reject(new Error('down')), deleted });
    const res = fakeRes();

    await disconnect({ user: { _id: 'user-1', accessToken: 'stored' } }, res);

    expect(res.statusCode).toBe(502);
    expect(deleted).toHaveLength(0);
    expect(res.cleared).not.toContain('jwt');
});

test('disconnect deletes the account and the session once the revoke succeeds', async () => {
    const deleted = [];
    const { disconnect } = authController({ deleted });
    const res = fakeRes();

    await disconnect({ user: { _id: 'user-1', accessToken: 'stored' } }, res);

    expect(deleted).toEqual([{ _id: 'user-1' }]);
    expect(res.cleared).toContain('jwt');
});

test('disconnect still deletes the account when GitHub says the token is already gone', async () => {
    const deleted = [];
    const { disconnect } = authController({ revoke: async () => Promise.reject(httpError(404)), deleted });
    const res = fakeRes();

    await disconnect({ user: { _id: 'user-1', accessToken: 'stored' } }, res);

    expect(res.statusCode).toBe(200);
    expect(deleted).toEqual([{ _id: 'user-1' }]);
    expect(res.cleared).toContain('jwt');
});

test('disconnect keeps the account when a revoke 404 comes with a token that still works', async () => {
    // A 404 can also mean GitHub rejected our client credentials, not the token.
    const deleted = [];
    const { disconnect } = authController({
        revoke: async () => Promise.reject(httpError(404)),
        revoked: async () => false,
        deleted,
    });
    const res = fakeRes();

    await disconnect({ user: { _id: 'user-1', accessToken: 'stored' } }, res);

    expect(res.statusCode).toBe(502);
    expect(deleted).toHaveLength(0);
});

test('me never returns the stored access token', () => {
    const { me } = authController();
    const res = fakeRes();

    me({ user: { _id: 'u', githubId: '1', username: 'octo', accessToken: 'secret', createdAt: 0 } }, res);
    expect(JSON.stringify(res.body)).not.toContain('secret');
});

// --- the auth middleware -----------------------------------------------------------

function middleware(found) {
    const User = { findById: () => ({ select: async () => found }) };
    return load('../middleware/authMiddleware', { '../models/User': User }).requireAuth;
}

test('a request with no session cookie is a 401', async () => {
    const res = fakeRes();
    let passed = false;

    await middleware({ _id: 'u' })({ cookies: {} }, res, () => (passed = true));

    expect(res.statusCode).toBe(401);
    expect(passed).toBe(false);
});

test('a session signed with another secret is a 401', async () => {
    const forged = jwt.sign({ userId: 'u' }, 'not-our-secret');
    const res = fakeRes();

    await middleware({ _id: 'u' })({ cookies: { jwt: forged } }, res, () => {});
    expect(res.statusCode).toBe(401);
});

test('a valid session for a deleted user is a 403', async () => {
    const token = jwt.sign({ userId: 'gone' }, 'test-jwt-secret');
    const res = fakeRes();

    await middleware(null)({ cookies: { jwt: token } }, res, () => {});
    expect(res.statusCode).toBe(403);
});

test('a session from before the last logout is a 401', async () => {
    const token = jwt.sign({ userId: 'u', sessionVersion: 0 }, 'test-jwt-secret');
    const res = fakeRes();
    let passed = false;

    await middleware({ _id: 'u', sessionVersion: 1 })({ cookies: { jwt: token } }, res, () => (passed = true));

    expect(res.statusCode).toBe(401);
    expect(passed).toBe(false);
});

test('a valid session attaches the user and continues', async () => {
    const token = jwt.sign({ userId: 'u', sessionVersion: 2 }, 'test-jwt-secret');
    const user = { _id: 'u', sessionVersion: 2 };
    const request = { cookies: { jwt: token } };
    let passed = false;

    await middleware(user)(request, fakeRes(), () => (passed = true));

    expect(passed).toBe(true);
    expect(request.user).toBe(user);
});

test('a database failure while loading the user is a server error, not a 401', async () => {
    const User = { findById: () => ({ select: async () => Promise.reject(new Error('db down')) }) };
    const requireAuth = load('../middleware/authMiddleware', { '../models/User': User }).requireAuth;
    const token = jwt.sign({ userId: 'u' }, 'test-jwt-secret');
    const res = fakeRes();

    // Express 5 hands a rejected middleware to the error handler, which answers 500.
    await expect(requireAuth({ cookies: { jwt: token } }, res, () => {})).rejects.toThrow('db down');
    expect(res.body).toBeUndefined();
});

test('the session cookie is SameSite=Lax, in production too', () => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    try {
        const { setJwtCookie } = load('../utils/cookies');
        const res = fakeRes();

        setJwtCookie(res, 'token');

        expect(res.cookies.jwt.options.sameSite).toBe('lax');
        expect(res.cookies.jwt.options.secure).toBe(true);
    } finally {
        process.env.NODE_ENV = before;
    }
});
