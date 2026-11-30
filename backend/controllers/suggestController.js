const { getCommitPatch } = require('../services/github');
const { suggestMessage, MAX_PATCH_CHARS } = require('../services/suggest');

// Suggests a message from the commit's diff, or from its filenames when the diff is big.
async function getSuggestion(req, res) {
    const { owner, repo } = req.params;
    // Express 5 leaves req.body undefined when no body was sent.
    const { sha } = req.body ?? {};

    if (!sha) {
        return res.status(400).json({ error: 'sha is required' });
    }

    // With no key, answer as an outage does, so the client keeps a plain text field.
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
            // Never log the axios error: its config.headers hold the API key.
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
