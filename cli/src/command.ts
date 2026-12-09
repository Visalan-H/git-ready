import { createApi, type Api } from './api.ts';
import { readAuth, type Auth } from './config.ts';
import type { Context } from './context.ts';
import { CliError, type Output } from './output.ts';

export interface Call {
    ctx: Context;
    out: Output;
    apiUrl: string;
    positionals: string[];
    values: Record<string, string | boolean | undefined>;
}

export interface Command {
    name: string;
    summary: string;
    usage: string;
    /** Options beyond the global --api, --json and --help. */
    options: Record<string, { type: 'string' | 'boolean'; description: string }>;
    run(call: Call): Promise<void>;
}

/** An API client carrying the saved token, or not-signed-in when none was saved for this API URL. */
export async function signedIn(call: Call): Promise<{ api: Api; auth: Auth }> {
    const auth = await readAuth(call.ctx);
    if (!auth || auth.apiUrl !== call.apiUrl) {
        throw new CliError('not-signed-in', `Not signed in to ${call.apiUrl}. Run gitready login.`);
    }
    return { api: createApi(call.apiUrl, auth.token), auth };
}

export function repoArg(call: Call): { owner: string; repo: string; fullName: string } {
    const [name, ...rest] = call.positionals;
    const match = /^([A-Za-z0-9-_.]+)\/([A-Za-z0-9-_.]+)$/.exec(name ?? '');
    if (!match || rest.length) throw new CliError('usage', 'Give the repo as owner/name.');
    return { owner: match[1], repo: match[2], fullName: name };
}

export function noArgs(call: Call): void {
    if (call.positionals.length) throw new CliError('usage', 'This command takes no arguments.');
}
