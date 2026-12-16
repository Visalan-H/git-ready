const { getRepo, getCommitPatch } = require('../services/github');
const { githubFailure, ownsRepo, notOwner } = require('../utils/upstream');
const { suggestMessage, MAX_PATCH_CHARS } = require('../services/suggest');
const { decryptGroqKey } = require('../services/crypto');

// The full 40-character id, which is what the website sends.
const SHA = /^[0-9a-f]{40}$/i;

// A coded 503 is about the user's key, so the client shows its text, not "turned off".
const NEEDS_KEY = 'needs-key';
const BAD_KEY = 'bad-key';

// Suggests a message from the commit's diff, or from its filenames when the diff is big.
async function getSuggestion(req, res) {
    const { owner, repo } = req.params;
    // Express 5 leaves req.body undefined when no body was sent.
    const { sha } = req.body ?? {};

    if (!sha) {
        return res.status(400).json({ error: 'sha is required' });
    }

    if (typeof sha !== 'string' || !SHA.test(sha)) {
        return res.status(400).json({ error: 'Invalid commit id' });
    }

    if (req.viaCli) {
        try {
            if (!ownsRepo(await getRepo(req.user.accessToken, owner, repo), req.user)) return notOwner(res);
        } catch (err) {
            console.error('Failed to read the repository:', err.message);
            return githubFailure(err, res);
        }
    }

    // The user's own key wins. Without one, the shared key covers a small daily trial,
    // which the route counts before this handler runs.
    const ownKey = Boolean(req.user.groqKey);
    const apiKey = ownKey ? decryptGroqKey(req.user.groqKey) : process.env.GROQ_API_KEY;

    if (!apiKey) {
        return res.status(503).json({ error: 'Add your Groq key in the account menu to get suggestions.', code: NEEDS_KEY });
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
            const message = await suggestMessage(
                { patch: oversized ? null : patch, filenames, currentMessage },
                apiKey,
            );

            return res.json({ message, source });
        } catch (err) {
            // Never log the axios error: its config.headers hold the API key.
            console.error('LLM suggestion failed:', err.message);

            const status = err.response?.status;

            // Only the user can fix their own key, so these two say what to do.
            if (ownKey && status === 401) {
                return res.status(503).json({ error: 'Groq rejected your key. Replace it in the account menu.', code: BAD_KEY });
            }

            if (ownKey && status === 429) {
                return res.status(429).json({ error: 'Your Groq key hit its rate limit. Try again in a minute.' });
            }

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
