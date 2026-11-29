// Message splitting and squash folding. A bug here rewrites someone's commit body
// without them noticing, so each edge is pinned.

import { test, expect } from 'bun:test';
import type { Commit, Edits } from './github';
import { body, childrenOf, foldNotes, isVague, isWebEditorDefault, runMembers, squashBlock, subject, survivorMap, withSubject } from './messages';

function commit(sha: string, ...parents: string[]): Commit {
    const who = { name: 'Me', email: 'me@x.com', date: '2024-01-01T00:00:00Z' };
    return {
        sha,
        parents: parents.map((parent) => ({ sha: parent })),
        commit: { tree: { sha: 't' }, message: sha, author: who, committer: who },
    };
}

// --- subject, body, withSubject ---------------------------------------------------

test('the subject is the first line only', () => {
    expect(subject('fix: x\n\nbody')).toBe('fix: x');
    expect(subject('one line')).toBe('one line');
    expect(subject('')).toBe('');
});

test('the body skips the blank separator and trailing whitespace', () => {
    expect(body('subject\n\nline one\nline two\n')).toBe('line one\nline two');
    expect(body('subject\nno blank line')).toBe('no blank line');
});

test('a subject-only message has an empty body, trailing newline or not', () => {
    expect(body('subject')).toBe('');
    expect(body('subject\n')).toBe('');
});

test('swapping the subject keeps the body byte for byte', () => {
    const message = 'old\n\n  indented\n\ttabbed\n\nCo-authored-by: A <a@x.com>\n';
    expect(withSubject(message, 'new')).toBe('new\n\n  indented\n\ttabbed\n\nCo-authored-by: A <a@x.com>\n');
});

test('swapping the subject of a one-line message replaces the whole thing', () => {
    expect(withSubject('wip', 'feat: real')).toBe('feat: real');
});

test('swapping back to the original subject restores the original message exactly', () => {
    const original = 'wip\n\nbody';
    expect(withSubject(withSubject(original, 'temp'), 'wip')).toBe(original);
});

// --- survivorMap ---------------------------------------------------------------------

// Newest first, as the audit returns them: a <- b <- c <- d.
const history = [commit('d', 'c'), commit('c', 'b'), commit('b', 'a'), commit('a')];

test('with no squashes every commit survives as itself', () => {
    const map = survivorMap(history, {});
    expect([...map.entries()]).toEqual([['d', 'd'], ['c', 'c'], ['b', 'b'], ['a', 'a']]);
});

test('a squashed commit folds into the nearest newer commit', () => {
    const map = survivorMap(history, { b: { squash: true } });
    expect(map.get('b')).toBe('c');
});

test('a run of squashes all fold into the first unsquashed commit above them', () => {
    const edits: Edits = { a: { squash: true }, b: { squash: true } };
    const map = survivorMap(history, edits);

    expect(map.get('a')).toBe('c');
    expect(map.get('b')).toBe('c');
    expect(runMembers(history, map, 'c').map((c) => c.sha)).toEqual(['b', 'a']);
});

test('a squashed newest commit has nothing to fold into', () => {
    expect(survivorMap(history, { d: { squash: true } }).has('d')).toBe(false);
});

test('a survivor with nothing folded in has no run members', () => {
    expect(runMembers(history, survivorMap(history, {}), 'c')).toEqual([]);
});

// A side branch merged back, listed the way GitHub lists it, by date:
//
//   root <- kept <- squashed <- merge <- tip
//       \                      /
//        side ----------------
//
// "side" was committed after "squashed", so it sits between "squashed" and "merge".
const merged = [
    commit('tip', 'merge'),
    commit('merge', 'squashed', 'side'),
    commit('side', 'root'),
    commit('squashed', 'kept'),
    commit('kept', 'root'),
    commit('root'),
];

test('a commit squashed under a merge folds into the merge, not the branch listed above it', () => {
    const map = survivorMap(merged, { squashed: { squash: true } });

    expect(map.get('squashed')).toBe('merge');
    expect(runMembers(merged, map, 'side')).toEqual([]);
    expect(runMembers(merged, map, 'merge').map((c) => c.sha)).toEqual(['squashed']);
});

test('a run follows parent links through commits from another branch', () => {
    const edits: Edits = { squashed: { squash: true }, kept: { squash: true } };
    const map = survivorMap(merged, edits);

    expect(map.get('kept')).toBe('merge');
    expect(map.get('squashed')).toBe('merge');
});

// --- squashBlock ---------------------------------------------------------------------

test('only a commit with exactly one child and one parent line can be squashed', () => {
    const children = childrenOf(merged);
    const block = (sha: string) => squashBlock(merged.find((c) => c.sha === sha)!, children);

    expect(block('tip')).toBe('tip');
    expect(block('merge')).toBe('merge');
    expect(block('root')).toBe('fork');
    expect(block('squashed')).toBeNull();
    expect(block('side')).toBeNull();
    expect(block('kept')).toBeNull();
});

// --- foldNotes -----------------------------------------------------------------------

test('the first folded note opens its own paragraph', () => {
    expect(foldNotes('feat: x', ['- fix typo'], [])).toBe('feat: x\n\n- fix typo');
});

test('later notes join the existing list without a gap', () => {
    expect(foldNotes('feat: x\n\n- fix typo', ['- tweak'], [])).toBe('feat: x\n\n- fix typo\n- tweak');
});

test('a note already present is not added twice', () => {
    expect(foldNotes('feat: x\n\n- fix typo', ['- fix typo'], [])).toBe('feat: x\n\n- fix typo');
});

test('removing the last note leaves the message as it started', () => {
    expect(foldNotes('feat: x\n\n- fix typo', [], ['- fix typo'])).toBe('feat: x');
});

test('a note can move out while another moves in', () => {
    expect(foldNotes('feat: x\n\n- one', ['- two'], ['- one'])).toBe('feat: x\n\n- two');
});

// GitHub reads co-authors from the last paragraph only, so a note below the trailers
// would cost the co-author their credit.
const credited = 'feat: x\n\nwhy it changed\n\nCo-authored-by: Jane Dev <jane@example.com>\nSigned-off-by: Me <me@x.com>';

test('notes go above the trailers, which stay the last paragraph', () => {
    expect(foldNotes(credited, ['- fix typo'], [])).toBe(
        'feat: x\n\nwhy it changed\n\n- fix typo\n\nCo-authored-by: Jane Dev <jane@example.com>\nSigned-off-by: Me <me@x.com>',
    );
});

test('a second note joins the list above the trailers', () => {
    const once = foldNotes(credited, ['- fix typo'], []);

    expect(foldNotes(once, ['- tweak'], [])).toBe(
        'feat: x\n\nwhy it changed\n\n- fix typo\n- tweak\n\nCo-authored-by: Jane Dev <jane@example.com>\nSigned-off-by: Me <me@x.com>',
    );
});

test('removing the only note above the trailers lands back on the original', () => {
    expect(foldNotes(foldNotes(credited, ['- fix typo'], []), [], ['- fix typo'])).toBe(credited);
});

test('a subject with only trailers under it gets its note between the two', () => {
    expect(foldNotes('feat: x\n\nCo-authored-by: Jane Dev <jane@example.com>', ['- tweak'], [])).toBe(
        'feat: x\n\n- tweak\n\nCo-authored-by: Jane Dev <jane@example.com>',
    );
});

test('a last paragraph of prose is not mistaken for trailers', () => {
    expect(foldNotes('feat: x\n\nNote: this also\nfixes the build', ['- tweak'], [])).toBe(
        'feat: x\n\nNote: this also\nfixes the build\n\n- tweak',
    );
});

test('isVague matches the audit rule: only filler words, in any case or script', () => {
    expect(isVague('wip')).toBe(true);
    expect(isVague('Fixed bug again')).toBe(true);
    expect(isVague('more stuff!!')).toBe(true);
    expect(isVague('')).toBe(true);
    expect(isVague('fix: handle empty input')).toBe(false);
    expect(isVague('Update README.md')).toBe(false);
    expect(isVague('修复')).toBe(false);
});

test('isWebEditorDefault matches the one-word-and-a-file messages GitHub writes', () => {
    expect(isWebEditorDefault('Update README.md')).toBe(true);
    expect(isWebEditorDefault('Update the readme')).toBe(false);
});
