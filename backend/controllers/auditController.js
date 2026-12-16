const { getRepo, listCommits, listEmails } = require('../services/github');
const { audit } = require('../services/audit');
const { ownsRepo, notOwner } = require('../utils/upstream');

// Sends the commits with the findings, so the screen and the audit cannot disagree.
// head is the branch tip, which a CLI plan pins.
async function getAudit(req, res) {
    const { owner, repo } = req.params;

    try {
        const meta = await getRepo(req.user.accessToken, owner, repo);

        if (req.viaCli && !ownsRepo(meta, req.user)) return notOwner(res);

        const branch = req.query.branch || meta.default_branch;

        const [commits, emails] = await Promise.all([
            // A tag can share a branch's name, and a bare name may resolve to the tag.
            listCommits(req.user.accessToken, owner, repo, req.viaCli ? `refs/heads/${branch}` : branch),
            // Older tokens lack `user:email`. Skip the email check, not the audit.
            listEmails(req.user.accessToken).catch(() => []),
        ]);

        res.json({ branch, head: commits[0]?.sha ?? null, commits, ...audit(commits, { githubId: req.user.githubId, login: req.user.username, emails }) });
    } catch (err) {
        console.error('Failed to audit:', err.message);

        const status = err.response?.status;

        if (status === 401) {
            return res.status(401).json({ error: 'GitHub token is no longer valid' });
        }

        if (status === 404) {
            return res.status(404).json({ error: 'Repository or branch not found' });
        }

        if (status === 409) {
            // GitHub's answer for an empty repository, and there is nothing to audit.
            return res.json({ branch: null, head: null, commits: [], window: 0, findings: [] });
        }

        res.status(502).json({ error: 'Failed to reach GitHub' });
    }
}

module.exports = { getAudit };
