const { listRepos, listCommits, findMergedPulls } = require('../services/github');

const SHA = /^[0-9a-f]{40}$/;
// A rewrite scope comes from the commit window the UI loaded, so a few hundred is
// already generous; the cap only stops one request from fanning out without bound.
const MAX_SHAS = 500;

async function getRepos(req, res) {
    try {
        res.json(await listRepos(req.user.accessToken));
    } catch (err) {
        console.error('Failed to list repos:', err.message);

        if (err.response?.status === 401) {
            return res.status(401).json({ error: 'GitHub token is no longer valid' });
        }

        res.status(502).json({ error: 'Failed to reach GitHub' });
    }
}

async function getCommits(req, res) {
    const { owner, repo } = req.params;
    const page = Number(req.query.page) || 1;

    try {
        res.json(await listCommits(req.user.accessToken, owner, repo, req.query.branch, page));
    } catch (err) {
        console.error('Failed to list commits:', err.message);

        if (err.response?.status === 401) {
            return res.status(401).json({ error: 'GitHub token is no longer valid' });
        }

        if (err.response?.status === 404) {
            return res.status(404).json({ error: 'Repository or branch not found' });
        }

        res.status(502).json({ error: 'Failed to reach GitHub' });
    }
}

/**
 * Which commits in a rewrite scope already belong to a merged pull request, so the UI
 * can warn before the force-push. A warning, never a block: the rewrite stays allowed.
 */
async function getMergedPulls(req, res) {
    const { owner, repo } = req.params;
    const { shas } = req.body ?? {};

    if (
        !Array.isArray(shas) ||
        shas.length > MAX_SHAS ||
        !shas.every((sha) => typeof sha === 'string' && SHA.test(sha))
    ) {
        return res.status(400).json({ error: `Expected up to ${MAX_SHAS} full commit SHAs` });
    }

    if (!shas.length) return res.json({});

    try {
        res.json(await findMergedPulls(req.user.accessToken, owner, repo, shas));
    } catch (err) {
        console.error('Failed to check merged pull requests:', err.message);

        if (err.response?.status === 401) {
            return res.status(401).json({ error: 'GitHub token is no longer valid' });
        }

        res.status(502).json({ error: 'Failed to reach GitHub' });
    }
}

module.exports = { getRepos, getCommits, getMergedPulls };
