// suggestMessage is the seam: it takes an injected `post` in place of axios.post, so
// these tests assert prompt construction and response mapping with no network call and
// no real key. Run with `bun test`.

const { test, expect } = require('bun:test');
const { suggestMessage, MAX_PATCH_CHARS } = require('../services/suggest');

// Builds a stub matching axios.post's (url, body, config) signature and records the
// call so a test can inspect what was sent.
function stubPost(text) {
    const calls = [];
    const post = async (url, body, config) => {
        calls.push({ url, body, config });
        return { data: { content: [{ text }] } };
    };
    return { post, calls };
}

test('a diff and the current message reach the prompt, and the reply comes back trimmed', async () => {
    const { post, calls } = stubPost('  fix: handle empty input  ');

    const message = await suggestMessage(
        { patch: '- old line\n+ new line', filenames: ['a.js'], currentMessage: 'fix' },
        post,
    );

    expect(message).toBe('fix: handle empty input');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0].body.messages[0].content).toContain('- old line\n+ new line');
    expect(calls[0].body.messages[0].content).toContain('fix');
    expect(calls[0].config.headers['anthropic-version']).toBe('2023-06-01');
});

test('a null patch falls back to the filename list in the prompt', async () => {
    const { post, calls } = stubPost('chore: touch config files');

    const message = await suggestMessage(
        { patch: null, filenames: ['a.js', 'b.js'], currentMessage: 'update' },
        post,
    );

    expect(message).toBe('chore: touch config files');
    expect(calls[0].body.messages[0].content).toContain('a.js');
    expect(calls[0].body.messages[0].content).toContain('b.js');
    expect(calls[0].body.messages[0].content).not.toContain('Diff:');
});

test('an LLM failure propagates as a rejected promise, which the controller turns into 503', async () => {
    const post = async () => {
        throw new Error('network error');
    };

    await expect(
        suggestMessage({ patch: 'x', filenames: [], currentMessage: 'wip' }, post),
    ).rejects.toThrow('network error');
});

test('the oversized-diff threshold is exported so the controller and this test share one number', () => {
    expect(MAX_PATCH_CHARS).toBe(12000);
});
