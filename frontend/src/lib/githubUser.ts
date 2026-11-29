import type { Identity } from './authors';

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

export async function lookupGithubUser(login: string, signal?: AbortSignal): Promise<LookupResult> {
    const res = await fetch(`https://api.github.com/users/${encodeURIComponent(login)}`, {
        signal,
        headers: { Accept: 'application/vnd.github+json' },
    });
    if (res.status === 404) return { status: 'missing' };
    if (res.status === 403 || res.status === 429) {
        return { status: 'error', message: 'GitHub is limiting lookups. Try again in a minute.' };
    }
    if (!res.ok) return { status: 'error', message: 'GitHub did not answer. Try again.' };

    const data = (await res.json()) as Profile & { avatar_url: string };
    return {
        status: 'found',
        user: { ...identityFromProfile(data), login: data.login, avatarUrl: data.avatar_url },
    };
}
