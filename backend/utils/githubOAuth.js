const axios = require('axios');

const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';

// Force-pushing to private repos needs `repo`. Use `public_repo` instead if you
// only ever clean up public repos - it is a much narrower grant.
const SCOPE = 'repo';

function buildAuthorizeUrl(state) {
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set('client_id', process.env.GITHUB_CLIENT_ID);
    url.searchParams.set('redirect_uri', process.env.GITHUB_CALLBACK_URL);
    url.searchParams.set('scope', SCOPE);
    url.searchParams.set('state', state);
    return url.toString();
}

async function exchangeCodeForToken(code) {
    const { data } = await axios.post(TOKEN_URL, {
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: process.env.GITHUB_CALLBACK_URL,
    }, {
        headers: { Accept: 'application/json' },
    });
    return data;
}

// OAuth App tokens never expire on their own, so logging out must revoke.
async function revokeToken(token) {
    await axios.delete(
        `https://api.github.com/applications/${process.env.GITHUB_CLIENT_ID}/token`,
        {
            auth: {
                username: process.env.GITHUB_CLIENT_ID,
                password: process.env.GITHUB_CLIENT_SECRET,
            },
            data: { access_token: token },
        },
    );
}

module.exports = { buildAuthorizeUrl, exchangeCodeForToken, revokeToken };
