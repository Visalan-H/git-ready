const { getRepo, listCommits, listEmails } = require('../services/github');
const { audit } = require('../services/audit');

/**
 * Everything the audit screen needs, in one request: the window of commits, the
 * findings over them, and the branch they came from.
 *
 * The commits ride along deliberately. The screen renders them and the user edits
 * them, so a second round trip for the same data would only add a way for the two
 * to disagree.
 */
async function getAudit(req, res) {
    const { owner, repo } = req.params;

    try {
        const meta = await getRepo(req.user.accessToken, owner, repo);
        const branch = req.query.branch || meta.default_branch;

        const [commits, emails] = await Promise.all([
            listCommits(req.user.accessToken, owner, repo, branch),
            // A token issued before `user:email` was requested cannot read these, and
            // one missing check is a better outcome than a failed audit. The email
            // finding just does not fire.
            listEmails(req.user.accessToken).catch(() => []),
        ]);

        res.json({ branch, commits, ...audit(commits, { githubId: req.user.githubId, login: req.user.username, emails }) });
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
            return res.json({ branch: null, commits: [], window: 0, findings: [] });
        }

        res.status(502).json({ error: 'Failed to reach GitHub' });
    }
}

module.exports = { getAudit };
