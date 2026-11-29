import { describe, expect, test } from 'bun:test';
import type { Commit } from './github';
import type { Problem } from './queue';
import { rowOf } from './commitRows';

const commit = (sha: string, email = 'a@b.co'): Commit => ({
    sha,
    parents: [],
    commit: {
        tree: { sha: 't' },
        message: 'x',
        author: { name: 'A', email, date: '2024-01-01T00:00:00Z' },
        committer: { name: 'A', email, date: '2024-01-01T00:00:00Z' },
    },
});

const problem = (id: string, shas: string[], open: string[]): Problem => ({
    id,
    title: id,
    detail: '',
    tone: 'bad',
    shas,
    open,
    fixed: shas.length - open.length,
});

describe('rowOf', () => {
    test('an open vague message needs a fix', () => {
        const row = rowOf(commit('a'), [problem('vague-message', ['a'], ['a'])], {});
        expect(row.state).toBe('fix');
        expect(row.tags).toEqual([{ tone: 'bad', label: 'vague' }]);
        expect(row.vague).toBe(true);
    });

    test('an open wrong email shows the email', () => {
        const row = rowOf(commit('a', 'v@old.local'), [problem('unlinked-email', ['a'], ['a'])], {});
        expect(row.tags).toEqual([{ tone: 'warn', label: 'v@old.local' }]);
        expect(row.vague).toBe(false);
    });

    test('a fixed problem reads as fixed', () => {
        const row = rowOf(commit('a'), [problem('vague-message', ['a'], [])], { a: { message: 'y' } });
        expect(row.state).toBe('done');
        expect(row.tags).toEqual([{ tone: 'acc', label: 'fixed' }]);
    });

    test('an edit with no problem reads as edited', () => {
        const row = rowOf(commit('a'), [], { a: { message: 'y' } });
        expect(row.state).toBe('done');
        expect(row.tags).toEqual([{ tone: 'acc', label: 'edited' }]);
    });

    test('an untouched clean commit has no tags', () => {
        const row = rowOf(commit('a'), [problem('vague-message', ['b'], ['b'])], {});
        expect(row).toEqual({ state: 'clean', tags: [], vague: false });
    });

    test('a commit with one open and one fixed problem still needs a fix', () => {
        const row = rowOf(
            commit('a'),
            [problem('vague-message', ['a'], []), problem('unlinked-email', ['a'], ['a'])],
            { a: { message: 'y' } },
        );
        expect(row.state).toBe('fix');
        expect(row.tags.map((t) => t.tone)).toEqual(['warn']);
    });
});
