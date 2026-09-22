const axios = require('axios');
const { decrypt } = require('./crypto');
const { revokeToken } = require('../utils/githubOAuth');
const { PULLS_CHUNK, buildMergedPullsQuery, parseMergedPulls } = require('./mergedPulls');

const PER_PAGE = 100;
const MAX_PAGES = 10; // 1000 repos; past that the picker needs search, not a longer list.
const WINDOW = 50; 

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
        params: { sha: branch, per_page: PER_PAGE, page },
    });

    return data.map((entry) => ({
        sha: entry.sha,
        parents: entry.parents.map((parent) => ({ sha: parent.sha })),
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

/** `size` is in KB and gates the clone before it starts (PRD 4.4). */
async function getRepo(storedToken, owner, repo) {
    const { data } = await client(storedToken).get(`/repos/${owner}/${repo}`);

    return {
        full_name: data.full_name,
        default_branch: data.default_branch,
        private: data.private,
        sizeKb: data.size,
    };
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

/**
 * Which of these commits already belong to a merged pull request. Rewriting one leaves
 * that PR pointing at commits the branch no longer has, which is worth a warning before
 * the force-push (PRD 9). Keyed by SHA; commits in no merged PR are absent.
 */
async function findMergedPulls(storedToken, owner, repo, shas) {
    const api = client(storedToken);
    const result = {};

    for (let start = 0; start < shas.length; start += PULLS_CHUNK) {
        const chunk = shas.slice(start, start + PULLS_CHUNK);
        const { query, variables } = buildMergedPullsQuery(chunk);
        variables.owner = owner;
        variables.name = repo;

        const { data } = await api.post('/graphql', { query, variables });

        // GraphQL reports failure in the body with a 200, so a missing repository with
        // errors attached is a failed check, not "no merged PRs".
        if (data.errors?.length && !data.data?.repository) {
            throw new Error(`GraphQL: ${data.errors[0].message}`);
        }

        Object.assign(result, parseMergedPulls(data.data?.repository, chunk));
    }

    return result;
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
    findMergedPulls,
    revokeStoredToken,
};
