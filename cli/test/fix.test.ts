import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createServer, type Server } from 'node:http';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { harness, signIn, startStub, type Harness, type Stub, type StubReply, type StubRequest } from './helpers.ts';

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

const AI = 'Co-authored-by: Claude <noreply@anthropic.com>';

const audit = {
    branch: 'main',
    head: sha('a'),
    window: 3,
    commits: [commit('a', 'fix'), commit('b', `Add parser\n\n${AI}`), commit('c', 'Add tests')],
    findings: [{ id: 'vague-message', title: 'Vague commit messages', detail: 'x', severity: 1, shas: [sha('a')], count: 1 }],
};

const clean = { ...audit, findings: [], commits: [commit('c', 'Add tests')] };

interface Streams {
    url: string;
    connections: { authorization?: string; url: string }[];
    close(): Promise<void>;
}

/** An event-stream server. Connection n gets script n, or the last script when it runs out. */
async function startStream(scripts: string[]): Promise<Streams> {
    const connections: Streams['connections'] = [];
    const server: Server = createServer((req, res) => {
        connections.push({ authorization: req.headers.authorization, url: req.url ?? '' });
        const script = scripts[Math.min(connections.length - 1, scripts.length - 1)];
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(script);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    return {
        url: `http://127.0.0.1:${port}/jobs/j1/events?token=t`,
        connections,
        close: () =>
            new Promise<void>((resolve) => {
                server.closeAllConnections();
                server.close(() => resolve());
            }),
    };
}

const ev = (type: string, data: object = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const progress = (phase: string) => ev('progress', { phase });

let h: Harness;
let stub: Stub;
let streams: Streams;
let handler: (req: StubRequest) => StubReply | undefined;

beforeEach(async () => {
    h = await harness();
    handler = () => undefined;
    stub = await startStub((req) => handler(req));
    streams = await startStream([ev('done', { output: 'push', backupRef: 'refs/backup/x', newHead: sha('9') })]);
    await signIn(h, stub.url);
});

afterEach(async () => {
    await stub.close();
    await streams.close();
    await h.cleanup();
});

function api(options: { audit?: object; suggest?: (sha: string) => StubReply; rewrite?: StubReply } = {}) {
    handler = (req) => {
        if (req.path.startsWith('/api/repos/octo/r/audit')) return { json: options.audit ?? audit };
        if (req.path === '/api/repos/octo/r/suggest') {
            return options.suggest?.((req.body as { sha: string }).sha) ?? { json: { message: 'Fix the parser crash', source: 'diff' } };
        }
        if (req.path === '/api/repos/octo/r/rewrite') {
            return options.rewrite ?? { status: 202, json: { jobId: 'j1', streamUrl: streams.url } };
        }
        if (req.path === '/api/repos') return { json: [{ full_name: 'octo/r', default_branch: 'main' }] };
        return undefined;
    };
}

const plans = async () => readdir(join(h.configDir, 'plans')).catch(() => [] as string[]);
const rewrites = () => stub.requests.filter((r) => r.path.endsWith('/rewrite'));
const fix = (...extra: string[]) => h.cli(['fix', 'octo/r', '--json', '--api', stub.url, ...extra]);
const apply = (...extra: string[]) => h.cli(['apply', 'octo/r', '--json', '--api', stub.url, ...extra]);

test('fix previews each change, saves a plan and pushes nothing', async () => {
    api();
    const out = await fix();
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual({
        branch: 'main',
        head: sha('a'),
        changes: [
            { sha: sha('a'), before: 'fix', after: 'Fix the parser crash' },
            { sha: sha('b'), before: `Add parser\n\n${AI}`, after: 'Add parser' },
        ],
        planSaved: true,
        pushed: false,
    });
    expect(rewrites()).toHaveLength(0);
    const files = await plans();
    expect(files).toHaveLength(1);
    const plan = JSON.parse(await readFile(join(h.configDir, 'plans', files[0]), 'utf8'));
    expect(plan).toMatchObject({
        apiUrl: stub.url,
        username: 'octo',
        owner: 'octo',
        repo: 'r',
        branch: 'main',
        head: sha('a'),
        edits: { [sha('a')]: { message: 'Fix the parser crash' }, [sha('b')]: { message: 'Add parser' } },
    });
});

test('fix prints old and new messages as text', async () => {
    api();
    const out = await h.cli(['fix', 'octo/r', '--api', stub.url]);
    expect(out.stdout).toContain('aaaaaaa');
    expect(out.stdout).toContain('Fix the parser crash');
    expect(out.stdout).toContain('gitready apply octo/r');
});

test('fix on a clean repo exits 0 and saves no plan', async () => {
    api({ audit: clean });
    const out = await fix();
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual({ branch: 'main', head: sha('a'), changes: [], planSaved: false, pushed: false });
    expect(await plans()).toHaveLength(0);
    expect(stub.requests.some((r) => r.path.endsWith('/suggest'))).toBe(false);
});

test('fix deletes an earlier plan before it starts, even when nothing is left to fix', async () => {
    api();
    await fix();
    expect(await plans()).toHaveLength(1);
    api({ audit: clean });
    await fix();
    expect(await plans()).toHaveLength(0);
});

test('fix stops at the first failed suggestion and saves no plan', async () => {
    api({ suggest: () => ({ status: 402, json: { error: 'Add your key', code: 'needs-key' } }) });
    const out = await fix();
    expect(out.code).toBe(1);
    expect(JSON.parse(out.stdout).error.code).toBe('needs-key');
    expect(await plans()).toHaveLength(0);
    expect(stub.requests.filter((r) => r.path.endsWith('/suggest'))).toHaveLength(1);
});

test('fix aborts with server when a suggestion has a blank first line', async () => {
    api({ suggest: () => ({ json: { message: '  \nbody', source: 'diff' } }) });
    const out = await fix();
    expect(JSON.parse(out.stdout).error.code).toBe('server');
    expect(await plans()).toHaveLength(0);
});

test('fix makes a trailer-only commit a message target', async () => {
    api({ audit: { ...clean, commits: [commit('d', AI)] } });
    const out = await fix();
    expect(JSON.parse(out.stdout).changes).toEqual([{ sha: sha('d'), before: AI, after: 'Fix the parser crash' }]);
});

test('fix --yes pushes in memory, saves no plan and follows the stream', async () => {
    api();
    const out = await fix('--yes');
    expect(out.code).toBe(0);
    const result = JSON.parse(out.stdout);
    expect(result).toMatchObject({ planSaved: false, pushed: true, jobId: 'j1', outcome: 'pushed' });
    expect(await plans()).toHaveLength(0);
    expect(rewrites()[0].body).toEqual({
        branch: 'main',
        edits: { [sha('a')]: { message: 'Fix the parser crash' }, [sha('b')]: { message: 'Add parser' } },
        expectedHead: sha('a'),
    });
});

test('apply sends the saved plan with expectedHead, deletes it first and sends no bearer token to the stream', async () => {
    api();
    await fix();
    const out = await apply();
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual({ jobId: 'j1', outcome: 'pushed' });
    expect(rewrites()[0].body).toMatchObject({ branch: 'main', expectedHead: sha('a') });
    expect(rewrites()[0].headers.authorization).toBe('Bearer cli-token');
    expect(streams.connections[0].authorization).toBeUndefined();
    expect(await plans()).toHaveLength(0);
});

test('apply prints progress to stderr under --json', async () => {
    streams = await startStream([progress('cloning') + progress('pushing') + ev('done', { output: 'push' })]);
    api();
    await fix();
    const out = await apply();
    expect(out.stderr).toContain('Cloning');
    expect(out.stderr).toContain('Pushing');
    expect(JSON.parse(out.stdout).outcome).toBe('pushed');
});

test('apply with no plan fails with no-plan', async () => {
    api();
    const out = await apply();
    expect(JSON.parse(out.stdout).error.code).toBe('no-plan');
    expect(out.code).toBe(1);
    expect(rewrites()).toHaveLength(0);
});

test('apply refuses a plan made for another branch', async () => {
    api();
    await fix();
    const out = await apply('--branch', 'other');
    expect(JSON.parse(out.stdout).error.code).toBe('no-plan');
    expect(rewrites()).toHaveLength(0);
    expect(await plans()).toHaveLength(1);
});

test('apply refuses a plan whose fields do not match', async () => {
    api();
    await fix();
    const file = join(h.configDir, 'plans', (await plans())[0]);
    const plan = JSON.parse(await readFile(file, 'utf8'));
    const { writeFile } = await import('node:fs/promises');
    await writeFile(file, JSON.stringify({ ...plan, username: 'someone-else' }));
    const out = await apply();
    expect(JSON.parse(out.stdout).error.code).toBe('no-plan');
    expect(rewrites()).toHaveLength(0);
});

test('a plan is used once', async () => {
    api();
    await fix();
    await apply();
    const again = await apply();
    expect(JSON.parse(again.stdout).error.code).toBe('no-plan');
    expect(rewrites()).toHaveLength(1);
});

test('apply maps 4xx refusals to their codes', async () => {
    const cases: [StubReply, string][] = [
        [{ status: 403, json: { error: 'No', code: 'not-owner' } }, 'not-owner'],
        [{ status: 409, json: { error: 'Protected', code: 'protected-branch' } }, 'protected-branch'],
        [{ status: 429, json: { error: 'Slow' } }, 'rate-limited'],
        [{ status: 401, json: { error: 'Out' } }, 'not-signed-in'],
        [{ status: 400, json: { error: 'Invalid job' } }, 'server'],
    ];
    for (const [rewrite, code] of cases) {
        api({ rewrite });
        await fix();
        const out = await apply();
        expect(JSON.parse(out.stdout).error.code).toBe(code);
    }
});

test('a 5xx on the rewrite is outcome-unknown and does not retry', async () => {
    api({ rewrite: { status: 502, json: { error: 'Bad gateway' } } });
    await fix();
    const out = await apply();
    const error = JSON.parse(out.stdout).error;
    expect(error.code).toBe('outcome-unknown');
    expect(error.message).toContain('gitready check');
    expect(rewrites()).toHaveLength(1);
});

test('no answer to the rewrite is outcome-unknown', async () => {
    api();
    await fix();
    await stub.close();
    const out = await apply('--branch', 'main');
    expect(JSON.parse(out.stdout).error.code).toBe('outcome-unknown');
    stub = await startStub(() => undefined);
});

test('SSE heartbeats and comments are skipped and chunks split mid-event parse', async () => {
    await streams.close();
    streams = await startStream([`: ping\n\n${progress('cloning')}: ping\n\nevent: noop\ndata: {"type":"noop"}\n\n`]);
    api();
    await fix();
    const out = await apply();
    expect(JSON.parse(out.stdout)).toEqual({ jobId: 'j1', outcome: 'noop' });
});

test('lease-rejected and a branch-moved failure both map to branch-moved', async () => {
    for (const script of [ev('lease-rejected'), ev('failed', { message: 'moved', code: 'branch-moved' })]) {
        await streams.close();
        streams = await startStream([script]);
        api();
        await fix();
        const out = await apply();
        expect(JSON.parse(out.stdout).error.code).toBe('branch-moved');
    }
});

test('a failure before pushing is job-failed with the worker message', async () => {
    await streams.close();
    streams = await startStream([progress('cloning') + ev('failed', { message: 'Could not copy the repository' })]);
    api();
    await fix();
    const out = await apply();
    const error = JSON.parse(out.stdout).error;
    expect(error.code).toBe('job-failed');
    expect(error.message).toContain('Could not copy');
});

test('a failure while pushing is outcome-unknown with the job id', async () => {
    await streams.close();
    streams = await startStream([progress('pushing') + ev('failed', { message: 'Something went wrong while pushing.' })]);
    api();
    await fix();
    const out = await apply();
    expect(JSON.parse(out.stdout).error).toMatchObject({ code: 'outcome-unknown', jobId: 'j1' });
});

test('a dropped stream reconnects to the same URL and does not repeat progress', async () => {
    await streams.close();
    streams = await startStream([progress('cloning'), progress('cloning') + progress('pushing') + ev('done', { output: 'push' })]);
    api();
    await fix();
    const out = await apply();
    expect(streams.connections).toHaveLength(2);
    expect(streams.connections[1].url).toBe(streams.connections[0].url);
    expect(JSON.parse(out.stdout).outcome).toBe('pushed');
    expect(out.stderr.match(/Cloning/g)).toHaveLength(1);
    expect(rewrites()).toHaveLength(1);
});

test('a stream that drops twice is outcome-unknown with the job id and is never resubmitted', async () => {
    await streams.close();
    streams = await startStream([progress('cloning')]);
    api();
    await fix();
    const out = await apply();
    expect(JSON.parse(out.stdout).error).toMatchObject({ code: 'outcome-unknown', jobId: 'j1' });
    expect(streams.connections).toHaveLength(2);
    expect(rewrites()).toHaveLength(1);
});

test('apply without --branch finds the default branch', async () => {
    api();
    await fix();
    await apply();
    expect(stub.requests.some((r) => r.path === '/api/repos')).toBe(true);
});

test('backups lists them and prints the website restore link', async () => {
    const backups = [{ ref: 'refs/backup/main-1', sha: sha('a'), branch: 'main', kind: 'push', createdAt: 1767225600000 }];
    handler = (req) => (req.path === '/api/repos/octo/r/backups' ? { json: backups } : undefined);
    const out = await h.cli(['backups', 'octo/r', '--json', '--api', stub.url]);
    expect(JSON.parse(out.stdout)).toEqual({ backups, restoreUrl: 'https://gitready.visalan.me/r/octo/r' });
    const text = await h.cli(['backups', 'octo/r', '--api', stub.url, '--json'], { GITREADY_WEB_URL: 'http://localhost:5173/' });
    expect(JSON.parse(text.stdout).restoreUrl).toBe('http://localhost:5173/r/octo/r');
    const plain = await h.cli(['backups', 'octo/r', '--api', stub.url]);
    expect(plain.stdout).toContain('refs/backup/main-1');
    expect(plain.stdout).toContain('https://gitready.visalan.me/r/octo/r');
});

test('backups with none says so and maps not-owner', async () => {
    handler = () => ({ json: [] });
    expect((await h.cli(['backups', 'octo/r', '--api', stub.url])).stdout).toContain('No backups');
    handler = () => ({ status: 403, json: { error: 'No', code: 'not-owner' } });
    const out = await h.cli(['backups', 'octo/r', '--json', '--api', stub.url]);
    expect(JSON.parse(out.stdout).error.code).toBe('not-owner');
});

test('a clean refusal keeps the plan for another try, and a 5xx does not', async () => {
    api({ rewrite: { status: 429, json: { error: 'Slow' } } });
    await fix();
    await apply();
    expect(await plans()).toHaveLength(1);

    api({ rewrite: { status: 502, json: { error: 'Bad gateway' } } });
    await apply();
    expect(await plans()).toHaveLength(0);
});

test('an empty trial is needs-key even when the server answers 429', async () => {
    api({ suggest: () => ({ status: 429, json: { error: 'Free suggestions are used up', code: 'needs-key' } }) });
    const out = await fix();
    expect(JSON.parse(out.stdout).error.code).toBe('needs-key');
});

test('a dead GitHub token sends the user to the website, not to gitready login', async () => {
    handler = () => ({ status: 401, json: { error: 'GitHub token is no longer valid' } });
    const out = await fix();
    const error = JSON.parse(out.stdout).error;
    expect(error.code).toBe('not-signed-in');
    expect(error.message).toContain('website');
});
