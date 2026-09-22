// Which commits a rewrite touches decides both the review diff and the merged-PR
// warning, so the range is pinned here. Run with `bun test`.

import { test, expect } from 'bun:test';
import { rewriteScope } from './scope';
import type { Commit } from './github';

function commit(sha: string): Commit {
    const who = { name: 'a', email: 'a@x', date: '2024-01-01T00:00:00Z' };
    return { sha, parents: [], commit: { tree: { sha: 't' }, message: sha, author: who, committer: who } };
}

// Newest first, the order the API returns them in.
const commits = ['tip', 'mid', 'low', 'root'].map(commit);

test('no edits means nothing is rewritten', () => {
    expect(rewriteScope(commits, {})).toEqual([]);
});

test('editing only the tip rewrites only the tip', () => {
    expect(rewriteScope(commits, { tip: { message: 'x' } }).map((c) => c.sha)).toEqual(['tip']);
});

test('an edit deep in history pulls in every commit above it', () => {
    expect(rewriteScope(commits, { low: { message: 'x' } }).map((c) => c.sha)).toEqual([
        'tip',
        'mid',
        'low',
    ]);
});
