const axios = require('axios');

// Groq serves this over its OpenAI-compatible API. gpt-oss-20b is the cheapest model
// on Groq's production list, and a one-line commit message needs nothing larger.
// GROQ_MODEL overrides it, because Groq retires model ids a few times a year and a
// swap should not need a deploy of new code.
const DEFAULT_MODEL = 'openai/gpt-oss-20b';
const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

// gpt-oss reasons before it answers, and that reasoning is billed against this same
// budget. A message is one line, so most of this is headroom for the thinking.
const MAX_TOKENS = 1024;
const TIMEOUT_MS = 20000;

// Above this many characters of combined patch, the diff is more than a small model
// call should carry. The caller falls back to filenames instead of sending it.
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

    const model = process.env.GROQ_MODEL || DEFAULT_MODEL;

    const response = await post(
        ENDPOINT,
        {
            model,
            max_completion_tokens: MAX_TOKENS,
            // The least thinking the model offers, and none of it sent back: only the
            // message itself is used. Groq rejects these fields on a model that does
            // not reason, so an override to one of those goes out without them.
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
                Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
                'content-type': 'application/json',
            },
        },
    );

    const message = response.data.choices?.[0]?.message?.content?.trim();

    // A reply cut off mid-reasoning comes back with empty content. An empty commit
    // message is worse than no suggestion, so it fails like any other LLM error.
    if (!message) throw new Error('The model returned no message');

    return message;
}

module.exports = { suggestMessage, MAX_PATCH_CHARS };
