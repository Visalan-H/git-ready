const { getRepo } = require('../services/github');
const { listBackups, dispatchRestore, streamUrl } = require('../services/worker');

/**
 * Every restore point the worker has ever cut for this repository.
 *
 * Cheap enough to answer inline: the worker reads them with ls-remote, so nothing is
 * cloned and nothing touches disk.
 */
async function getBackups(req, res) {
    const { owner, repo } = req.params;

    try {
        res.json(await listBackups(req.user.accessToken, { owner, repo }));
    } catch (err) {
        console.error('Failed to list restore points:', err.message);
        relay(err, res);
    }
}

/**
 * Roll a branch back to a restore point.
 *
 * This is a force-push, so it goes through the worker exactly as a rewrite does:
 * 202 with a stream URL, and the branch tip is leased against the clone so a stale
 * restore point list cannot silently clobber work pushed since.
 */
async function startRestore(req, res) {
    const { owner, repo } = req.params;
    const { branch, backupRef } = req.body ?? {};

    if (!backupRef) {
        return res.status(400).json({ error: 'backupRef is required' });
    }

    try {
        const meta = await getRepo(req.user.accessToken, owner, repo);

        // PRD 4.4: owned repos only. Force-pushing a repo the user only collaborates on
        // rewrites history other people have already pulled.
        if (meta.owner.toLowerCase() !== req.user.username.toLowerCase()) {
            return res.status(403).json({ error: 'GitReady only rewrites repositories you own' });
        }

        const job = await dispatchRestore(req.user.accessToken, {
            owner,
            repo,
            branch: branch || meta.default_branch,
            sizeKb: meta.sizeKb,
            backupRef,
        });

        res.status(202).json({ jobId: job.jobId, streamUrl: streamUrl(job) });
    } catch (err) {
        console.error('Failed to start restore:', err.message);
        relay(err, res);
    }
}

/** The upstream status if it means something to the user, 502 otherwise. */
function relay(err, res) {
    const status = err.response?.status;

    if (status === 401) {
        return res.status(401).json({ error: 'GitHub token is no longer valid' });
    }

    if (status === 404) {
        return res.status(404).json({ error: 'Repository or branch not found' });
    }

    if (status === 400 || status === 413) {
        return res.status(status).json({ error: err.response.data?.error });
    }

    res.status(502).json({ error: 'Could not reach the rewrite worker' });
}

module.exports = { getBackups, startRestore };
