const { getCommitPatch } = require('../services/github');
const { suggestMessage, MAX_PATCH_CHARS } = require('../services/suggest');

/**
 * A suggested message for one commit, drawn from its diff or, past the size threshold,
 * from its changed filenames. The route never writes to the pending-edit set; accepting
 * the suggestion is a client action that goes through the existing edit path.
 */
async function getSuggestion(req, res) {
    const { owner, repo } = req.params;
    // Express 5 leaves req.body undefined when no body was sent.
    const { sha } = req.body ?? {};

    if (!sha) {
        return res.status(400).json({ error: 'sha is required' });
    }

    // Suggestions are opt-in and the key may not be set. Answer the same way an LLM
    // outage does, so the client keeps a plain editable field and the rest still works.
    if (!process.env.GROQ_API_KEY) {
        return res.status(503).json({ error: 'Suggestion unavailable' });
    }

    try {
        const { patch, filenames, currentMessage } = await getCommitPatch(
            req.user.accessToken,
            owner,
            repo,
            sha,
        );

        const oversized = patch.length > MAX_PATCH_CHARS;
        const source = oversized ? 'filenames' : 'diff';

        try {
            const message = await suggestMessage({
                patch: oversized ? null : patch,
                filenames,
                currentMessage,
            });

            return res.json({ message, source });
        } catch (err) {
            // Never log the axios error object itself: it carries the api key in
            // config.headers, and that would put a live credential in the log.
            console.error('LLM suggestion failed:', err.message);
            return res.status(503).json({ error: 'Suggestion unavailable' });
        }
    } catch (err) {
        console.error('Failed to fetch commit patch:', err.message);

        const status = err.response?.status;

        if (status === 401) {
            return res.status(401).json({ error: 'GitHub token is no longer valid' });
        }

        if (status === 404) {
            return res.status(404).json({ error: 'Commit not found' });
        }

        res.status(502).json({ error: 'Failed to reach GitHub' });
    }
}

/**
 * One commit's diff, for the review pane to show beside the suggestion. Same read as
 * getSuggestion uses, minus the LLM call, so the client can render the change the message
 * was drawn from without the suggestion round trip carrying the whole patch back.
 */
async function getPatch(req, res) {
    const { owner, repo, sha } = req.params;

    try {
        const { patch, filenames } = await getCommitPatch(req.user.accessToken, owner, repo, sha);
        return res.json({ patch, filenames });
    } catch (err) {
        console.error('Failed to fetch commit patch:', err.message);

        const status = err.response?.status;

        if (status === 401) {
            return res.status(401).json({ error: 'GitHub token is no longer valid' });
        }

        if (status === 404) {
            return res.status(404).json({ error: 'Commit not found' });
        }

        res.status(502).json({ error: 'Failed to reach GitHub' });
    }
}

module.exports = { getSuggestion, getPatch };
