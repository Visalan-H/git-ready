const axios = require('axios');

// The cheapest Groq production model. GROQ_MODEL overrides it when Groq retires it.
const DEFAULT_MODEL = 'openai/gpt-oss-20b';
const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const MODELS_ENDPOINT = 'https://api.groq.com/openai/v1/models';

// Most of this budget is for the model's reasoning, which counts against it.
const MAX_TOKENS = 1024;
const TIMEOUT_MS = 20000;

// Past this size the caller sends filenames instead of the diff.
const MAX_PATCH_CHARS = 12000;

const SYSTEM_PROMPT = `You write a single commit message from a git diff or a list of
changed files. Reply with the message text only, one line, no prose, no backticks, no
quotes around it. Use Conventional Commits style (feat:, fix:, chore:, docs:, etc.) when
the change clearly fits one of those types; otherwise write a plain, specific summary.
Never repeat the current message back unchanged.`;

// `apiKey` is the user's own key or the shared one. `post` lets tests stub the API call.
async function suggestMessage({ patch, filenames, currentMessage }, apiKey, post = axios.post) {
    const body = patch
        ? `Current message: ${currentMessage}\n\nDiff:\n${patch}`
        : `Current message: ${currentMessage}\n\nChanged files (diff omitted, too large):\n${filenames.join('\n')}`;

    const model = process.env.GROQ_MODEL || DEFAULT_MODEL;

    const response = await post(
        ENDPOINT,
        {
            model,
            max_completion_tokens: MAX_TOKENS,
            // Least reasoning, none returned. Groq rejects these on non-reasoning models.
            ...(model.includes('gpt-oss') ? { reasoning_effort: 'low', include_reasoning: false } : {}),
            messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                { role: 'user', content: body },
            ],
        },
        {
            // Without this a hung connection holds the request handler open forever.
            timeout: TIMEOUT_MS,
            headers: {
                Authorization: `Bearer ${apiKey}`,
                'content-type': 'application/json',
            },
        },
    );

    const message = response.data.choices?.[0]?.message?.content?.trim();

    // A reply cut off mid-reasoning is empty. Treat it as an error.
    if (!message) throw new Error('The model returned no message');

    return message;
}

// Listing models is free, so it proves a key works without spending its quota.
// Resolves true for a working key, false for one Groq rejects, and throws otherwise.
async function keyWorks(apiKey, get = axios.get) {
    try {
        await get(MODELS_ENDPOINT, { timeout: TIMEOUT_MS, headers: { Authorization: `Bearer ${apiKey}` } });
        return true;
    } catch (err) {
        if (err.response?.status === 401) return false;
        throw err;
    }
}

module.exports = { suggestMessage, keyWorks, MAX_PATCH_CHARS };
