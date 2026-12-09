const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Refuses writes sent from another site. The cookie is SameSite=Lax, which stops cross-site
// POSTs in current browsers. This check backs it up. A request with no
// Origin header came from no page, so it carries no victim's cookie.
function requireSameOrigin(req, res, next) {
    const origin = req.get('origin');

    if (SAFE_METHODS.has(req.method) || !origin || origin === process.env.FRONTEND_URL) {
        return next();
    }

    res.status(403).json({ error: 'Cross-site request refused' });
}

// For the routes that approve a CLI login. A missing Origin is refused here too.
function requireExactOrigin(req, res, next) {
    if (req.get('origin') === process.env.FRONTEND_URL) return next();

    res.status(403).json({ error: 'Cross-site request refused' });
}

module.exports = { requireSameOrigin, requireExactOrigin };
