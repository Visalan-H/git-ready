// The small contribution grid in the sidebar.

import { test, expect } from 'bun:test';
import { miniGrid, summarize } from './graph';
import type { Commit } from './github';

function at(sha: string, date: string): Commit {
    return {
        sha,
        parents: [],
        commit: {
            tree: { sha: 't' },
            message: 'm',
            author: { name: 'Me', email: 'me@x.com', date },
            committer: { name: 'Me', email: 'me@x.com', date },
        },
    };
}

const commits = [at('b', '2024-03-13T10:00:00Z'), at('a', '2024-03-12T10:00:00Z')];

test('the grid is weeks of seven days ending at the newest commit', () => {
    const grid = miniGrid(commits, {}, 4);
    expect(grid).toHaveLength(4);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(grid.flat().filter((level) => level > 0)).toHaveLength(2);
});

test('staged date edits move a commit in the After grid', () => {
    const before = miniGrid(commits, {}, 4).flat();
    const after = miniGrid(commits, { b: { authorDate: '2024-03-01T10:00:00Z' } }, 4).flat();
    expect(after).not.toEqual(before);
});

test('no commits gives an empty grid', () => {
    expect(miniGrid([], {}, 4).flat().every((level) => level === 0)).toBe(true);
});

test('summarize totals commits, finds the busiest day and counts per month', () => {
    const counts = new Map([
        ['2026-10-30', 2],
        ['2026-11-02', 5],
        ['2026-11-03', 1],
    ]);
    expect(summarize(counts)).toEqual({
        total: 8,
        busiest: { day: '2026-11-02', count: 5 },
        months: [
            { month: '2026-10', count: 2 },
            { month: '2026-11', count: 6 },
        ],
    });
});

test('summarize handles no commits', () => {
    expect(summarize(new Map())).toEqual({ total: 0, busiest: null, months: [] });
});
