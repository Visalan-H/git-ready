// Identity matching for the author picker and bulk author edits.

import { test, expect } from 'bun:test';
import type { Commit, Edits } from './github';
import { EMAIL, changesContributors, effectiveAuthor, knownIdentities, sameIdentity } from './authors';

function commit(sha: string, name: string, email: string): Commit {
    const who = { name, email, date: '2024-01-01T00:00:00Z' };
    return { sha, parents: [], commit: { tree: { sha: 't' }, message: 'm', author: who, committer: who } };
}

test('an email differing only in case is the same identity', () => {
    expect(sameIdentity({ name: 'Me', email: 'Me@X.com' }, { name: 'Me', email: 'me@x.com' })).toBe(true);
});

test('a different name is a different identity, even with the same email', () => {
    expect(sameIdentity({ name: 'Me', email: 'me@x.com' }, { name: 'me', email: 'me@x.com' })).toBe(false);
});

test('the effective author is the staged edit when there is one', () => {
    const c = commit('a', 'Old', 'old@x.com');
    expect(effectiveAuthor(c, {})).toEqual({ name: 'Old', email: 'old@x.com' });
    expect(effectiveAuthor(c, { a: { authorName: 'New', authorEmail: 'new@x.com' } })).toEqual({
        name: 'New',
        email: 'new@x.com',
    });
});

test('a name-only edit keeps the original email', () => {
    const c = commit('a', 'Old', 'old@x.com');
    expect(effectiveAuthor(c, { a: { authorName: 'New' } })).toEqual({ name: 'New', email: 'old@x.com' });
});

test('known identities are counted and sorted most used first', () => {
    const commits = [
        commit('a', 'Me', 'me@x.com'),
        commit('b', 'Me', 'ME@x.com'),
        commit('c', 'Friend', 'f@x.com'),
    ];

    expect(knownIdentities(commits, {})).toEqual([
        { name: 'Me', email: 'me@x.com', count: 2 },
        { name: 'Friend', email: 'f@x.com', count: 1 },
    ]);
});

test('an identity typed in once becomes pickable for every other commit', () => {
    const commits = [commit('a', 'Me', 'me@x.com'), commit('b', 'Me', 'me@x.com')];
    const edits: Edits = { b: { authorName: 'Pair', authorEmail: 'pair@x.com' } };

    expect(knownIdentities(commits, edits)).toContainEqual({ name: 'Pair', email: 'pair@x.com', count: 1 });
});

test('an original identity edited away everywhere stays pickable with a zero count', () => {
    const commits = [commit('a', 'Old', 'old@work.com')];
    const edits: Edits = { a: { authorName: 'Me', authorEmail: 'me@x.com' } };

    expect(knownIdentities(commits, edits)).toEqual([
        { name: 'Me', email: 'me@x.com', count: 1 },
        { name: 'Old', email: 'old@work.com', count: 0 },
    ]);
});

test('the email check accepts ordinary addresses and rejects obvious junk', () => {
    expect(EMAIL.test('me@example.com')).toBe(true);
    expect(EMAIL.test('123+me@users.noreply.github.com')).toBe(true);
    expect(EMAIL.test('me@example')).toBe(false);
    expect(EMAIL.test('me example.com')).toBe(false);
    expect(EMAIL.test('')).toBe(false);
});

test('changing an author changes who GitHub lists as a contributor', () => {
    const a = commit('a', 'Me', 'me@x.com');
    expect(changesContributors([a], { a: { authorName: 'Friend', authorEmail: 'friend@x.com' } })).toBe(true);
    expect(changesContributors([a], { a: { authorEmail: 'other@x.com' } })).toBe(true);
});

test('a squash or an AI trailer removal changes contributors too', () => {
    const a = commit('a', 'Me', 'me@x.com');
    const b = { ...commit('b', 'Me', 'me@x.com'), commit: { ...commit('b', 'Me', 'me@x.com').commit, message: 'x\n\nCo-authored-by: Claude <noreply@anthropic.com>' } };
    expect(changesContributors([a, b], { a: { squash: true } })).toBe(true);
    expect(changesContributors([a, b], { b: { message: 'x' } })).toBe(true);
});

test('a message, a date, or the same author in another case leaves contributors alone', () => {
    const a = commit('a', 'Me', 'me@x.com');
    expect(changesContributors([a], { a: { message: 'feat: clearer' } })).toBe(false);
    expect(changesContributors([a], { a: { authorDate: '2024-02-01T00:00:00Z' } })).toBe(false);
    expect(changesContributors([a], { a: { authorName: 'Me', authorEmail: 'ME@x.com' } })).toBe(false);
    expect(changesContributors([a], {})).toBe(false);
});
