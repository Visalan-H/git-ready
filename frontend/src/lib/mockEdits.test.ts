import { expect, test } from 'bun:test';
import type { Audit, Commit } from './github';
import { applyEdits } from './mockEdits';

function commit(sha: string, message: string, parent?: string): Commit {
    const who = { name: 'octo', email: 'o@x.dev', date: '2024-01-01T00:00:00Z' };
    return { sha, parents: parent ? [{ sha: parent }] : [], commit: { tree: { sha: `t${sha}` }, message, author: who, committer: who } };
}

const audit: Audit = {
    branch: 'main',
    window: 3,
    commits: [commit('c', 'tweak', 'b'), commit('b', 'wip', 'a'), commit('a', 'init')],
    findings: [
        { id: 'vague-message', title: '2 commits say "wip"', detail: '', severity: 2, shas: ['c', 'b'], count: 2 },
        { id: 'unlinked-email', title: '1 commit is not counting', detail: '', severity: 1, shas: ['a'], count: 1 },
    ],
};

test('a message edit rewrites the message and clears it from the vague finding', () => {
    const next = applyEdits(audit, { b: { message: 'feat: add login' } });
    expect(next.commits[1].commit.message).toBe('feat: add login');
    const vague = next.findings.find((f) => f.id === 'vague-message');
    expect(vague?.shas).toEqual(['c']);
    expect(vague?.title).toStartWith('1 commit say');
});

test('an author edit changes the author and the committer that matched it', () => {
    const next = applyEdits(audit, { a: { authorName: 'Octo Cat', authorEmail: 'octo@github.com' } });
    expect(next.commits[2].commit.author.email).toBe('octo@github.com');
    expect(next.commits[2].commit.committer.name).toBe('Octo Cat');
    expect(next.findings.some((f) => f.id === 'unlinked-email')).toBe(false);
});

test('a date edit moves the author and committer date', () => {
    const next = applyEdits(audit, { c: { authorDate: '2024-02-02T10:00:00+05:30' } });
    expect(next.commits[0].commit.author.date).toBe('2024-02-02T10:00:00+05:30');
    expect(next.commits[0].commit.committer.date).toBe('2024-02-02T10:00:00+05:30');
});

test('a squashed commit drops out and the parents are relinked', () => {
    const next = applyEdits(audit, { b: { squash: true } });
    expect(next.commits.map((c) => c.sha)).toEqual(['c', 'a']);
    expect(next.commits[0].parents).toEqual([{ sha: 'a' }]);
});

test('no edits leaves the history alone', () => {
    expect(applyEdits(audit, {}).commits.map((c) => c.commit.message)).toEqual(['tweak', 'wip', 'init']);
});
