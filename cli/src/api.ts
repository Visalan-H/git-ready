import { CliError, type ErrorCode } from './output.ts';

export interface Reply {
    status: number;
    headers: Headers;
    body: any;
}

const TIMEOUT_MS = 30_000;

// The API's answer when GitHub refuses the token it holds. A new CLI login keeps that token.
const GITHUB_TOKEN_DEAD = 'GitHub token is no longer valid';

function codeOf(status: number, body: any): ErrorCode {
    if (body?.code === 'needs-key' || body?.code === 'bad-key') return body.code;
    if (status === 401) return 'not-signed-in';
    if (status === 429) return 'rate-limited';
    if (status === 404) return 'not-found';
    if (status === 403 && body?.code === 'not-owner') return 'not-owner';
    if (status === 409 && body?.code === 'protected-branch') return 'protected-branch';
    return 'server';
}

/** The error a failed reply stands for. Commands with their own rules map first and fall back to this. */
export function httpError(reply: Reply): CliError {
    const code = codeOf(reply.status, reply.body);
    const message =
        reply.body?.error === GITHUB_TOKEN_DEAD
            ? 'GitHub no longer accepts GitReady. Sign in again on the GitReady website, then retry.'
            : code === 'not-signed-in'
            ? 'The sign-in was refused or has expired. Run gitready login.'
            : typeof reply.body?.error === 'string'
              ? reply.body.error
              : `The server answered ${reply.status}.`;
    return new CliError(code, message);
}

export interface Api {
    /** One request, with any status returned as a Reply. Only a lost connection throws. */
    send(method: string, path: string, body?: unknown): Promise<Reply>;
    /** One request that throws the mapped error on any non-2xx answer. */
    call<T>(method: string, path: string, body?: unknown): Promise<T>;
}

/** The bearer token goes to this API URL and nowhere else, and no redirect is followed. */
export function createApi(apiUrl: string, token?: string): Api {
    async function send(method: string, path: string, body?: unknown): Promise<Reply> {
        const headers: Record<string, string> = { accept: 'application/json' };
        if (token) headers.authorization = `Bearer ${token}`;
        if (body !== undefined) headers['content-type'] = 'application/json';
        let res: Response;
        try {
            res = await fetch(`${apiUrl}${path}`, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                redirect: 'error',
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });
        } catch {
            throw new CliError('server', `Could not reach ${apiUrl}.`);
        }
        const text = await res.text();
        let parsed: unknown;
        try {
            parsed = text ? JSON.parse(text) : undefined;
        } catch {
            parsed = undefined;
        }
        return { status: res.status, headers: res.headers, body: parsed };
    }

    async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
        const reply = await send(method, path, body);
        if (reply.status < 200 || reply.status >= 300) throw httpError(reply);
        return reply.body as T;
    }

    return { send, call };
}
