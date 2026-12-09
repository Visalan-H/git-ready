const { getRepo, blocksForcePush } = require('../services/github');
const { dispatchRewrite, streamUrl, artifactUrl } = require('../services/worker');
const { githubFailure, workerFailure, ownsRepo, notOwner, PROTECTED_BRANCH } = require('../utils/upstream');

const CLI_KEYS = new Set(['branch', 'edits', 'expectedHead']);

// A CLI sign-in may push message edits and nothing else, pinned to the tip it planned against.
function cliRewriteError(body) {
    const { edits, expectedHead } = body ?? {};

    if (!body || Object.keys(body).some((key) => !CLI_KEYS.has(key))) {
        return 'A CLI rewrite takes only branch, edits and expectedHead';
    }

    if (expectedHead === undefined) return 'expectedHead is required';

    if (!edits || typeof edits !== 'object' || Array.isArray(edits)) return 'edits must be an object';

    const messageOnly = Object.values(edits).every(
        (edit) => edit && typeof edit === 'object' && Object.keys(edit).join() === 'message',
    );

    return messageOnly ? null : 'A CLI rewrite may only change messages';
}

// Checks the repo, then hands the edits to the worker and answers 202 with a stream
// URL. No commit list is sent: the worker reads commits from its own clone.
async function startRewrite(req, res) {
    const { owner, repo } = req.params;
    const { branch, edits, output, refreshContributors, expectedHead } = req.body ?? {};
    const download = output === 'download';

    if (req.viaCli) {
        const error = cliRewriteError(req.body);
        if (error) return res.status(400).json({ error });
    }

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

    // Owned repos only, because others may have pulled a shared repo.
    if (!ownsRepo(meta, req.user)) return notOwner(res);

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
                !req.viaCli && refreshContributors === true && !download && target === meta.default_branch,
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
