const { fakeRes } = require('./helpers');
const { test, expect } = require('bun:test');
const { requireSameOrigin } = require('../middleware/originMiddleware');

function run(method, origin) {
    const req = { method, get: (name) => (name === 'origin' ? origin : undefined) };
    const res = fakeRes();
    let passed = false;

    requireSameOrigin(req, res, () => {
        passed = true;
    });

    return { passed, res };
}

test("a POST from the app's own origin passes", () => {
    expect(run('POST', 'http://app.test').passed).toBe(true);
});

test('a POST from another site is refused before it reaches a handler', () => {
    const { passed, res } = run('POST', 'http://evil.test');

    expect(passed).toBe(false);
    expect(res.statusCode).toBe(403);
});

test('a POST with no Origin, which no browser page sends cross-site, passes', () => {
    expect(run('POST', undefined).passed).toBe(true);
});

test('reads pass from anywhere, since CORS already keeps the answer from other sites', () => {
    expect(run('GET', 'http://evil.test').passed).toBe(true);
});
