// suggestMessage is the seam: it takes an injected `post` in place of axios.post, so
// these tests assert prompt construction and response mapping with no network call and
// no real key. Run with `bun test`.

const { test, expect } = require('bun:test');
const { suggestMessage, keyWorks, MAX_PATCH_CHARS } = require('../services/suggest');

// Builds a stub matching axios.post's (url, body, config) signature and records the
// call so a test can inspect what was sent.
function stubPost(text) {
    const calls = [];
    const post = async (url, body, config) => {
        calls.push({ url, body, config });
        return { data: { choices: [{ message: { content: text } }] } };
    };
    return { post, calls };
}

test('a diff and the current message reach the prompt, and the reply comes back trimmed', async () => {
    const { post, calls } = stubPost('  fix: handle empty input  ');

    const message = await suggestMessage(
        { patch: '- old line\n+ new line', filenames: ['a.js'], currentMessage: 'fix' },
        'test-key',
        post,
    );

    expect(message).toBe('fix: handle empty input');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(calls[0].body.model).toBe('openai/gpt-oss-20b');
    expect(calls[0].body.messages[1].content).toContain('- old line\n+ new line');
    expect(calls[0].body.messages[1].content).toContain('fix');
    expect(calls[0].config.headers.Authorization).toBe('Bearer test-key');
});

test('a null patch falls back to the filename list in the prompt', async () => {
    const { post, calls } = stubPost('chore: touch config files');

    const message = await suggestMessage(
        { patch: null, filenames: ['a.js', 'b.js'], currentMessage: 'update' },
        'test-key',
        post,
    );

    expect(message).toBe('chore: touch config files');
    expect(calls[0].body.messages[1].content).toContain('a.js');
    expect(calls[0].body.messages[1].content).toContain('b.js');
    expect(calls[0].body.messages[1].content).not.toContain('Diff:');
});

test('an LLM failure propagates as a rejected promise, which the controller turns into 503', async () => {
    const post = async () => {
        throw new Error('network error');
    };

    await expect(
        suggestMessage({ patch: 'x', filenames: [], currentMessage: 'wip' }, 'test-key', post),
    ).rejects.toThrow('network error');
});

test('a reply with no content, as when the model spends its tokens reasoning, is an error', async () => {
    const { post } = stubPost('   ');

    await expect(
        suggestMessage({ patch: 'x', filenames: [], currentMessage: 'wip' }, 'test-key', post),
    ).rejects.toThrow('no message');
});

test('GROQ_MODEL overrides the default, and a model that does not reason gets no reasoning fields', async () => {
    const { post, calls } = stubPost('fix: y');
    process.env.GROQ_MODEL = 'some/plain-model';

    try {
        await suggestMessage({ patch: 'x', filenames: [], currentMessage: 'wip' }, 'test-key', post);
    } finally {
        delete process.env.GROQ_MODEL;
    }

    expect(calls[0].body.model).toBe('some/plain-model');
    expect(calls[0].body).not.toHaveProperty('reasoning_effort');
});

test('the oversized-diff threshold is exported so the controller and this test share one number', () => {
    expect(MAX_PATCH_CHARS).toBe(12000);
});

test('keyWorks says yes to a key Groq accepts and no to one it rejects with 401', async () => {
    const seen = [];

    expect(await keyWorks('good', async (url, config) => (seen.push({ url, config }), { data: {} }))).toBe(true);
    expect(seen[0].url).toBe('https://api.groq.com/openai/v1/models');
    expect(seen[0].config.headers.Authorization).toBe('Bearer good');

    const rejected = Object.assign(new Error('401'), { response: { status: 401 } });
    expect(await keyWorks('bad', async () => Promise.reject(rejected))).toBe(false);
});

test('keyWorks throws when Groq cannot be reached, so the caller does not blame the key', async () => {
    await expect(keyWorks('any', async () => Promise.reject(new Error('timeout')))).rejects.toThrow('timeout');
});
