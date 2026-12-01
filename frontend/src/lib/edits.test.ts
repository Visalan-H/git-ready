// How one change to a commit folds into the staged edits.

import { test, expect } from 'bun:test';
import { mergeEdit, revertable } from './edits';
import type { Commit } from './github';

const commit: Commit = {
    sha: 'a1',
    parents: [],
    commit: {
        tree: { sha: 't1' },
        message: 'wip',
        author: { name: 'Me', email: 'me@x.com', date: '2024-01-01T00:00:00Z' },
        committer: { name: 'Me', email: 'me@x.com', date: '2024-01-01T00:00:00Z' },
    },
};

test('a change is staged against the commit it names', () => {
    expect(mergeEdit({}, [commit], 'a1', { message: 'feat: x' })).toEqual({ a1: { message: 'feat: x' } });
});

test('setting a field back to the original drops it, and an empty edit drops the commit', () => {
    const staged = { a1: { message: 'feat: x' } };
    expect(mergeEdit(staged, [commit], 'a1', { message: 'wip' })).toEqual({});
});

test('a change for a commit no longer in the history is dropped', () => {
    // A suggestion that lands after a push names a sha the push replaced. Staging it
    // would leave an edit no later push can apply.
    const staged = { a1: { message: 'feat: x' } };
    expect(mergeEdit(staged, [commit], 'gone', { message: 'late' })).toBe(staged);
    expect(mergeEdit(staged, undefined, 'a1', { message: 'late' })).toBe(staged);
});

test('a message with no subject line is not a change, and clears an earlier message edit', () => {
    expect(mergeEdit({}, [commit], 'a1', { message: '' })).toEqual({});
    expect(mergeEdit({}, [commit], 'a1', { message: '\n\nthe body stays' })).toEqual({});
    expect(mergeEdit({}, [commit], 'a1', { message: '  \n ' })).toEqual({});
    expect(mergeEdit({ a1: { message: 'feat: x' } }, [commit], 'a1', { message: '' })).toEqual({});
});

// --- revertable ----------------------------------------------------------------

const other: Commit = { ...commit, sha: 'b2' };

test('bulk revert splits commits by the date or author they changed', () => {
    const edits = {
        a1: { authorDate: '2024-02-01T00:00:00Z' },
        b2: { authorName: 'You', authorEmail: 'you@x.com' },
    };
    const found = revertable([commit, other], edits);
    expect(found.dates.map((c) => c.sha)).toEqual(['a1']);
    expect(found.authors.map((c) => c.sha)).toEqual(['b2']);
});

test('bulk revert skips a commit whose only change is its message', () => {
    const found = revertable([commit], { a1: { message: 'feat: x' } });
    expect(found).toEqual({ dates: [], authors: [] });
});
