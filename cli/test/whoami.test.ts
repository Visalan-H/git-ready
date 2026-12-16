import { afterEach, beforeEach, expect, test } from 'bun:test';
import { harness, signIn, startStub, type Harness, type Stub } from './helpers.ts';

let h: Harness;
let stub: Stub;

beforeEach(async () => {
    h = await harness();
    stub = await startStub((req) => {
        if (req.path === '/api/auth/me') {
            return req.headers.authorization === 'Bearer cli-token'
                ? { json: { username: 'octo', id: 'u1' } }
                : { status: 401, json: { error: 'Not signed in' } };
        }
    });
});

afterEach(async () => {
    await stub.close();
    await h.cleanup();
});

test('whoami prints the username and sends the saved token', async () => {
    await signIn(h, stub.url);
    const out = await h.cli(['whoami', '--api', stub.url]);
    expect(out).toEqual({ code: 0, stdout: 'octo\n', stderr: '' });
    expect(stub.requests[0].headers.authorization).toBe('Bearer cli-token');
});

test('whoami --json prints one object on stdout', async () => {
    await signIn(h, stub.url);
    const out = await h.cli(['whoami', '--json', '--api', stub.url]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual({ username: 'octo' });
});

test('whoami without a saved sign-in exits 3 and sends no request', async () => {
    const out = await h.cli(['whoami', '--api', stub.url]);
    expect(out.code).toBe(3);
    expect(out.stdout).toBe('');
    expect(out.stderr).toContain('gitready login');
    expect(stub.requests).toHaveLength(0);
});

test('whoami --json reports not-signed-in as an error object', async () => {
    const out = await h.cli(['whoami', '--json', '--api', stub.url]);
    expect(out.code).toBe(3);
    expect(JSON.parse(out.stdout).error.code).toBe('not-signed-in');
});

test('a 401 from the server maps to not-signed-in', async () => {
    await signIn(h, stub.url, 'stale-token');
    const out = await h.cli(['whoami', '--json', '--api', stub.url]);
    expect(out.code).toBe(3);
    expect(JSON.parse(out.stdout).error.code).toBe('not-signed-in');
});
