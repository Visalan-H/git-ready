const { load, fakeRes, httpError } = require('./helpers');
const { test, expect } = require('bun:test');

function repoController(setRepoPrivate) {
    return load('../controllers/repoController', {
        '../services/github': { listRepos: async () => [], listCommits: async () => [], setRepoPrivate },
    });
}

const visReq = (body) => ({ user: { accessToken: 'stored-token' }, params: { owner: 'me', repo: 'app' }, body });

test.each([[{ private: 'yes' }], [{}], [undefined]])('visibility body %p is refused', async (body) => {
    let called = false;
    const { setVisibility } = repoController(async () => (called = true));
    const res = fakeRes();

    await setVisibility(visReq(body), res);

    expect(res.statusCode).toBe(400);
    expect(called).toBe(false);
});

test('visibility passes the choice to GitHub and returns what GitHub now says', async () => {
    const seen = [];
    const { setVisibility } = repoController(async (...args) => (seen.push(args), { private: false }));
    const res = fakeRes();

    await setVisibility(visReq({ private: false }), res);

    expect(seen[0]).toEqual(['stored-token', 'me', 'app', false]);
    expect(res.body).toEqual({ private: false });
});

test.each([[403], [422]])('GitHub refusing with %p reads as a plain refusal', async (status) => {
    const { setVisibility } = repoController(async () => Promise.reject(httpError(status)));
    const res = fakeRes();

    await setVisibility(visReq({ private: true }), res);

    expect(res.statusCode).toBe(status);
    expect(res.body.error).toContain('GitHub refused');
});
