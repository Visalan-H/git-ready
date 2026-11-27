const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuse a state-changing request that another site's page sent.
 *
 * The session cookie is SameSite=None in production, because the app and the API live
 * on different sites, so the browser attaches it to any cross-site request. CORS only
 * stops the other site reading the answer. A plain form POST needs no preflight and
 * would still reach logout or disconnect with the user's cookie, and both of those act
 * without a body. Browsers put an Origin header on every cross-site POST, so anything
 * that names an origin other than the app's is turned away here.
 *
 * A request with no Origin did not come from a page, so it carries no victim's cookie
 * and passes through to the normal auth check.
 */
function requireSameOrigin(req, res, next) {
    const origin = req.get('origin');

    if (SAFE_METHODS.has(req.method) || !origin || origin === process.env.FRONTEND_URL) {
        return next();
    }

    res.status(403).json({ error: 'Cross-site request refused' });
}

module.exports = { requireSameOrigin };
