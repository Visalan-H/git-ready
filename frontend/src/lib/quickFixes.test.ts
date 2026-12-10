// The Fix all button's target choice, shared with the CLI. A commit gets a new message,
// or loses its AI trailers, never both.

import { test, expect } from 'bun:test';
import type { Audit, Commit } from './github';
import { quickFixTargets } from './quickFixes';

const TRAILER = 'Co-authored-by: Claude <noreply@anthropic.com>';

function commit(sha: string, message: string): Commit {
    return { sha, commit: { message } } as Commit;
}

function audit(commits: Commit[], findings: Record<string, string[]> = {}): Audit {
    return {
        branch: 'main',
        window: commits.length,
        commits,
        findings: Object.entries(findings).map(([id, shas]) => ({
            id,
            title: id,
            detail: '',
            severity: 1,
            shas,
            count: shas.length,
        })),
    };
}

const shas = (commits: Commit[]) => commits.map((c) => c.sha);

test('a vague commit is a message target', () => {
    const a = audit([commit('a', 'wip'), commit('b', 'feat: x')], { 'vague-message': ['a'] });
    const { messageTargets, aiTargets } = quickFixTargets(a, {});

    expect(shas(messageTargets)).toEqual(['a']);
    expect(aiTargets).toEqual([]);
});

test('a web-editor commit is a message target', () => {
    const a = audit([commit('a', 'Update x.md')], { 'web-editor-default': ['a'] });

    expect(shas(quickFixTargets(a, {}).messageTargets)).toEqual(['a']);
});

test('a commit with an AI trailer on a good message is an AI target', () => {
    const a = audit([commit('a', `feat: x\n\n${TRAILER}`)]);
    const { messageTargets, aiTargets } = quickFixTargets(a, {});

    expect(messageTargets).toEqual([]);
    expect(shas(aiTargets)).toEqual(['a']);
});

test('a vague commit with an AI trailer is a message target only', () => {
    const a = audit([commit('a', `wip\n\n${TRAILER}`)], { 'vague-message': ['a'] });
    const { messageTargets, aiTargets } = quickFixTargets(a, {});

    expect(shas(messageTargets)).toEqual(['a']);
    expect(aiTargets).toEqual([]);
});

test('a vague commit the user already edited is not a message target', () => {
    const a = audit([commit('a', 'wip')], { 'vague-message': ['a'] });

    expect(quickFixTargets(a, { a: { message: 'feat: real' } }).messageTargets).toEqual([]);
});

test('an AI trailer is judged on the edited message', () => {
    const a = audit([commit('a', `feat: x\n\n${TRAILER}`), commit('b', 'feat: y')]);
    const { aiTargets } = quickFixTargets(a, {
        a: { message: 'feat: x' },
        b: { message: `feat: y\n\n${TRAILER}` },
    });

    expect(shas(aiTargets)).toEqual(['b']);
});

test('a message that is only AI trailers is a message target', () => {
    const a = audit([commit('a', TRAILER), commit('b', `\n${TRAILER}\n`)]);
    const { messageTargets, aiTargets } = quickFixTargets(a, {});

    expect(shas(messageTargets)).toEqual(['a', 'b']);
    expect(aiTargets).toEqual([]);
});

test('no audit gives no targets', () => {
    expect(quickFixTargets(null, {})).toEqual({ messageTargets: [], aiTargets: [] });
});
