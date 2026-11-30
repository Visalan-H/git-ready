const { load, fakeRes, httpError } = require('./helpers');
const { test, expect } = require('bun:test');

function controller(getGithubUser) {
    return load('../controllers/userController', { '../services/github': { getGithubUser } });
}

const req = (login) => ({ user: { accessToken: 'stored' }, params: { login } });

function lookup(getGithubUser, login = 'octocat') {
    const res = fakeRes();
    res.set = (name, value) => ((res.headers = { ...res.headers, [name]: value }), res);

    return controller(getGithubUser).lookupUser(req(login), res).then(() => res);
}

test('a found user comes back in the agreed shape', async () => {
    const user = { id: 1, login: 'octocat', name: null, avatarUrl: 'https://a/1' };
    const res = await lookup(async () => user);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(user);
});

test.each(['-bad', 'bad-', 'a--b', 'a b', '', 'x'.repeat(40), '..'])('login %p is a 400 and never reaches GitHub', async (login) => {
    let asked = false;
    const res = await lookup(async () => ((asked = true), {}), login);

    expect(res.statusCode).toBe(400);
    expect(asked).toBe(false);
});

test('an unknown user is a 404', async () => {
    const res = await lookup(async () => Promise.reject(httpError(404)));

    expect(res.statusCode).toBe(404);
    expect(res.body.error).toBeString();
});

test('a GitHub rate limit is a 429 with the seconds until the reset', async () => {
    const reset = Math.floor(Date.now() / 1000) + 600;
    const err = httpError(403);
    err.response.headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) };

    const res = await lookup(async () => Promise.reject(err));

    expect(res.statusCode).toBe(429);
    expect(res.body.retryAfter).toBeGreaterThan(590);
    expect(res.body.retryAfter).toBeLessThanOrEqual(600);
});

test('retry-after wins when GitHub sends it', async () => {
    const err = httpError(429);
    err.response.headers = { 'retry-after': '42' };

    const res = await lookup(async () => Promise.reject(err));

    expect(res.statusCode).toBe(429);
    expect(res.body.retryAfter).toBe(42);
});

test.each([
    [401, 401],
    [403, 502],
    [500, 502],
])('a GitHub %i without a rate limit becomes %i', async (upstream, status) => {
    const res = await lookup(async () => Promise.reject(httpError(upstream)));

    expect(res.statusCode).toBe(status);
});
