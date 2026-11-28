const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { JWT_COOKIE } = require('../utils/cookies');

async function requireAuth(req, res, next) {
    let userId;

    try {
        ({ userId } = jwt.verify(req.cookies[JWT_COOKIE] ?? '', process.env.JWT_SECRET));
    } catch {
        // Never echo the jwt error back — it describes our verification internals.
        return res.status(401).json({ error: 'Not authenticated' });
    }

    // Outside the try: a database failure is a server error, not a signed-out user.
    const user = await User.findById(userId).select('+accessToken');

    if (!user) {
        return res.status(403).json({ error: 'User no longer exists' });
    }

    req.user = user;
    next();
}

module.exports = { requireAuth };
