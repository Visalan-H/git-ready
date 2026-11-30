const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Refuses writes sent from another site. The cookie is SameSite=None, so a plain form
// POST from any page would carry it, and CORS does not stop that. A request with no
// Origin header came from no page, so it carries no victim's cookie.
function requireSameOrigin(req, res, next) {
    const origin = req.get('origin');

    if (SAFE_METHODS.has(req.method) || !origin || origin === process.env.FRONTEND_URL) {
        return next();
    }

    res.status(403).json({ error: 'Cross-site request refused' });
}

module.exports = { requireSameOrigin };
