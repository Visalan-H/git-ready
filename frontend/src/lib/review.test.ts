import { describe, expect, test } from 'bun:test';
import type { Commit } from './github';
import { reviewRows } from './review';

function commit(sha: string, message: string, email = 'a@x.dev'): Commit {
    const who = { name: 'Ann', email, date: '2025-03-04T10:00:00Z' };
    return { sha, parents: [], commit: { tree: { sha: 't' }, message, author: who, committer: who } };
}

const history = [commit('d', 'docs: top'), commit('c', 'wip\n\nbody'), commit('b', 'fix again'), commit('a', 'old')];

describe('reviewRows', () => {
    test('stops at the oldest edited commit', () => {
        expect(reviewRows(history, { c: { message: 'feat: x' } }).map((r) => r.key)).toEqual(['d:same', 'c:message']);
    });

    test('shows a message change as old to new subject', () => {
        const [, row] = reviewRows(history, { c: { message: 'feat: x\n\nbody' } });
        expect(row).toMatchObject({ kind: 'changed', before: 'wip', after: 'feat: x' });
    });

    test('shows a squashed commit as folded', () => {
        const rows = reviewRows(history, { b: { squash: true } });
        expect(rows.at(-1)).toMatchObject({ kind: 'fold', before: 'fix again', after: 'squashed into the commit above' });
    });

    test('shows an email change as old to new', () => {
        const rows = reviewRows(history, { d: { authorEmail: 'new@x.dev' } });
        expect(rows).toEqual([{ key: 'd:author', kind: 'changed', before: 'a@x.dev', after: 'new@x.dev' }]);
    });

    test('keeps unchanged commits in the range faint', () => {
        expect(reviewRows(history, { b: { message: 'fix: y' } })[1]).toMatchObject({ kind: 'same', after: 'wip' });
    });

    test('an edit equal to the original is unchanged', () => {
        expect(reviewRows(history, { d: { message: 'docs: top' } })[0].kind).toBe('same');
    });

    test('no edits means no rows', () => {
        expect(reviewRows(history, {})).toEqual([]);
    });
});
