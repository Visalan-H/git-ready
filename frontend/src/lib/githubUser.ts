import type { Identity } from './authors';
import { fetchGithubUser } from './github';

const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

export function cleanLogin(raw: string): string | null {
    const login = raw
        .trim()
        .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
        .replace(/^@/, '')
        .replace(/\/+$/, '');
    return LOGIN.test(login) ? login : null;
}

interface Profile {
    id: number;
    login: string;
    name: string | null;
}

/**
 * GitHub credits a commit to an account when the author email is that account's
 * noreply address, so the commit counts on their profile without exposing a real email.
 */
export function identityFromProfile({ id, login, name }: Profile): Identity {
    return {
        name: name?.trim() || login,
        email: `${id}+${login}@users.noreply.github.com`,
    };
}

export interface GithubUser extends Identity {
    login: string;
    avatarUrl: string;
}

export type LookupResult =
    | { status: 'found'; user: GithubUser }
    | { status: 'missing' }
    | { status: 'error'; message: string };

// Found and missing answers last for the session. Errors are not kept, so a retry asks again.
const cache = new Map<string, LookupResult>();

export function clearLookupCache() {
    cache.clear();
}

/** "N minutes" rounded up, or "about an hour" past 50 minutes. */
export function waitText(retryAfterSeconds: number | undefined): string {
    const minutes = Math.max(1, Math.ceil((retryAfterSeconds ?? 60) / 60));
    if (minutes > 50) return 'about an hour';
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

export async function lookupGithubUser(login: string, signal?: AbortSignal): Promise<LookupResult> {
    const key = login.toLowerCase();
    const cached = cache.get(key);
    if (cached) return cached;

    const { status, data } = await fetchGithubUser(login, signal);
    if (status === 404) {
        const result: LookupResult = { status: 'missing' };
        cache.set(key, result);
        return result;
    }
    if (status === 429) {
        if (!(data.retryAfter && data.retryAfter > 0)) {
            return { status: 'error', message: 'GitHub is limiting lookups. Try again later.' };
        }
        return { status: 'error', message: `GitHub is limiting lookups. Try again in ${waitText(data.retryAfter)}.` };
    }

    const profile = { id: data.id ?? 0, login: data.login ?? login, name: data.name ?? null };
    const result: LookupResult = {
        status: 'found',
        user: { ...identityFromProfile(profile), login: profile.login, avatarUrl: data.avatarUrl ?? '' },
    };
    cache.set(key, result);
    return result;
}
