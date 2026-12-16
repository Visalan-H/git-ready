import { afterEach, beforeEach, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { harness, signIn, startStub, type Harness, type Stub, type StubReply } from './helpers.ts';

let h: Harness;
let stub: Stub;
let reply: (path: string) => StubReply | undefined;

beforeEach(async () => {
    h = await harness();
    reply = () => undefined;
    stub = await startStub((req) => reply(req.path));
    await signIn(h, stub.url);
});

afterEach(async () => {
    await stub.close();
    await h.cleanup();
});

const sha = (c: string) => c.repeat(40);

function commit(c: string, message: string) {
    return {
        sha: sha(c),
        parents: [],
        commit: {
            tree: { sha: sha('0') },
            message,
            author: { name: 'A', email: 'a@x.dev', date: '2026-01-01T00:00:00Z' },
            committer: { name: 'A', email: 'a@x.dev', date: '2026-01-01T00:00:00Z' },
        },
    };
}

const audit = {
    branch: 'main',
    head: sha('a'),
    window: 3,
    commits: [
        commit('a', 'fix'),
        commit('b', 'Add parser\n\nCo-authored-by: Claude <noreply@anthropic.com>'),
        commit('c', 'Add tests'),
    ],
    findings: [{ id: 'vague-message', title: 'Vague commit messages', detail: 'x', severity: 1, shas: [sha('a')], count: 1 }],
};

test('logout deletes the saved sign-in and says the server sign-in stays', async () => {
    const out = await h.cli(['logout', '--api', stub.url]);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('website');
    expect(await readFile(h.authFile, 'utf8').catch(() => null)).toBeNull();
    expect(stub.requests).toHaveLength(0);
});

test('logout with no sign-in saved still exits 0', async () => {
    await h.cli(['logout', '--api', stub.url]);
    const out = await h.cli(['logout', '--json', '--api', stub.url]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual({ loggedOut: false });
});

test('repos lists owned repos in the --json shape', async () => {
    reply = (path) =>
        path === '/api/repos'
            ? { json: [{ id: 1, name: 'r', full_name: 'octo/r', private: true, default_branch: 'main', pushed_at: null }] }
            : undefined;
    const out = await h.cli(['repos', '--json', '--api', stub.url]);
    expect(JSON.parse(out.stdout)).toEqual({ repos: [{ fullName: 'octo/r', private: true, defaultBranch: 'main' }] });

    const text = await h.cli(['repos', '--api', stub.url]);
    expect(text.stdout).toBe('octo/r  private  main\n');
});

test('check lists problems with counts and commit ids, as the website does', async () => {
    reply = (path) => (path.startsWith('/api/repos/octo/r/audit') ? { json: audit } : undefined);
    const out = await h.cli(['check', 'octo/r', '--json', '--api', stub.url]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual({
        branch: 'main',
        head: sha('a'),
        problems: [
            { id: 'vague-message', title: 'Vague messages', count: 1, shas: [sha('a')] },
            { id: 'ai-coauthors', title: 'AI co-authors', count: 1, shas: [sha('b')] },
        ],
    });
});

test('check prints a readable list and sends --branch', async () => {
    reply = (path) => (path.startsWith('/api/repos/octo/r/audit') ? { json: audit } : undefined);
    const out = await h.cli(['check', 'octo/r', '--branch', 'feat/x', '--api', stub.url]);
    expect(stub.requests[0].path).toBe('/api/repos/octo/r/audit?branch=feat%2Fx');
    expect(out.stdout).toContain('main');
    expect(out.stdout).toContain('Vague messages');
    expect(out.stdout).toContain('aaaaaaa');
});

test('check on a clean repo exits 0', async () => {
    reply = () => ({ json: { ...audit, findings: [], commits: [commit('c', 'Add tests')] } });
    const out = await h.cli(['check', 'octo/r', '--api', stub.url]);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('No problems');
});

test('check on an empty repo reports a null head', async () => {
    reply = () => ({ json: { branch: null, commits: [], window: 0, findings: [] } });
    const out = await h.cli(['check', 'octo/r', '--json', '--api', stub.url]);
    expect(JSON.parse(out.stdout)).toEqual({ branch: null, head: null, problems: [] });
});

test('check maps refusals to their codes', async () => {
    const cases: [StubReply, string, number][] = [
        [{ status: 403, json: { error: 'No', code: 'not-owner' } }, 'not-owner', 1],
        [{ status: 404, json: { error: 'Repository or branch not found' } }, 'not-found', 1],
        [{ status: 429, json: { error: 'Slow' } }, 'rate-limited', 1],
        [{ status: 401, json: { error: 'Nope' } }, 'not-signed-in', 3],
        [{ status: 502, json: { error: 'Failed to reach GitHub' } }, 'server', 1],
    ];
    for (const [r, code, exit] of cases) {
        reply = () => r;
        const out = await h.cli(['check', 'octo/r', '--json', '--api', stub.url]);
        expect(JSON.parse(out.stdout).error.code).toBe(code);
        expect(out.code).toBe(exit);
    }
});

test('check rejects a missing or malformed repo with exit 2', async () => {
    for (const argv of [['check'], ['check', 'octo'], ['check', 'a/b/c'], ['check', 'a/b', 'c/d']]) {
        const out = await h.cli([...argv, '--json', '--api', stub.url]);
        expect(out.code).toBe(2);
        expect(JSON.parse(out.stdout).error.code).toBe('usage');
    }
    expect(stub.requests).toHaveLength(0);
});
