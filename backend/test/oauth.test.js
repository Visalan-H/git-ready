const { load } = require('./helpers');
const { test, expect } = require('bun:test');

test('every OAuth call to GitHub has a timeout', async () => {
    const options = [];
    const record = async (...args) => {
        options.push(args[args.length - 1]);
        return { data: {} };
    };
    const oauth = load('../utils/githubOAuth', {
        axios: { post: record, get: record, delete: record },
    });

    await oauth.exchangeCodeForToken('c');
    await oauth.fetchGitHubUser('t');
    await oauth.revokeToken('t');

    expect(options).toHaveLength(3);
    for (const option of options) expect(option.timeout).toBe(15000);
});
