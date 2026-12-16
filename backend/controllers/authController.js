const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { encrypt } = require('../services/crypto');
const { revokeStoredToken, tokenIsRevoked } = require('../services/github');
const {
    buildAuthorizeUrl,
    exchangeCodeForToken,
    fetchGitHubUser,
} = require('../utils/githubOAuth');
const {
    STATE_COOKIE,
    NEXT_COOKIE,
    JWT_COOKIE,
    setStateCookie,
    setNextCookie,
    setJwtCookie,
    clearCookie,
} = require('../utils/cookies');

// A fixed code, never text: the frontend maps it to wording. Codes are cancelled, state,
// github and server.
function failLogin(res, code) {
    res.redirect(`${process.env.FRONTEND_URL}/?error=${code}`);
}

function githubUrl(req, res) {
    const state = crypto.randomBytes(16).toString('hex');
    setStateCookie(res, state);
    if (req.query.next === 'cli') setNextCookie(res);
    else clearCookie(res, NEXT_COOKIE);
    res.redirect(buildAuthorizeUrl(state));
}

async function callback(req, res) {
    const returnToCli = req.cookies[NEXT_COOKIE] === '1';
    clearCookie(res, NEXT_COOKIE);

    // Anyone can craft this URL, so its text never reaches the page.
    if (req.query.error) {
        return failLogin(res, req.query.error === 'access_denied' ? 'cancelled' : 'github');
    }

    const { code, state } = req.query;
    const savedState = req.cookies[STATE_COOKIE];
    clearCookie(res, STATE_COOKIE);

    if (!code) return failLogin(res, 'cancelled');

    if (!state || !savedState || state !== savedState) {
        return failLogin(res, 'state');
    }

    try {
        const tokenData = await exchangeCodeForToken(code);

        if (tokenData.error) {
            return failLogin(res, 'github');
        }

        const profile = await fetchGitHubUser(tokenData.access_token);

        const user = await User.findOneAndUpdate(
            { githubId: String(profile.id) },
            {
                githubId: String(profile.id),
                username: profile.login,
                email: profile.email,
                avatarUrl: profile.avatar_url,
                accessToken: encrypt(tokenData.access_token),
            },
            { upsert: true, new: true },
        );

        const token = jwt.sign(
            { userId: user._id, sessionVersion: user.sessionVersion },
            process.env.JWT_SECRET,
            { expiresIn: '7d' },
        );
        setJwtCookie(res, token);

        res.redirect(`${process.env.FRONTEND_URL}${returnToCli ? '/cli' : '/dashboard'}`);
    } catch (err) {
        console.error('GitHub sign-in failed:', err.message);
        failLogin(res, err.response ? 'github' : 'server');
    }
}

function me(req, res) {
    const { _id, githubId, username, email, avatarUrl, createdAt, groqKey } = req.user;
    res.json({ id: _id, githubId, username, email, avatarUrl, createdAt, hasGroqKey: Boolean(groqKey) });
}

// Ends every session, CLI sign-ins included, and revokes the token. The version bump comes
// first and is the one step that must succeed, so a failure answers 500 and keeps the cookie
// for a retry. A failed revoke is logged, and the user is still signed out.
async function logout(req, res) {
    try {
        await User.updateOne({ _id: req.user._id }, { $inc: { sessionVersion: 1 } });
    } catch (err) {
        console.error('Failed to end sessions during logout:', err.message);
        return res.status(500).json({ error: 'Could not log out' });
    }

    try {
        await revokeStoredToken(req.user.accessToken);
    } catch (err) {
        console.error('Failed to revoke token at GitHub during logout:', err.message);
    }

    clearCookie(res, JWT_COOKIE);

    res.json({ message: 'Logged out' });
}

// Revokes before deleting. Deleting first would lose a live token we could no longer
// revoke.
async function disconnect(req, res) {
    try {
        await revokeStoredToken(req.user.accessToken);
    } catch (err) {
        // A 404 usually means the token is already dead, for example revoked from GitHub
        // settings, which must not trap the account. GitHub also answers 404 to bad
        // client credentials, so check that the token really stopped working.
        const gone =
            err.response?.status === 404 &&
            (await tokenIsRevoked(req.user.accessToken).catch(() => false));

        if (!gone) {
            console.error('Failed to revoke token at GitHub:', err.message);
            return res.status(502).json({ error: 'Could not revoke access at GitHub' });
        }
    }

    await User.deleteOne({ _id: req.user._id });
    clearCookie(res, JWT_COOKIE);

    res.json({ message: 'Disconnected' });
}

module.exports = { githubUrl, callback, me, logout, disconnect };
