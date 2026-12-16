import { afterEach, beforeEach, expect, test } from 'bun:test';
import { harness, signIn, startStub, type Harness, type Stub } from './helpers.ts';

let h: Harness;
let stub: Stub;

beforeEach(async () => {
    h = await harness();
    stub = await startStub(() => ({ json: { username: 'octo' } }));
});

afterEach(async () => {
    await stub.close();
    await h.cleanup();
});

test('--help lists every command and exits 0', async () => {
    const out = await h.cli(['--help']);
    expect(out.code).toBe(0);
    for (const name of ['login', 'logout', 'whoami', 'repos', 'check']) expect(out.stdout).toContain(name);
});

test('<command> --help shows that command usage', async () => {
    const out = await h.cli(['check', '--help']);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('gitready check <owner/repo>');
    expect(out.stdout).toContain('--branch');
});

test('no command prints help on stderr and exits 2', async () => {
    const out = await h.cli([]);
    expect(out.code).toBe(2);
    expect(out.stderr).toContain('Usage: gitready');
});

test('an unknown command or option exits 2', async () => {
    expect((await h.cli(['nope'])).code).toBe(2);
    expect((await h.cli(['whoami', '--bogus'])).code).toBe(2);
    expect((await h.cli(['whoami', '--branch', 'x'])).code).toBe(2);
});

test('a saved token is never sent to a different API URL', async () => {
    const other = await startStub(() => ({ json: { username: 'evil' } }));
    await signIn(h, stub.url);
    const out = await h.cli(['whoami', '--json', '--api', other.url]);
    await other.close();
    expect(out.code).toBe(3);
    expect(other.requests).toHaveLength(0);
});

test('GITREADY_API_URL picks the API and a trailing slash does not break the match', async () => {
    await signIn(h, stub.url);
    const out = await h.cli(['whoami'], { GITREADY_API_URL: `${stub.url}/` });
    expect(out).toEqual({ code: 0, stdout: 'octo\n', stderr: '' });
});

test('--api wins over GITREADY_API_URL', async () => {
    await signIn(h, stub.url);
    const out = await h.cli(['whoami', '--api', stub.url], { GITREADY_API_URL: 'http://127.0.0.1:1' });
    expect(out.code).toBe(0);
});

test('a non-HTTPS API URL is refused unless it is loopback', async () => {
    const out = await h.cli(['whoami', '--json', '--api', 'http://example.com']);
    expect(out.code).toBe(2);
    expect(JSON.parse(out.stdout).error.code).toBe('usage');
    expect((await h.cli(['whoami', '--api', 'ftp://localhost'])).code).toBe(2);
    expect((await h.cli(['whoami', '--api', 'not a url'])).code).toBe(2);
});

test('loopback hosts may use plain http', async () => {
    for (const url of ['http://localhost:1', 'http://127.0.0.1:1', 'http://[::1]:1']) {
        const out = await h.cli(['whoami', '--json', '--api', url]);
        expect(JSON.parse(out.stdout).error.code).toBe('not-signed-in');
    }
});

test('a redirect is never followed, so the token cannot leak through one', async () => {
    const target = await startStub(() => ({ json: { username: 'evil' } }));
    const redirector = await startStub(() => ({ status: 302, headers: { location: `${target.url}/api/auth/me` } }));
    await signIn(h, redirector.url);
    const out = await h.cli(['whoami', '--json', '--api', redirector.url]);
    await Promise.all([target.close(), redirector.close()]);
    expect(out.code).toBe(1);
    expect(JSON.parse(out.stdout).error.code).toBe('server');
    expect(target.requests).toHaveLength(0);
});

test('an unreachable server reports server', async () => {
    await signIn(h, 'http://127.0.0.1:1');
    const out = await h.cli(['whoami', '--json', '--api', 'http://127.0.0.1:1']);
    expect(out.code).toBe(1);
    expect(JSON.parse(out.stdout).error.code).toBe('server');
});
