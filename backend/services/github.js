const axios = require('axios');
const { decrypt } = require('./crypto');
const { revokeToken } = require('../utils/githubOAuth');
const { WINDOW } = require('./audit');

const PER_PAGE = 100;
const MAX_PAGES = 10;

function client(storedToken) {
    return axios.create({
        baseURL: 'https://api.github.com',
        // Without this a hung GitHub connection hangs the request handler forever.
        timeout: 15000,
        headers: {
            Authorization: `Bearer ${decrypt(storedToken)}`,
            Accept: 'application/vnd.github+json',
        },
    });
}

async function listRepos(storedToken) {
    const api = client(storedToken);
    const repos = [];

    for (let page = 1; page <= MAX_PAGES; page += 1) {
        const { data } = await api.get('/user/repos', {
            params: { affiliation: 'owner', sort: 'pushed', per_page: PER_PAGE, page },
        });

        repos.push(...data);
        if (data.length < PER_PAGE) break;
    }

    return repos.map((repo) => ({
        id: repo.id,
        name: repo.name,
        full_name: repo.full_name,
        default_branch: repo.default_branch,
        private: repo.private,
        pushed_at: repo.pushed_at,
    }));
}

async function listCommits(storedToken, owner, repo, branch, page = 1) {
    const { data } = await client(storedToken).get(`/repos/${owner}/${repo}/commits`, {
        params: { sha: branch, per_page: WINDOW, page },
    });

    return data.map((entry) => ({
        sha: entry.sha,
        // null when the email matches no GitHub account.
        author: entry.author ? { id: entry.author.id, login: entry.author.login } : null,
        parents: entry.parents.map((parent) => ({ sha: parent.sha })),
        // A rewrite drops the Verified badge, so the UI warns first.
        verified: entry.commit.verification?.verified === true,
        commit: {
            tree: { sha: entry.commit.tree.sha },
            message: entry.commit.message,
            author: {
                name: entry.commit.author.name,
                email: entry.commit.author.email,
                date: entry.commit.author.date,
            },
            committer: {
                name: entry.commit.committer.name,
                email: entry.commit.committer.email,
                date: entry.commit.committer.date,
            },
        },
    }));
}


// Verified emails decide whether a commit counts as a contribution.
async function listEmails(storedToken) {
    const { data } = await client(storedToken).get('/user/emails', {
        params: { per_page: PER_PAGE },
    });

    return data.filter((entry) => entry.verified).map((entry) => entry.email.toLowerCase());
}

// `size` is in KB.
async function getRepo(storedToken, owner, repo) {
    const { data } = await client(storedToken).get(`/repos/${owner}/${repo}`);

    return {
        full_name: data.full_name,
        ownerId: data.owner.id,
        default_branch: data.default_branch,
        private: data.private,
        sizeKb: data.size,
    };
}

// Classic protection blocks unless "Allow force pushes" is on. A ruleset blocks
// through non_fast_forward. Each endpoint answers 404 when the branch has none.
async function blocksForcePush(storedToken, owner, repo, branch) {
    const api = client(storedToken);
    const path = `/repos/${owner}/${repo}`;
    const name = encodeURIComponent(branch);
    const orNone = (none) => (err) => {
        if (err.response?.status === 404) return none;
        throw err;
    };

    const [protection, rules] = await Promise.all([
        api.get(`${path}/branches/${name}/protection`).then(({ data }) => data, orNone(null)),
        api.get(`${path}/rules/branches/${name}`).then(({ data }) => data, orNone([])),
    ]);

    if (rules.some((rule) => rule.type === 'non_fast_forward')) return true;

    return protection != null && protection.allow_force_pushes?.enabled !== true;
}

async function setRepoPrivate(storedToken, owner, repo, isPrivate) {
    const { data } = await client(storedToken).patch(`/repos/${owner}/${repo}`, { private: isPrivate });

    return { private: data.private };
}

async function deleteBackupRef(storedToken, owner, repo, backupRef) {
    const rest = backupRef.slice('refs/'.length);

    await client(storedToken).delete(`/repos/${owner}/${repo}/git/refs/${rest}`);
}

async function getCommitPatch(storedToken, owner, repo, sha) {
    const { data } = await client(storedToken).get(`/repos/${owner}/${repo}/commits/${sha}`);

    const files = data.files || [];

    return {
        // Files with no patch (binary, renamed-only) contribute nothing to read.
        patch: files.filter((file) => file.patch).map((file) => file.patch).join('\n'),
        filenames: files.map((file) => file.filename),
        currentMessage: data.commit.message,
    };
}

async function getGithubUser(storedToken, login) {
    const { data } = await client(storedToken).get(`/users/${encodeURIComponent(login)}`);

    return { id: data.id, login: data.login, name: data.name ?? null, avatarUrl: data.avatar_url };
}

async function tokenIsRevoked(storedToken) {
    try {
        await client(storedToken).get('/user');
        return false;
    } catch (err) {
        if (err.response?.status === 401) return true;
        throw err;
    }
}

// Only this module and services/worker.js decrypt the token.
async function revokeStoredToken(storedToken) {
    await revokeToken(decrypt(storedToken));
}

module.exports = {
    listRepos,
    getRepo,
    listCommits,
    listEmails,
    getCommitPatch,
    getGithubUser,
    blocksForcePush,
    setRepoPrivate,
    deleteBackupRef,
    revokeStoredToken,
    tokenIsRevoked,
};
