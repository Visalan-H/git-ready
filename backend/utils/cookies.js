const STATE_COOKIE = 'oauth_state';
const JWT_COOKIE = 'jwt';

const isProd = process.env.NODE_ENV === 'production';

const baseOptions = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
};

function setStateCookie(res, state) {
    res.cookie(STATE_COOKIE, state, { ...baseOptions, maxAge: 10 * 60 * 1000 });
}

function setJwtCookie(res, token) {
    res.cookie(JWT_COOKIE, token, { ...baseOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
}

function clearCookie(res, name) {
    res.clearCookie(name, baseOptions);
}

module.exports = { STATE_COOKIE, JWT_COOKIE, setStateCookie, setJwtCookie, clearCookie };
