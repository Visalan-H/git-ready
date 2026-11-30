import { describe, expect, test } from 'bun:test';
import type { Commit } from './github';
import type { Problem } from './queue';
import { fixedCount, reviewRows } from './review';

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

    test('shows each removed trailer when the subject stays', () => {
        const trailers = 'feat: x\n\nCo-authored-by: Bot <b@x.dev>\nCo-authored-by: Ann <a@x.dev>';
        const rows = reviewRows([commit('e', trailers)], { e: { message: 'feat: x\n\nCo-authored-by: Ann <a@x.dev>' } });
        expect(rows).toEqual([
            { key: 'e:message:0', kind: 'changed', before: 'Co-authored-by: Bot <b@x.dev>', after: 'removed' },
        ]);
    });

    test('says the body changed when the subject stays and lines are added', () => {
        const rows = reviewRows([commit('e', 'feat: x')], { e: { message: 'feat: x\n\nWhy it changed.' } });
        expect(rows).toEqual([{ key: 'e:message', kind: 'changed', before: 'feat: x', after: 'feat: x, body edited' }]);
    });

    test('shows a squashed commit as folded', () => {
        const rows = reviewRows(history, { b: { squash: true } });
        expect(rows.at(-1)).toMatchObject({ kind: 'fold', before: 'fix again', after: 'squashed into the commit above' });
    });

    test('shows an email change as old to new', () => {
        const rows = reviewRows(history, { d: { authorEmail: 'new@x.dev' } });
        expect(rows).toEqual([{ key: 'd:author', kind: 'changed', before: 'a@x.dev', after: 'new@x.dev' }]);
    });

    test('shows the name and email when the name changes', () => {
        const rows = reviewRows(history, { d: { authorName: 'Ann Lee' } });
        expect(rows).toEqual([
            { key: 'd:author', kind: 'changed', before: 'Ann <a@x.dev>', after: 'Ann Lee <a@x.dev>' },
        ]);
    });

    test('shows both identities when the name and email change', () => {
        const [row] = reviewRows(history, { d: { authorName: 'Ann Lee', authorEmail: 'new@x.dev' } });
        expect(row).toMatchObject({ before: 'Ann <a@x.dev>', after: 'Ann Lee <new@x.dev>' });
    });

    test('shows the day when a date moves to another day', () => {
        const [row] = reviewRows(history, { d: { authorDate: '2025-03-06T10:00:00Z' } });
        expect(row).toEqual({ key: 'd:date', kind: 'changed', before: '2025-03-04', after: '2025-03-06' });
    });

    test('shows the time when a date stays on the same day', () => {
        const [row] = reviewRows(history, { d: { authorDate: '2025-03-04T11:00:00Z' } });
        expect(row).toMatchObject({ before: '2025-03-04 10:00Z', after: '2025-03-04 11:00Z' });
    });

    test('shows the offset when only the timezone changes', () => {
        const [row] = reviewRows(history, { d: { authorDate: '2025-03-04T15:30:00+05:30' } });
        expect(row).toMatchObject({ before: '2025-03-04 10:00Z', after: '2025-03-04 15:30+05:30' });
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

describe('fixedCount', () => {
    const problem = (id: string, shas: string[], open: string[]): Problem => ({
        id,
        title: id,
        detail: '',
        tone: 'bad',
        shas,
        open,
        fixed: shas.length - open.length,
    });

    test('counts a commit only when no flagged problem is left on it', () => {
        const problems = [problem('vague-message', ['a', 'b', 'c'], ['b']), problem('unlinked-email', ['a', 'b'], ['a'])];
        expect(fixedCount(problems)).toBe(1);
    });

    test('ignores an edit that fixed nothing', () => {
        expect(fixedCount([problem('vague-message', ['a'], ['a'])])).toBe(0);
    });

    test('is zero with no problems', () => {
        expect(fixedCount([])).toBe(0);
    });
});
