const { listRepos, listCommits } = require('../services/github');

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

module.exports = { getRepos, getCommits };
