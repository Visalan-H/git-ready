const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { JWT_COOKIE } = require('../utils/cookies');

// A cookie session carries no kind, so a CLI token placed in the cookie fails here.
// A bearer token must carry kind 'cli'.
async function authenticate(token, kind, req, res, next) {
    let session;

    try {
        session = jwt.verify(token ?? '', process.env.JWT_SECRET);
    } catch {
        // Never echo the JWT error. It describes how we verify.
        return res.status(401).json({ error: 'Not authenticated' });
    }

    if (session.kind !== kind) {
        return res.status(401).json({ error: 'Not authenticated' });
    }

    // Outside the try: a database failure is a server error, not a signed-out user.
    const user = await User.findById(session.userId).select('+accessToken +groqKey');

    if (!user) {
        return res.status(403).json({ error: 'User no longer exists' });
    }

    // Sessions signed before sessionVersion existed carry none, and count as version 0.
    if ((session.sessionVersion ?? 0) !== user.sessionVersion) {
        return res.status(401).json({ error: 'Not authenticated' });
    }

    req.user = user;
    next();
}

function requireAuth(req, res, next) {
    return authenticate(req.cookies[JWT_COOKIE], undefined, req, res, next);
}

// For the few routes the CLI may call. A request carries a cookie or a bearer token, never both.
function requireAuthOrCli(req, res, next) {
    const header = req.headers.authorization;

    if (header === undefined) return requireAuth(req, res, next);

    const match = /^Bearer (.+)$/.exec(header);

    if (!match || req.cookies[JWT_COOKIE] !== undefined) {
        return res.status(401).json({ error: 'Not authenticated' });
    }

    req.viaCli = true;
    return authenticate(match[1], 'cli', req, res, next);
}

module.exports = { requireAuth, requireAuthOrCli };
