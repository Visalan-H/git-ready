import { afterEach, beforeEach, expect, test } from 'bun:test';
import { readdir, stat } from 'node:fs/promises';
import { harness, readAuth, startStub, type Harness, type Stub, type StubReply } from './helpers.ts';

let h: Harness;
let stub: Stub;
let polls: StubReply[];

beforeEach(async () => {
    h = await harness();
    polls = [];
    stub = await startStub((req) => {
        if (req.path === '/api/cli/login') {
            return {
                json: { deviceCode: 'dc-1', userCode: 'ABCD-EFGH', verifyUrl: `${stub.url}/cli`, interval: 5, expiresIn: 600 },
            };
        }
        if (req.path === '/api/cli/login/token') return polls.shift() ?? { json: { status: 'pending' } };
    });
});

afterEach(async () => {
    await stub.close();
    await h.cleanup();
});

const approved: StubReply = { json: { status: 'approved', token: 'jwt-1', username: 'octo' } };

test('login prints the code, opens the browser, polls to approval and saves the sign-in', async () => {
    polls = [{ json: { status: 'pending' } }, approved];
    const out = await h.cli(['login', '--api', stub.url]);

    expect(out.code).toBe(0);
    expect(out.stdout).toContain('ABCD-EFGH');
    expect(out.stdout).toContain(`${stub.url}/cli`);
    expect(out.stdout).toContain('octo');
    expect(h.opened).toEqual([`${stub.url}/cli`]);
    expect(h.sleeps).toEqual([5000, 5000]);
    expect(await readAuth(h)).toEqual({ apiUrl: stub.url, token: 'jwt-1', username: 'octo' });

    const [create, ...tokens] = stub.requests;
    expect(create.body).toEqual({ device: 'test-box' });
    expect(tokens.map((t) => t.body)).toEqual([{ deviceCode: 'dc-1' }, { deviceCode: 'dc-1' }]);
    expect(tokens[0].headers.authorization).toBeUndefined();
});

test('login --no-browser does not open the browser', async () => {
    polls = [approved];
    const out = await h.cli(['login', '--no-browser', '--api', stub.url]);
    expect(out.code).toBe(0);
    expect(h.opened).toEqual([]);
});

test('login saves auth.json readable by its owner only, with no temp file left', async () => {
    polls = [approved];
    await h.cli(['login', '--api', stub.url]);
    expect(await readdir(h.configDir)).toEqual(['auth.json']);
    if (process.platform !== 'win32') expect((await stat(h.authFile)).mode & 0o777).toBe(0o600);
});

test('login waits out a 429 for as long as Retry-After says', async () => {
    polls = [{ status: 429, headers: { 'retry-after': '12' }, json: { error: 'Slow down' } }, approved];
    const out = await h.cli(['login', '--api', stub.url]);
    expect(out.code).toBe(0);
    expect(h.sleeps).toEqual([5000, 12000]);
});

test('login --json prints one object on stdout and the code on stderr', async () => {
    polls = [approved];
    const out = await h.cli(['login', '--json', '--api', stub.url]);
    expect(JSON.parse(out.stdout)).toEqual({ username: 'octo' });
    expect(out.stderr).toContain('ABCD-EFGH');
});

test('a denied login exits 3 and saves nothing', async () => {
    polls = [{ json: { status: 'denied' } }];
    const out = await h.cli(['login', '--json', '--api', stub.url]);
    expect(out.code).toBe(3);
    expect(JSON.parse(out.stdout).error.code).toBe('not-signed-in');
    expect(await readdir(h.configDir).catch(() => [])).toEqual([]);
});

test('an expired login exits 3', async () => {
    polls = [{ json: { status: 'expired' } }];
    const out = await h.cli(['login', '--api', stub.url]);
    expect(out.code).toBe(3);
    expect(out.stderr).toContain('expired');
});

test('login gives up once the code lifetime has passed with no answer', async () => {
    const out = await h.cli(['login', '--json', '--api', stub.url]);
    expect(out.code).toBe(3);
    expect(h.sleeps.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(610_000);
});

test('login refuses to open a verify URL that is not http or https', async () => {
    const odd = await startStub((req) =>
        req.path === '/api/cli/login'
            ? { json: { deviceCode: 'd', userCode: 'ABCD-EFGH', verifyUrl: 'file:///etc/passwd', interval: 5, expiresIn: 600 } }
            : { json: { status: 'approved', token: 't', username: 'octo' } },
    );
    const out = await h.cli(['login', '--api', odd.url]);
    await odd.close();
    expect(out.code).toBe(1);
    expect(h.opened).toEqual([]);
});

test('login keeps polling through a 5xx', async () => {
    polls = [{ status: 503, json: { error: 'Database unavailable' } }, approved];
    const out = await h.cli(['login', '--api', stub.url]);
    expect(out.code).toBe(0);
    expect(await readAuth(h)).toMatchObject({ token: 'jwt-1' });
});
