import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Context } from './context.ts';
import { CliError } from './output.ts';

export const DEFAULT_API_URL = 'https://api.gitready.visalan.me';

export interface Auth {
    apiUrl: string;
    token: string;
    username: string;
}

export function configDir(ctx: Context): string {
    const base =
        ctx.platform === 'win32'
            ? ctx.env.APPDATA || join(ctx.homedir, 'AppData', 'Roaming')
            : ctx.env.XDG_CONFIG_HOME || join(ctx.homedir, '.config');
    return join(base, 'gitready');
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The API URL from --api, then GITREADY_API_URL, then production, as origin plus path with no trailing slash. */
export function resolveApiUrl(ctx: Context, flag?: string): string {
    const raw = flag || ctx.env.GITREADY_API_URL || DEFAULT_API_URL;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new CliError('usage', `Not a valid API URL: ${raw}`);
    }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) {
        throw new CliError('usage', `The API URL must use HTTPS, except for localhost: ${raw}`);
    }
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

export async function readAuth(ctx: Context): Promise<Auth | null> {
    try {
        const data = JSON.parse(await readFile(join(configDir(ctx), 'auth.json'), 'utf8'));
        const { apiUrl, token, username } = data;
        return [apiUrl, token, username].every((v) => typeof v === 'string' && v) ? { apiUrl, token, username } : null;
    } catch {
        return null;
    }
}

export async function writeAuth(ctx: Context, auth: Auth): Promise<void> {
    const dir = configDir(ctx);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const temp = join(dir, `auth.json.${process.pid}.tmp`);
    try {
        await writeFile(temp, JSON.stringify(auth), { mode: 0o600 });
        await rename(temp, join(dir, 'auth.json'));
    } catch (err) {
        await rm(temp, { force: true });
        throw new CliError('server', `Could not save the sign-in: ${(err as Error).message}`);
    }
}

export interface Plan {
    apiUrl: string;
    username: string;
    owner: string;
    repo: string;
    branch: string;
    head: string;
    createdAt: string;
    edits: Record<string, { message: string }>;
}

type PlanKey = Pick<Plan, 'apiUrl' | 'username' | 'owner' | 'repo' | 'branch'>;

function planPath(ctx: Context, key: PlanKey): string {
    const hash = createHash('sha256')
        .update(JSON.stringify([key.apiUrl, key.username, `${key.owner}/${key.repo}`, key.branch]))
        .digest('hex');
    return join(configDir(ctx), 'plans', `${hash}.json`);
}

export async function writePlan(ctx: Context, plan: Plan): Promise<void> {
    const path = planPath(ctx, plan);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const temp = `${path}.${process.pid}.tmp`;
    try {
        await writeFile(temp, JSON.stringify(plan), { mode: 0o600 });
        await rename(temp, path);
    } catch (err) {
        await rm(temp, { force: true });
        throw new CliError('server', `Could not save the plan: ${(err as Error).message}`);
    }
}

/** The saved plan for this key, or null when there is none or it lacks the fields a push needs. */
export async function readPlan(ctx: Context, key: PlanKey): Promise<Plan | null> {
    try {
        const plan = JSON.parse(await readFile(planPath(ctx, key), 'utf8')) as Plan;
        const same = (['apiUrl', 'username', 'owner', 'repo', 'branch'] as const).every((f) => plan[f] === key[f]);
        const edits = Object.entries(plan.edits ?? {});
        const sound =
            /^[0-9a-f]{40}$/.test(plan.head) &&
            edits.length > 0 &&
            edits.every(
                ([sha, e]) => /^[0-9a-f]{40}$/.test(sha) && typeof e?.message === 'string' && e.message.split('\n')[0].trim() !== '',
            );
        return same && sound ? plan : null;
    } catch {
        return null;
    }
}

export async function removePlan(ctx: Context, key: PlanKey): Promise<void> {
    await rm(planPath(ctx, key), { force: true });
}

export async function removeAuth(ctx: Context): Promise<boolean> {
    try {
        await readFile(join(configDir(ctx), 'auth.json'));
    } catch {
        return false;
    }
    await rm(join(configDir(ctx), 'auth.json'), { force: true });
    return true;
}
