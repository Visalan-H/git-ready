const { getRepo } = require('../services/github');
const { dispatchRewrite, streamUrl, artifactUrl } = require('../services/worker');

/**
 * Pre-flight against GitHub, then hand the edits to the worker. Returns 202 with a
 * stream URL rather than a result — the clone dominates the wall time, so the
 * browser watches progress instead of holding a request open.
 *
 * The commit list is deliberately not sent. The worker clones the repo anyway, so it
 * reads the commits from there: same data, one fewer round trip, and no window in
 * which a REST snapshot and the clone can disagree.
 */
async function startRewrite(req, res) {
    const { owner, repo } = req.params;
    const { branch, edits, output, refreshContributors } = req.body ?? {};
    const download = output === 'download';

    try {
        const meta = await getRepo(req.user.accessToken, owner, repo);

        // PRD 4.4: owned repos only. Force-pushing a repo the user only collaborates on
        // rewrites history other people have already pulled.
        if (meta.owner.toLowerCase() !== req.user.username.toLowerCase()) {
            return res.status(403).json({ error: 'GitReady only rewrites repositories you own' });
        }

        const target = branch || meta.default_branch;

        const job = await dispatchRewrite(req.user.accessToken, {
            owner,
            repo,
            branch: target,
            sizeKb: meta.sizeKb,
            edits,
            output: download ? 'download' : 'push',
            // GitHub builds the contributors list from the default branch only, and a
            // download never reaches GitHub, so any other case has nothing to refresh.
            refreshContributors:
                refreshContributors === true && !download && target === meta.default_branch,
        });

        res.status(202).json({
            jobId: job.jobId,
            streamUrl: streamUrl(job),
            // The download links are known up front, but the files only exist once the
            // job finishes, so the browser waits for the done event before using them.
            downloads: download
                ? { zip: artifactUrl(job, 'zip'), bundle: artifactUrl(job, 'bundle') }
                : undefined,
        });
    } catch (err) {
        console.error('Failed to start rewrite:', err.message);

        const status = err.response?.status;

        if (status === 401) {
            return res.status(401).json({ error: 'GitHub token is no longer valid' });
        }

        if (status === 404) {
            return res.status(404).json({ error: 'Repository or branch not found' });
        }

        if (status === 413) {
            return res.status(413).json({ error: err.response.data?.error });
        }

        res.status(502).json({ error: 'Could not start the rewrite' });
    }
}

module.exports = { startRewrite };
