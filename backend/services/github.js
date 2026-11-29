const axios = require('axios');
const { decrypt } = require('./crypto');
const { revokeToken } = require('../utils/githubOAuth');
const { WINDOW } = require('./audit');

const PER_PAGE = 100;
const MAX_PAGES = 10; // 1000 repos; past that the picker needs search, not a longer list.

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

    // Paginate: a single per_page=100 call silently truncated anyone with more repos.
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

/**
 * A page of commits for the UI to render and the user to build edits against.
 *
 * The rewrite does not use this: the worker reads commits from its own clone, so
 * nothing here has to be shipped anywhere or kept in sync with what gets rebuilt.
 */
async function listCommits(storedToken, owner, repo, branch, page = 1) {
    const { data } = await client(storedToken).get(`/repos/${owner}/${repo}/commits`, {
        params: { sha: branch, per_page: WINDOW, page },
    });

    return data.map((entry) => ({
        sha: entry.sha,
        // The linked GitHub account, null when the commit's email matches none. The audit
        // uses it to tell the user's commits from a collaborator's.
        author: entry.author ? { id: entry.author.id, login: entry.author.login } : null,
        parents: entry.parents.map((parent) => ({ sha: parent.sha })),
        // Whether GitHub shows the "Verified" badge. A rewritten commit is a new object
        // with no signature, so the UI warns before a push that would drop one.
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


/**
 * The account's verified email addresses, which is what decides whether a commit
 * counts as a contribution. Needs the `user:email` scope, which the OAuth App already
 * asks for alongside `repo`.
 */
async function listEmails(storedToken) {
    const { data } = await client(storedToken).get('/user/emails', {
        params: { per_page: PER_PAGE },
    });

    return data.filter((entry) => entry.verified).map((entry) => entry.email.toLowerCase());
}

/** `size` is in KB and gates the clone before it starts; `ownerId` gates who may write (PRD 4.4). */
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

/**
 * Whether GitHub would refuse a force-push to the branch, which fails only after the
 * clone and rewrite have run. Classic protection blocks unless "Allow force pushes" is
 * on. A ruleset blocks through its non_fast_forward rule. Each endpoint answers 404
 * when the branch has none of its kind.
 */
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

/** Delete one restore point. `backupRef` is the full `refs/backup/...` name. */
async function deleteBackupRef(storedToken, owner, repo, backupRef) {
    const rest = backupRef.slice('refs/'.length);

    await client(storedToken).delete(`/repos/${owner}/${repo}/git/refs/${rest}`);
}

/**
 * One commit's patch, ready for the suggestion prompt. Fetched lazily, only when a
 * user asks for a suggestion on that commit, per the spec: opening the audit should
 * not pull a patch for every commit up front.
 */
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

/** Whether GitHub refuses the stored token outright, which is what revoked looks like. */
async function tokenIsRevoked(storedToken) {
    try {
        await client(storedToken).get('/user');
        return false;
    } catch (err) {
        if (err.response?.status === 401) return true;
        throw err;
    }
}

/**
 * Decrypt lives in this module and services/worker.js only, so the plaintext token
 * never spreads to a controller.
 */
async function revokeStoredToken(storedToken) {
    await revokeToken(decrypt(storedToken));
}

module.exports = {
    listRepos,
    getRepo,
    listCommits,
    listEmails,
    getCommitPatch,
    blocksForcePush,
    deleteBackupRef,
    revokeStoredToken,
    tokenIsRevoked,
};
