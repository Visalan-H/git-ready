// Shared test plumbing. Not a test file itself: bun only collects *.test.js.

// services/crypto.js derives its key at load, so every file that reaches it must agree
// on these before the first require. Real values from a developer's .env never matter.
process.env.ENCRYPTION_KEY = 'test-encryption-key';
process.env.ENCRYPTION_SALT = 'test-encryption-salt';
process.env.GROQ_ENCRYPTION_KEY = 'test-groq-encryption-key';
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.WORKER_URL = 'http://worker.test';
process.env.WORKER_SHARED_SECRET = 'test-shared-secret';
process.env.FRONTEND_URL = 'http://app.test';
process.env.GITHUB_CLIENT_ID = 'test-client-id';
process.env.GITHUB_CLIENT_SECRET = 'test-client-secret';
process.env.GITHUB_CALLBACK_URL = 'http://api.test/api/auth/github/callback';

/**
 * Require `target` with some of its dependencies swapped for stubs, then put the module
 * cache back as it was. bun's mock.module leaks into every later test file, which would
 * hand suggest.test.js a fake suggest service; this keeps each stub local to one load.
 *
 * Paths are relative to this file, so tests pass the same '../services/x' they would
 * write in a require.
 */
function load(target, stubs = {}) {
    const targetId = require.resolve(target);
    const ids = [targetId, ...Object.keys(stubs).map((p) => require.resolve(p))];
    const saved = new Map(ids.map((id) => [id, require.cache[id]]));

    delete require.cache[targetId];
    for (const [p, exports] of Object.entries(stubs)) {
        const id = require.resolve(p);
        require.cache[id] = { id, filename: id, loaded: true, exports };
    }

    try {
        return require(target);
    } finally {
        for (const [id, mod] of saved) {
            if (mod) require.cache[id] = mod;
            else delete require.cache[id];
        }
    }
}

/** An Express-shaped response that records what the handler did to it. */
function fakeRes() {
    const res = {
        statusCode: 200,
        body: undefined,
        redirectedTo: undefined,
        cookies: {},
        cleared: [],
        status(code) {
            res.statusCode = code;
            return res;
        },
        json(body) {
            res.body = body;
            return res;
        },
        end() {
            res.ended = true;
            return res;
        },
        redirect(url) {
            res.redirectedTo = url;
            return res;
        },
        cookie(name, value, options) {
            res.cookies[name] = { value, options };
            return res;
        },
        clearCookie(name) {
            res.cleared.push(name);
            return res;
        },
    };
    return res;
}

/** An axios-style error carrying an upstream HTTP status. */
function httpError(status, data) {
    const err = new Error(`Request failed with status code ${status}`);
    err.response = { status, data };
    return err;
}

// Handlers log their failures by design. Keep the test output to results.
console.error = () => {};

module.exports = { load, fakeRes, httpError };
