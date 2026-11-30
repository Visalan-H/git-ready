const { listRepos, listCommits, setRepoPrivate } = require('../services/github');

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

async function setVisibility(req, res) {
    const { owner, repo } = req.params;
    const isPrivate = req.body?.private;

    if (typeof isPrivate !== 'boolean') {
        return res.status(400).json({ error: 'private must be true or false' });
    }

    try {
        res.json(await setRepoPrivate(req.user.accessToken, owner, repo, isPrivate));
    } catch (err) {
        console.error('Failed to change visibility:', err.message);

        const status = err.response?.status;

        if (status === 401) {
            return res.status(401).json({ error: 'GitHub token is no longer valid' });
        }

        if (status === 403 || status === 422) {
            return res.status(status).json({
                error: 'GitHub refused. Forks, some organization repos, and repos you do not admin cannot change visibility.',
            });
        }

        if (status === 404) {
            return res.status(404).json({ error: 'Repository not found' });
        }

        res.status(502).json({ error: 'Failed to reach GitHub' });
    }
}

module.exports = { getRepos, getCommits, setVisibility };
