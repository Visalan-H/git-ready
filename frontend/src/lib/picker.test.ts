// The picker's pure logic: audit to meter, grouping and sorting, pasted links, relative times.
// Run with `bun test`.

import { test, expect } from 'bun:test';
import type { Audit, Repo } from './github';
import {
    cacheScore,
    cachedScore,
    groupRepos,
    matchRepos,
    meterOf,
    parseRepoInput,
    relativeTime,
    scoreOf,
    type Score,
    type ScoreStore,
} from './picker';

function audit(findings: Array<[string, number]>, aiCommits = 0): Audit {
    const commits = Array.from({ length: aiCommits }, (_, i) => ({
        sha: `s${i}`,
        parents: [],
        commit: {
            tree: { sha: 't' },
            message: 'x\n\nCo-authored-by: Claude <noreply@anthropic.com>',
            author: { name: 'a', email: 'a@b.co', date: '2024-01-01T00:00:00Z' },
            committer: { name: 'a', email: 'a@b.co', date: '2024-01-01T00:00:00Z' },
        },
    }));
    return {
        branch: 'main',
        commits,
        window: 100,
        findings: findings.map(([id, count]) => ({
            id,
            title: id,
            detail: '',
            severity: 1,
            shas: [],
            count,
        })),
    };
}

test('scoreOf sorts findings into messages, authors and AI trailers', () => {
    const score = scoreOf(audit([['vague-message', 7], ['unlinked-email', 1], ['inconsistent-name', 2]], 3));
    expect(score).toEqual({ bad: 7, warn: 3, ai: 3, total: 13 });
});

test('scoreOf of a clean audit is zero', () => {
    expect(scoreOf(audit([]))).toEqual({ bad: 0, warn: 0, ai: 0, total: 0 });
});

test('meterOf is six empty segments for a clean repo', () => {
    expect(meterOf({ bad: 0, warn: 0, ai: 0, total: 0 })).toEqual(Array(6).fill('empty'));
});

test('meterOf splits filled segments by category in bad, warn, ai order', () => {
    expect(meterOf({ bad: 6, warn: 2, ai: 2, total: 10 })).toEqual(['bad', 'bad', 'bad', 'warn', 'ai', 'empty']);
});

test('meterOf caps at six and keeps a lone small category visible', () => {
    const m = meterOf({ bad: 40, warn: 1, ai: 0, total: 41 });
    expect(m).toHaveLength(6);
    expect(m.filter((s) => s === 'warn')).toHaveLength(1);
    expect(m.filter((s) => s === 'empty')).toHaveLength(0);
});

test('meterOf shows one segment for a single issue', () => {
    expect(meterOf({ bad: 0, warn: 1, ai: 0, total: 1 })).toEqual(['warn', 'empty', 'empty', 'empty', 'empty', 'empty']);
});

function repo(name: string, pushed: string | null): Repo {
    return { id: name.length, name, full_name: `me/${name}`, default_branch: 'main', private: false, pushed_at: pushed };
}
const sc = (total: number): Score => ({ bad: total, warn: 0, ai: 0, total });

test('groupRepos sorts Needs work by count then push date, and puts Clean last', () => {
    const repos = [
        repo('clean', '2024-03-01T00:00:00Z'),
        repo('few', '2024-01-01T00:00:00Z'),
        repo('many', '2024-01-01T00:00:00Z'),
        repo('tie', '2024-02-01T00:00:00Z'),
        repo('unscored', '2024-05-01T00:00:00Z'),
    ];
    const scores = { 'me/clean': sc(0), 'me/few': sc(2), 'me/many': sc(9), 'me/tie': sc(2) };
    const g = groupRepos(repos, scores);
    expect(g.needsWork.map((r) => r.name)).toEqual(['many', 'tie', 'few', 'unscored']);
    expect(g.clean.map((r) => r.name)).toEqual(['clean']);
});

test('groupRepos treats a failed audit as unscored', () => {
    const g = groupRepos([repo('a', null)], { 'me/a': null });
    expect(g.needsWork).toHaveLength(1);
    expect(g.clean).toHaveLength(0);
});

test('parseRepoInput reads URLs and owner/name', () => {
    expect(parseRepoInput('https://github.com/octo/cat')).toBe('octo/cat');
    expect(parseRepoInput('github.com/octo/cat.git')).toBe('octo/cat');
    expect(parseRepoInput('https://github.com/octo/cat/tree/main')).toBe('octo/cat');
    expect(parseRepoInput(' octo/cat ')).toBe('octo/cat');
    expect(parseRepoInput('octo')).toBeNull();
    expect(parseRepoInput('hello world/x')).toBeNull();
    expect(parseRepoInput('')).toBeNull();
});

test('relativeTime gives the short form', () => {
    const now = Date.parse('2024-06-30T12:00:00Z');
    expect(relativeTime('2024-06-30T11:59:40Z', now)).toBe('now');
    expect(relativeTime('2024-06-30T11:15:00Z', now)).toBe('45m');
    expect(relativeTime('2024-06-30T09:00:00Z', now)).toBe('3h');
    expect(relativeTime('2024-06-28T12:00:00Z', now)).toBe('2d');
    expect(relativeTime('2024-06-09T12:00:00Z', now)).toBe('3w');
    expect(relativeTime('2024-04-20T12:00:00Z', now)).toBe('2mo');
    expect(relativeTime('2022-06-30T12:00:00Z', now)).toBe('2y');
    expect(relativeTime(null, now)).toBe('');
});

test('matchRepos lets an exact full name win over longer names', () => {
    const repos = [repo('app-old', null), repo('app', null), repo('app2', null)];
    expect(matchRepos(repos, 'me/app').map((r) => r.name)).toEqual(['app']);
    expect(matchRepos(repos, 'https://github.com/ME/App').map((r) => r.name)).toEqual(['app']);
});

test('matchRepos falls back to a substring for typed text', () => {
    const repos = [repo('app-old', null), repo('app', null), repo('zed', null)];
    expect(matchRepos(repos, 'app').map((r) => r.name)).toEqual(['app-old', 'app']);
    expect(matchRepos(repos, '')).toHaveLength(3);
});

test('matchRepos shows nothing for a pasted link to a repo that is not listed', () => {
    const repos = [repo('app-old', null)];
    expect(matchRepos(repos, 'https://github.com/me/app')).toEqual([]);
    expect(matchRepos(repos, 'github.com/me/app/tree/main')).toEqual([]);
});

function memoryStore(): ScoreStore {
    const data = new Map<string, string>();
    return {
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => void data.set(k, v),
    };
}

test('cacheScore overwrites a stale entry so the picker reads the new score', () => {
    const store = memoryStore();
    cacheScore('me/app', sc(5), store);
    expect(cachedScore('me/app', store)).toEqual(sc(5));
    cacheScore('me/app', sc(0), store);
    expect(cachedScore('me/app', store)).toEqual(sc(0));
});

test('the score cache shrugs off a broken store', () => {
    const broken: ScoreStore = {
        getItem: () => {
            throw new Error('blocked');
        },
        setItem: () => {
            throw new Error('full');
        },
    };
    expect(cachedScore('me/app', broken)).toBeUndefined();
    expect(() => cacheScore('me/app', sc(1), broken)).not.toThrow();
});
