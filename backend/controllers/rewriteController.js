const { getRepo, blocksForcePush } = require('../services/github');
const { dispatchRewrite, streamUrl, artifactUrl } = require('../services/worker');
const { githubFailure, workerFailure, PROTECTED_BRANCH } = require('../utils/upstream');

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

    let meta;

    try {
        meta = await getRepo(req.user.accessToken, owner, repo);
    } catch (err) {
        console.error('Failed to read the repository:', err.message);
        return githubFailure(err, res);
    }

    // PRD 4.4: owned repos only. Force-pushing a repo the user only collaborates on
    // rewrites history other people have already pulled. Ids, not logins: a login can
    // be renamed while a session is open, and later taken by someone else.
    if (String(meta.ownerId) !== req.user.githubId) {
        return res.status(403).json({ error: 'GitReady only rewrites repositories you own' });
    }

    const target = branch || meta.default_branch;

    // A branch that blocks force pushes refuses the push after the whole clone and rewrite have
    // run. A failed check does not block: GitHub still has the last word at push time.
    if (!download) {
        try {
            if (await blocksForcePush(req.user.accessToken, owner, repo, target)) {
                return res.status(409).json({ error: PROTECTED_BRANCH });
            }
        } catch (err) {
            console.error('Failed to read the branch protection:', err.message);
        }
    }

    let job;

    try {
        job = await dispatchRewrite(req.user.accessToken, {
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
    } catch (err) {
        console.error('Failed to start rewrite:', err.message);
        return workerFailure(err, res, 'Could not start the rewrite');
    }

    res.status(202).json({
        jobId: job.jobId,
        streamUrl: streamUrl(job),
        // The download links are known up front, but the files only exist once the
        // job finishes, so the browser waits for the done event before using them.
        downloads: download
            ? { zip: artifactUrl(job, 'zip'), bundle: artifactUrl(job, 'bundle') }
            : undefined,
    });
}

module.exports = { startRewrite };
