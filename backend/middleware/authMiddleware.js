const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { JWT_COOKIE } = require('../utils/cookies');

async function requireAuth(req, res, next) {
    let user;

    try {
        const { userId } = jwt.verify(req.cookies[JWT_COOKIE] ?? '', process.env.JWT_SECRET);
        user = await User.findById(userId).select('+accessToken');
    } catch {
        // Never echo the jwt error back — it describes our verification internals.
        return res.status(401).json({ error: 'Not authenticated' });
    }

    if (!user) {
        return res.status(403).json({ error: 'User no longer exists' });
    }

    req.user = user;
    next();
}

module.exports = { requireAuth };
