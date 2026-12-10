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
 * A failed worker call. Only its 413, its 429 (one job per user) and its busy 503 are meant for the user. A 401 or
 * 400 from the worker is a misconfiguration or a bug on this side, never the user's token.
 */
function workerFailure(err, res, error) {
    const status = err.response?.status;

    if (status === 413) {
        return res.status(413).json({ error: err.response.data?.error });
    }

    if (status === 429) {
        return res.status(429).json({ error: err.response.data?.error || error });
    }

    if (status === 503) {
        const retryAfter = err.response.headers?.['retry-after'];
        if (retryAfter) res.set('Retry-After', retryAfter);
        return res.status(503).json({ error: err.response.data?.error || error, code: 'BUSY' });
    }

    res.status(502).json({ error });
}

// Compare ids, because a login can be renamed and reused.
function ownsRepo(meta, user) {
    return String(meta.ownerId) === user.githubId;
}

function notOwner(res) {
    return res.status(403).json({ error: 'GitReady only works on repositories you own', code: 'not-owner' });
}

module.exports = { githubFailure, workerFailure, ownsRepo, notOwner, PROTECTED_BRANCH };
