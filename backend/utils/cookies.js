const STATE_COOKIE = 'oauth_state';
const TOKEN_COOKIE = 'github_token';

const isProd = process.env.NODE_ENV === 'production';

// httpOnly keeps the token out of reach of any script on the page.
const baseOptions = { httpOnly: true, secure: isProd, sameSite: 'lax' };

function setStateCookie(res, state) {
    res.cookie(STATE_COOKIE, state, { ...baseOptions, maxAge: 5 * 60 * 1000 });
}

function setTokenCookie(res, token) {
    res.cookie(TOKEN_COOKIE, token, { ...baseOptions, maxAge: 8 * 60 * 60 * 1000 });
}

function clearCookie(res, name) {
    res.clearCookie(name, baseOptions);
}

module.exports = { STATE_COOKIE, TOKEN_COOKIE, setStateCookie, setTokenCookie, clearCookie };
