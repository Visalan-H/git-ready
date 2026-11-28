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
    JWT_COOKIE,
    setStateCookie,
    setJwtCookie,
    clearCookie,
} = require('../utils/cookies');

function failLogin(res, message) {
    res.redirect(`${process.env.FRONTEND_URL}/?error=${encodeURIComponent(message)}`);
}

function githubUrl(req, res) {
    const state = crypto.randomBytes(16).toString('hex');
    setStateCookie(res, state);
    res.redirect(buildAuthorizeUrl(state));
}

async function callback(req, res) {
    // Anyone can craft this URL, so its text never reaches the page.
    if (req.query.error) {
        return failLogin(
            res,
            req.query.error === 'access_denied' ? 'GitHub sign-in was cancelled' : 'GitHub sign-in failed',
        );
    }

    const { code, state } = req.query;
    const savedState = req.cookies[STATE_COOKIE];
    clearCookie(res, STATE_COOKIE);

    if (!code || !state || !savedState || state !== savedState) {
        return failLogin(res, 'Invalid state or code parameter');
    }

    try {
        const tokenData = await exchangeCodeForToken(code);

        if (tokenData.error) {
            return failLogin(res, tokenData.error_description || tokenData.error);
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

        res.redirect(`${process.env.FRONTEND_URL}/dashboard`);
    } catch (err) {
        console.error('GitHub sign-in failed:', err.message);
        failLogin(res, 'Internal server error during GitHub sign-in');
    }
}

function me(req, res) {
    const { _id, githubId, username, email, avatarUrl, createdAt } = req.user;
    res.json({ id: _id, githubId, username, email, avatarUrl, createdAt });
}

/**
 * Ends every session the account holds and kills the credential. Revocation is
 * best-effort: a GitHub-side failure must not trap the user in a session they asked
 * to leave, so we log and still clear the cookie. The account record survives, and
 * logging back in just mints a fresh token via the callback's upsert.
 */
async function logout(req, res) {
    try {
        await revokeStoredToken(req.user.accessToken);
    } catch (err) {
        console.error('Failed to revoke token at GitHub during logout:', err.message);
    }

    // Cleared first, so a failed update below still ends the session in this browser.
    clearCookie(res, JWT_COOKIE);
    await User.updateOne({ _id: req.user._id }, { $inc: { sessionVersion: 1 } });

    res.json({ message: 'Logged out' });
}

/**
 * The account-deletion version: revoke at GitHub, then drop the account.
 *
 * Revoke first here, same as logout — a record whose token we failed to revoke can be
 * retried; a token we can no longer find because we deleted its record first is
 * force-push authority we have lost the ability to kill.
 */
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
