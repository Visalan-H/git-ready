// What is left to fix, what is fixed, and which commits each filter shows.

import { test, expect } from 'bun:test';
import { problemsOf, progressOf, filterCommits, doneShas, AI_PROBLEM } from './queue';
import type { Audit, Commit } from './github';

function commit(sha: string, message: string): Commit {
    return {
        sha,
        parents: [],
        commit: {
            tree: { sha: 't' },
            message,
            author: { name: 'Me', email: 'me@x.com', date: '2024-01-01T00:00:00Z' },
            committer: { name: 'Me', email: 'me@x.com', date: '2024-01-01T00:00:00Z' },
        },
    };
}

const commits = [
    commit('c', 'wip'),
    commit('b', 'feat: ok\n\nCo-authored-by: Claude <noreply@anthropic.com>'),
    commit('a', 'wrong email'),
    commit('z', 'clean'),
];
const audit: Pick<Audit, 'commits' | 'findings'> = {
    commits,
    findings: [
        { id: 'vague-message', title: 'Vague messages', detail: '', severity: 2, shas: ['c'], count: 1 },
        { id: 'unlinked-email', title: 'Wrong email', detail: '', severity: 1, shas: ['a'], count: 1 },
    ],
};

test('problems sort by severity and add AI co-authors from the messages', () => {
    const list = problemsOf(audit, {});
    expect(list.map((p) => p.id)).toEqual(['unlinked-email', 'vague-message', AI_PROBLEM]);
    expect(list[2].shas).toEqual(['b']);
    expect(list[2].detail).toContain('Claude 1');
    expect(list.every((p) => p.fixed === 0)).toBe(true);
});

test('a message edit fixes a message problem, an author edit fixes an email problem', () => {
    const list = problemsOf(audit, {
        c: { message: 'feat: x' },
        a: { authorEmail: 'me@y.com' },
    });
    expect(list.find((p) => p.id === 'vague-message')?.fixed).toBe(1);
    expect(list.find((p) => p.id === 'unlinked-email')?.fixed).toBe(1);
});

test('a name-only edit leaves a wrong email open', () => {
    const list = problemsOf(audit, { a: { authorName: 'Me Again' } });
    expect(list.find((p) => p.id === 'unlinked-email')?.fixed).toBe(0);
});

test('an edit that keeps the AI trailer does not fix it', () => {
    const kept = { b: { message: 'feat: renamed\n\nCo-authored-by: Claude <noreply@anthropic.com>' } };
    expect(problemsOf(audit, kept).find((p) => p.id === AI_PROBLEM)?.fixed).toBe(0);
    const stripped = { b: { message: 'feat: ok' } };
    expect(problemsOf(audit, stripped).find((p) => p.id === AI_PROBLEM)?.fixed).toBe(1);
});

test('progress counts commits with a problem', () => {
    expect(progressOf(problemsOf(audit, {}))).toEqual({ total: 3, left: 3 });
    expect(progressOf(problemsOf(audit, { c: { message: 'feat: x' } }))).toEqual({ total: 3, left: 2 });
});

test('filters pick commits with problems, edited ones, fixed, all, or one problem', () => {
    const edits = { c: { message: 'feat: x' } };
    const list = problemsOf(audit, edits);
    const shas = (f: Parameters<typeof filterCommits>[1]) =>
        filterCommits(commits, f, list, edits).map((c) => c.sha);
    expect(shas('to-fix')).toEqual(['c', 'b', 'a']);
    expect(shas('fixed')).toEqual(['c']);
    expect(shas('all')).toEqual(['c', 'b', 'a', 'z']);
    expect(shas({ problem: 'vague-message' })).toEqual(['c']);
});

test('Fixed holds fixed commits and edited clean ones, never one with a problem left', () => {
    const date = '2024-02-01T00:00:00Z';
    const edits = {
        c: { message: 'feat: x' },
        z: { authorDate: date },
        b: { authorDate: date },
    };
    const list = problemsOf(audit, edits);
    expect(filterCommits(commits, 'fixed', list, edits).map((c) => c.sha)).toEqual(['c', 'z']);
    expect(doneShas(list, edits).size).toBe(2);
});

test('Fixed is empty with no edits', () => {
    expect(doneShas(problemsOf(audit, {}), {}).size).toBe(0);
});

test('a vague commit is fixed only when its new subject is not vague too', () => {
    const fixedWith = (message: string) => problemsOf(audit, { c: { message } }).find((p) => p.id === 'vague-message')!.fixed;

    expect(fixedWith('feat: x')).toBe(1);
    expect(fixedWith('wip')).toBe(0);
    expect(fixedWith('fix stuff\n\nlong body')).toBe(0);
    expect(fixedWith('')).toBe(0);
    expect(fixedWith('   ')).toBe(0);
});

test('a web editor commit is fixed by a real message, not by another default', () => {
    const web = [commit('w', 'Update README.md')];
    const webAudit: Pick<Audit, 'commits' | 'findings'> = {
        commits: web,
        findings: [{ id: 'web-editor-default', title: 'Web editor', detail: '', severity: 2, shas: ['w'], count: 1 }],
    };
    const fixed = (message: string) => problemsOf(webAudit, { w: { message } })[0].fixed;

    expect(fixed('Update docs.md')).toBe(0);
    expect(fixed('docs: explain setup')).toBe(1);
});
