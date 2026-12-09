// AI co-author detection and removal. It must strip AI trailers and leave everything
// else alone: human co-authors, and body text that merely mentions a tool.

import { test, expect } from 'bun:test';
import type { Commit } from './github';
import { aiCoAuthors, hasAiTrailer, removesAiCoAuthors, stripAiTrailers } from './trailers';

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

test.each([
    'Co-authored-by: Copilot <175728472+Copilot@users.noreply.github.com>',
    'Co-authored-by: Copilot <198982749+Copilot@users.noreply.github.com>',
    'Co-authored-by: devin-ai-integration[bot] <158243242+devin-ai-integration[bot]@users.noreply.github.com>',
    'Co-authored-by: gemini-code-assist[bot] <176961590+gemini-code-assist[bot]@users.noreply.github.com>',
    'Co-authored-by: google-labs-jules[bot] <161369871+google-labs-jules[bot]@users.noreply.github.com>',
    'Co-authored-by: Cursor Agent <cursoragent@cursor.com>',
    'Co-authored-by: aider (gpt-4o) <aider@aider.chat>',
    'Co-authored-by: Codex <codex@openai.com>',
    'Co-authored-by: Assistant <NoReply@Anthropic.com>',
])('"%s" is an AI trailer by address', (line) => {
    expect(hasAiTrailer(`feat: x

${line}`)).toBe(true);
});

test.each([
    'Co-authored-by: Devin Patel <devin@acme.io>',
    'Co-authored-by: Ana Cursor <ana@x.io>',
    'Co-authored-by: Jo <bard@poets.org>',
    'Co-authored-by: Claude Monet <claude@louvre.fr>',
    'Co-authored-by: Jane Dev',
])('the human trailer "%s" survives', (line) => {
    const message = `feat: x

${line}`;
    expect(hasAiTrailer(message)).toBe(false);
    expect(stripAiTrailers(message)).toBe(message);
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

test('stripping a leading trailer leaves the prose below it as the subject', () => {
    const message = 'Co-authored-by: Claude <noreply@anthropic.com>\n\nfeat: x\n\nbody';

    expect(stripAiTrailers(message)).toBe('feat: x\n\nbody');
});

test('a message with no AI trailer comes back unchanged apart from trailing blank lines', () => {
    expect(stripAiTrailers('feat: x\n\nbody')).toBe('feat: x\n\nbody');
});

// --- removesAiCoAuthors ------------------------------------------------------------

function commit(sha: string, message: string): Commit {
    const who = { name: 'Me', email: 'me@x.com', date: '2024-01-01T00:00:00Z' };
    return { sha, parents: [], commit: { tree: { sha: 't' }, message, author: who, committer: who } };
}

const credited = commit('a', 'feat: x\n\nCo-authored-by: Claude <noreply@anthropic.com>');
const plain = commit('b', 'fix: y');

test('stripping the trailer from a message counts as removing an AI co-author', () => {
    expect(removesAiCoAuthors([credited, plain], { a: { message: 'feat: x' } })).toBe(true);
});

test('squashing a credited commit counts, because its message is dropped', () => {
    expect(removesAiCoAuthors([plain, credited], { a: { squash: true } })).toBe(true);
});

test('removing one of two AI co-authors counts', () => {
    const two = commit(
        'c',
        'feat: z\n\nCo-authored-by: Claude <noreply@anthropic.com>\nCo-authored-by: Cursor Agent <cursor@anysphere.co>',
    );
    const edits = { c: { message: 'feat: z\n\nCo-authored-by: Claude <noreply@anthropic.com>' } };

    expect(removesAiCoAuthors([two], edits)).toBe(true);
});

test('edits that keep the trailer, or touch other commits, do not count', () => {
    const kept = { a: { message: 'feat: better x\n\nCo-authored-by: Claude <noreply@anthropic.com>' } };

    expect(removesAiCoAuthors([credited, plain], kept)).toBe(false);
    expect(removesAiCoAuthors([credited, plain], { a: { authorDate: '2024-02-01T00:00:00Z' } })).toBe(false);
    expect(removesAiCoAuthors([credited, plain], { b: { message: 'fix: clearer y' } })).toBe(false);
    expect(removesAiCoAuthors([credited, plain], {})).toBe(false);
});
