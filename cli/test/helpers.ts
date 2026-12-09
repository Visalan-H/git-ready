import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Context } from '../src/context.ts';
import { run } from '../src/main.ts';

export interface StubRequest {
    method: string;
    path: string;
    headers: IncomingMessage['headers'];
    body: unknown;
}

export interface StubReply {
    status?: number;
    json?: unknown;
    headers?: Record<string, string>;
}

export type StubHandler = (req: StubRequest) => StubReply | undefined;

export interface Stub {
    url: string;
    requests: StubRequest[];
    close(): Promise<void>;
}

export async function startStub(handler: StubHandler): Promise<Stub> {
    const requests: StubRequest[] = [];
    const server: Server = createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            const entry: StubRequest = {
                method: req.method ?? 'GET',
                path: req.url ?? '/',
                headers: req.headers,
                body: text ? JSON.parse(text) : undefined,
            };
            requests.push(entry);
            const reply = handler(entry) ?? { status: 404, json: { error: 'no stub' } };
            res.writeHead(reply.status ?? 200, { 'content-type': 'application/json', ...reply.headers });
            res.end(reply.json === undefined ? '' : JSON.stringify(reply.json));
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    return {
        url: `http://127.0.0.1:${port}`,
        requests,
        close: () =>
            new Promise<void>((resolve) => {
                server.closeAllConnections();
                server.close(() => resolve());
            }),
    };
}

export interface Harness {
    configDir: string;
    authFile: string;
    sleeps: number[];
    opened: string[];
    cli(argv: string[], env?: Record<string, string>): Promise<{ code: number; stdout: string; stderr: string }>;
    cleanup(): Promise<void>;
}

export async function harness(): Promise<Harness> {
    const root = await mkdtemp(join(tmpdir(), 'gitready-cli-'));
    const sleeps: number[] = [];
    const opened: string[] = [];
    return {
        configDir: join(root, 'gitready'),
        authFile: join(root, 'gitready', 'auth.json'),
        sleeps,
        opened,
        async cli(argv, env = {}) {
            let stdout = '';
            let stderr = '';
            const ctx: Context = {
                env: { XDG_CONFIG_HOME: root, ...env },
                platform: 'linux',
                homedir: root,
                hostname: 'test-box',
                stdout: (text) => {
                    stdout += text;
                },
                stderr: (text) => {
                    stderr += text;
                },
                sleep: async (ms) => {
                    sleeps.push(ms);
                },
                openBrowser: (url) => {
                    opened.push(url);
                },
            };
            const code = await run(argv, ctx);
            return { code, stdout, stderr };
        },
        cleanup: () => rm(root, { recursive: true, force: true }),
    };
}

export async function signIn(h: Harness, apiUrl: string, token = 'cli-token', username = 'octo'): Promise<void> {
    await mkdir(h.configDir, { recursive: true });
    await writeFile(h.authFile, JSON.stringify({ apiUrl, token, username }));
}

export async function readAuth(h: Harness): Promise<{ apiUrl: string; token: string; username: string }> {
    return JSON.parse(await readFile(h.authFile, 'utf8'));
}
