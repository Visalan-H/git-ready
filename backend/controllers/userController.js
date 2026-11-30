const { getGithubUser } = require('../services/github');
const { githubFailure } = require('../utils/upstream');

// GitHub's own rule for a username: letters, digits and single hyphens, 39 characters at most.
const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

// Seconds until GitHub lets this token call again, or null when the failure is not a rate limit.
function retryAfter(err) {
    const { status, headers = {} } = err.response ?? {};

    if (status !== 403 && status !== 429) return null;

    if (headers['retry-after'] != null) return Math.max(1, Number(headers['retry-after']) || 60);

    if (headers['x-ratelimit-remaining'] === '0') {
        const reset = Number(headers['x-ratelimit-reset']);
        return Math.max(1, Math.ceil(reset - Date.now() / 1000) || 60);
    }

    return null;
}

async function lookupUser(req, res) {
    const { login } = req.params;

    if (!LOGIN.test(login)) {
        return res.status(400).json({ error: 'Invalid username' });
    }

    try {
        res.json(await getGithubUser(req.user.accessToken, login));
    } catch (err) {
        console.error('Failed to look up a GitHub user:', err.message);

        if (err.response?.status === 404) {
            return res.status(404).json({ error: 'No GitHub user with that name' });
        }

        const wait = retryAfter(err);

        if (wait !== null) {
            res.set('Retry-After', String(wait));
            return res.status(429).json({ error: 'GitHub rate limit reached. Try again later.', retryAfter: wait });
        }

        githubFailure(err, res);
    }
}

module.exports = { lookupUser };
