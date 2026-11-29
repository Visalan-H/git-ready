const PROTECTED_BRANCH =
    'This branch blocks force pushes on GitHub. Allow force pushes in its protection rules, or download the rewrite instead.';

/** A failed GitHub read: the statuses that mean something to the user, 502 otherwise. */
function githubFailure(err, res) {
    const status = err.response?.status;

    if (status === 401) {
        return res.status(401).json({ error: 'GitHub token is no longer valid' });
    }

    if (status === 404) {
        return res.status(404).json({ error: 'Repository or branch not found' });
    }

    res.status(502).json({ error: 'Could not reach GitHub' });
}

/**
 * A failed worker call. Only its 413 is meant for the user. A 401 or 400 from the worker
 * is a misconfiguration or a bug on this side, never the user's token (PRD 6).
 */
function workerFailure(err, res, error) {
    if (err.response?.status === 413) {
        return res.status(413).json({ error: err.response.data?.error });
    }

    res.status(502).json({ error });
}

module.exports = { githubFailure, workerFailure, PROTECTED_BRANCH };
