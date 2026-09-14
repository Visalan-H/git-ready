const axios = require('axios');

const MODEL = 'claude-haiku-4-5-20251001';
const MAX_TOKENS = 200;

// Above this many characters of combined patch, the diff is more than a Haiku call
// should carry. The caller falls back to filenames instead of sending it.
const MAX_PATCH_CHARS = 12000;

const SYSTEM_PROMPT = `You write a single commit message from a git diff or a list of
changed files. Reply with the message text only, one line, no prose, no backticks, no
quotes around it. Use Conventional Commits style (feat:, fix:, chore:, docs:, etc.) when
the change clearly fits one of those types; otherwise write a plain, specific summary.
Never repeat the current message back unchanged.`;

/**
 * Builds the prompt from a patch or a filename list and returns the model's reply.
 *
 * `post` defaults to axios.post and exists so tests can inject a stub instead of
 * hitting the real API. This function holds no GitHub token and never calls decrypt,
 * matching the spec's rule that the LLM key has one spend site.
 */
async function suggestMessage({ patch, filenames, currentMessage }, post = axios.post) {
    const body = patch
        ? `Current message: ${currentMessage}\n\nDiff:\n${patch}`
        : `Current message: ${currentMessage}\n\nChanged files (diff omitted, too large):\n${filenames.join('\n')}`;

    const response = await post(
        'https://api.anthropic.com/v1/messages',
        {
            model: MODEL,
            max_tokens: MAX_TOKENS,
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: body }],
        },
        {
            headers: {
                'x-api-key': process.env.ANTHROPIC_API_KEY,
                'anthropic-version': '2023-06-01',
                'content-type': 'application/json',
            },
        },
    );

    return response.data.content[0].text.trim();
}

module.exports = { suggestMessage, MAX_PATCH_CHARS };
