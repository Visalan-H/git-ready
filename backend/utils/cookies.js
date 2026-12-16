const STATE_COOKIE = 'oauth_state';
const NEXT_COOKIE = 'cli_next';
const JWT_COOKIE = 'jwt';

const isProd = process.env.NODE_ENV === 'production';

const baseOptions = {
    httpOnly: true,
    secure: isProd,
    // Lax still sends the cookie on the top-level redirect back from GitHub. The site
    // and the API share a registrable domain, so they never need None.
    sameSite: 'lax',
    path: '/',
};

function setStateCookie(res, state) {
    res.cookie(STATE_COOKIE, state, { ...baseOptions, maxAge: 10 * 60 * 1000 });
}

// Set only when the CLI approval page started the sign-in. Its value is never read as a URL.
function setNextCookie(res) {
    res.cookie(NEXT_COOKIE, '1', { ...baseOptions, maxAge: 10 * 60 * 1000 });
}

function setJwtCookie(res, token) {
    res.cookie(JWT_COOKIE, token, { ...baseOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
}

function clearCookie(res, name) {
    res.clearCookie(name, baseOptions);
}

module.exports = { STATE_COOKIE, NEXT_COOKIE, JWT_COOKIE, setStateCookie, setNextCookie, setJwtCookie, clearCookie };
