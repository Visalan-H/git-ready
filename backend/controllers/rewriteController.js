const { getRepo, blocksForcePush } = require('../services/github');
const { dispatchRewrite, streamUrl, artifactUrl } = require('../services/worker');
const { githubFailure, workerFailure, PROTECTED_BRANCH } = require('../utils/upstream');

// Checks the repo, then hands the edits to the worker and answers 202 with a stream
// URL. No commit list is sent: the worker reads commits from its own clone.
async function startRewrite(req, res) {
    const { owner, repo } = req.params;
    const { branch, edits, output, refreshContributors, expectedHead } = req.body ?? {};
    const download = output === 'download';

    if (expectedHead !== undefined && !/^[0-9a-f]{40}$/.test(expectedHead)) {
        return res.status(400).json({ error: 'expectedHead must be a 40-character commit SHA' });
    }

    let meta;

    try {
        meta = await getRepo(req.user.accessToken, owner, repo);
    } catch (err) {
        console.error('Failed to read the repository:', err.message);
        return githubFailure(err, res);
    }

    // Owned repos only, because others may have pulled a shared repo. Compare ids,
    // because a login can be renamed and reused.
    if (String(meta.ownerId) !== req.user.githubId) {
        return res
            .status(403)
            .json({ error: 'GitReady only rewrites repositories you own', code: 'not-owner' });
    }

    const target = branch || meta.default_branch;

    // Refuse early, before a clone. If the check itself fails, GitHub decides at push.
    if (!download) {
        try {
            if (await blocksForcePush(req.user.accessToken, owner, repo, target)) {
                return res.status(409).json({ error: PROTECTED_BRANCH, code: 'protected-branch' });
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
            userId: req.user.githubId,
            edits,
            expectedHead,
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
        // The files exist only after the done event.
        downloads: download
            ? { zip: artifactUrl(job, 'zip'), bundle: artifactUrl(job, 'bundle') }
            : undefined,
    });
}

module.exports = { startRewrite };
