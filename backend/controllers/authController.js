const crypto = require('crypto');
const { buildAuthorizeUrl, exchangeCodeForToken, revokeToken } = require('../utils/githubOAuth');
const {
    STATE_COOKIE,
    TOKEN_COOKIE,
    setStateCookie,
    setTokenCookie,
    clearCookie,
} = require('../utils/cookies');

// Send the user to GitHub, carrying a random `state` we can recognise later.
function startLogin(req, res) {
    const state = crypto.randomBytes(16).toString('hex');
    setStateCookie(res, state);
    res.redirect(buildAuthorizeUrl(state));
}

// GitHub sends the user back here with a code. Swap it for a token, store the
// token in an httpOnly cookie, and hand the user back to the frontend.
async function callback(req, res) {
    const { code, state } = req.query;
    const savedState = req.cookies[STATE_COOKIE];
    clearCookie(res, STATE_COOKIE);

    if (!code || !state || state !== savedState) {
        return res.status(400).json({ error: 'invalid_state' });
    }

    try {
        const tokenData = await exchangeCodeForToken(code);

        if (tokenData.error) {
            return res.status(400).json({ error: tokenData.error });
        }

        setTokenCookie(res, tokenData.access_token);
        res.redirect(process.env.FRONTEND_URL);
    } catch (err) {
        res.status(502).json({ error: 'github_token_exchange_failed' });
    }
}

// The frontend calls this on load to read the token into memory.
function getSession(req, res) {
    const token = req.cookies[TOKEN_COOKIE];

    if (!token) {
        return res.status(401).json({ error: 'not_authenticated' });
    }

    res.json({ access_token: token });
}

// Tokens never expire by themselves, so logging out revokes at GitHub too.
async function endSession(req, res) {
    const token = req.cookies[TOKEN_COOKIE];
    clearCookie(res, TOKEN_COOKIE);

    try {
        if (token) await revokeToken(token);
    } catch (err) {
        // The cookie is already gone; a failed revoke should not block logout.
        // Log the message only - the full error carries the client secret.
        console.error('Token revoke failed:', err.message);
    }

    res.status(204).end();
}

module.exports = { startLogin, callback, getSession, endSession };
