const axios = require('axios');

const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const USER_URL = 'https://api.github.com/user';

// Without this a hung GitHub connection hangs the sign-in forever.
const TIMEOUT = 15000;

// `repo` is the narrowest OAuth scope that allows a force push.
const SCOPE = 'repo,user:email';

function buildAuthorizeUrl(state) {
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set('client_id', process.env.GITHUB_CLIENT_ID);
    url.searchParams.set('redirect_uri', process.env.GITHUB_CALLBACK_URL);
    url.searchParams.set('scope', SCOPE);
    url.searchParams.set('state', state);
    return url.toString();
}

async function exchangeCodeForToken(code) {
    const { data } = await axios.post(
        TOKEN_URL,
        {
            client_id: process.env.GITHUB_CLIENT_ID,
            client_secret: process.env.GITHUB_CLIENT_SECRET,
            code,
            redirect_uri: process.env.GITHUB_CALLBACK_URL,
        },
        { headers: { Accept: 'application/json' }, timeout: TIMEOUT },
    );
    return data;
}

async function fetchGitHubUser(accessToken) {
    const { data } = await axios.get(USER_URL, {
        timeout: TIMEOUT,
        headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/vnd.github+json',
        },
    });
    return data;
}

// Authenticates with the client secret, not the user's token.
async function revokeToken(accessToken) {
    await axios.delete(
        `https://api.github.com/applications/${process.env.GITHUB_CLIENT_ID}/token`,
        {
            timeout: TIMEOUT,
            auth: {
                username: process.env.GITHUB_CLIENT_ID,
                password: process.env.GITHUB_CLIENT_SECRET,
            },
            headers: { Accept: 'application/vnd.github+json' },
            data: { access_token: accessToken },
        },
    );
}

module.exports = { buildAuthorizeUrl, exchangeCodeForToken, fetchGitHubUser, revokeToken };
