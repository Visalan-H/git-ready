// AI co-author detection and removal. It must strip AI trailers and leave everything
// else alone: human co-authors, and body text that merely mentions a tool.

import { test, expect } from 'bun:test';
import { aiCoAuthors, hasAiTrailer, stripAiTrailers } from './trailers';

test.each([
    'Co-authored-by: Claude <noreply@anthropic.com>',
    'Co-authored-by: Claude Opus 4.8 <noreply@anthropic.com>',
    'co-authored-by: GitHub Copilot <copilot@github.com>',
    'Co-authored-by: Cursor Agent <cursor@anysphere.co>',
    'Co-Authored-By: ChatGPT <bot@openai.com>',
    'Co-authored-by: Devin AI <devin@cognition.ai>',
])('"%s" is an AI trailer', (line) => {
    expect(hasAiTrailer(`feat: x\n\n${line}`)).toBe(true);
});

test('a human co-author is not an AI trailer', () => {
    expect(hasAiTrailer('feat: x\n\nCo-authored-by: Jane Dev <jane@example.com>')).toBe(false);
});

test('a body that mentions a tool, outside a trailer, is not an AI trailer', () => {
    expect(hasAiTrailer('feat: x\n\nGenerated the fixtures with Claude, then checked them.')).toBe(false);
});

test('the identities are listed as written, without the trailer key', () => {
    const message = 'feat: x\n\nCo-authored-by: Claude <noreply@anthropic.com>\nCo-authored-by: Jane <j@x.com>';
    expect(aiCoAuthors(message)).toEqual(['Claude <noreply@anthropic.com>']);
});

test('stripping removes AI trailers, keeps humans, and leaves no dangling blank lines', () => {
    const message = [
        'feat: x',
        '',
        'Real body.',
        '',
        'Co-authored-by: Claude <noreply@anthropic.com>',
        'Co-authored-by: Jane <j@x.com>',
        'Co-authored-by: Cursor Agent <cursor@anysphere.co>',
        '',
    ].join('\n');

    expect(stripAiTrailers(message)).toBe('feat: x\n\nReal body.\n\nCo-authored-by: Jane <j@x.com>');
});

test('stripping the only trailer leaves just the message', () => {
    expect(stripAiTrailers('feat: x\n\nCo-authored-by: Claude <noreply@anthropic.com>\n')).toBe('feat: x');
});

test('a message with no AI trailer comes back unchanged apart from trailing blank lines', () => {
    expect(stripAiTrailers('feat: x\n\nbody')).toBe('feat: x\n\nbody');
});
