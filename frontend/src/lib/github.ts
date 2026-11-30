import { api } from './auth';

export interface Repo {
    id: number;
    name: string;
    full_name: string;
    default_branch: string;
    private: boolean;
    pushed_at: string | null;
}

export async function listRepos(): Promise<Repo[]> {
    const { data } = await api.get<Repo[]>('/api/repos');
    return data;
}

/** The repo the signed-in user can open under this name, or null when there is none or the list will not load. */
export async function findRepo(fullName: string): Promise<Repo | null> {
    try {
        const repos = await listRepos();
        return repos.find((repo) => repo.full_name.toLowerCase() === fullName.toLowerCase()) ?? null;
    } catch {
        return null;
    }
}

/** A point the worker can roll a branch back to, as cut by an earlier rewrite. */
export interface Backup {
    ref: string;
    sha: string;
    branch: string;
    /** Whether a push or a restore cut it. */
    kind: 'push' | 'restore';
    createdAt: number | null;
}

export async function deleteBackup(fullName: string, backupRef: string): Promise<void> {
    await api.post(`/api/repos/${fullName}/backups/delete`, { backupRef });
}

export async function listBackups(fullName: string): Promise<Backup[]> {
    const { data } = await api.get<Backup[]>(`/api/repos/${fullName}/backups`);
    return data;
}

export interface JobHandle {
    jobId: string;
    streamUrl: string;
}

/**
 * Start a rollback. Resolves as soon as the worker has accepted the job; the branch
 * has not moved yet at that point, so the caller has to follow streamUrl to find out
 * whether it did.
 */
export async function startRestore(
    fullName: string,
    body: { branch: string; backupRef: string },
): Promise<JobHandle> {
    const { data } = await api.post<JobHandle>(`/api/repos/${fullName}/restore`, body);
    return data;
}

export interface Commit {
    sha: string;
    parents: { sha: string }[];
    /** Whether GitHub shows the commit as Verified. A rewrite drops the signature. */
    verified?: boolean;
    commit: {
        tree: { sha: string };
        message: string;
        author: { name: string; email: string; date: string };
        committer: { name: string; email: string; date: string };
    };
}

/** One problem the audit found, with the commits it applies to. */
export interface Finding {
    id: string;
    title: string;
    detail: string;
    /** Rank by impact: 1 is the worst. Matches backend/services/audit.js. */
    severity: number;
    shas: string[];
    count: number;
}

export interface Audit {
    branch: string | null;
    commits: Commit[];
    window: number;
    findings: Finding[];
}

export async function fetchAudit(fullName: string): Promise<Audit> {
    const { data } = await api.get<Audit>(`/api/repos/${fullName}/audit`);
    return data;
}

/** One commit's pending changes. Any field may be omitted; an absent field is unchanged. */
export interface Edit {
    message?: string;
    /** ISO 8601 with an explicit offset. The committer date follows it on the worker. */
    authorDate?: string;
    /**
     * New author name. The worker sets GIT_AUTHOR_NAME, and the committer follows the
     * author edit when the original commit had the same author and committer.
     */
    authorName?: string;
    /** New author email. This is what decides whether a commit counts as a contribution. */
    authorEmail?: string;
    /** Fold into the child. The survivor carries the combined text as a `message` edit. */
    squash?: boolean;
}

/** Keyed by the SHA each edit applies to. */
export type Edits = Record<string, Edit>;

/** Worker-hosted links to a download job's files, present only when output is download. */
export interface Downloads {
    zip: string;
    bundle: string;
}

export async function startRewrite(
    fullName: string,
    body: { branch: string; edits: Edits; output?: 'push' | 'download'; refreshContributors?: boolean },
): Promise<JobHandle & { downloads?: Downloads }> {
    const { data } = await api.post<JobHandle & { downloads?: Downloads }>(
        `/api/repos/${fullName}/rewrite`,
        body,
    );
    return data;
}

/** A suggested message for one commit, drawn from its diff or, past a size limit, its filenames. */
export interface Suggestion {
    message: string;
    source: 'diff' | 'filenames';
}

export async function suggestMessage(fullName: string, sha: string): Promise<Suggestion> {
    const { data } = await api.post<Suggestion>(`/api/repos/${fullName}/suggest`, { sha });
    return data;
}

/** Make the repo private or public on GitHub. Resolves to what GitHub now reports. */
export async function setRepoPrivate(fullName: string, isPrivate: boolean): Promise<boolean> {
    const { data } = await api.post<{ private: boolean }>(`/api/repos/${fullName}/visibility`, { private: isPrivate });
    return data.private;
}

/** A commit's patch for the diff pane. */
export interface Patch {
    patch: string;
    filenames: string[];
}

// The diff shown beside a suggestion. Fetched lazily and treated as non-fatal by the caller,
// so a suggestion still renders if this read fails.
export async function fetchCommitPatch(fullName: string, sha: string): Promise<Patch> {
    const { data } = await api.get<Patch>(`/api/repos/${fullName}/commits/${sha}/patch`);
    return data;
}

/** A GitHub account as the API's lookup route reports it. A 404 or 429 answers with `error` instead. */
export interface UserLookup {
    status: number;
    data: { id?: number; login?: string; name?: string | null; avatarUrl?: string; error?: string; retryAfter?: number };
}

/** Looks a username up through the API, which holds the token. Only 200, 404 and 429 are answers. */
export async function fetchGithubUser(login: string, signal?: AbortSignal): Promise<UserLookup> {
    const { status, data, headers } = await api.get<UserLookup['data']>(`/api/users/${encodeURIComponent(login)}`, {
        signal,
        validateStatus: (code) => code === 200 || code === 404 || code === 429,
    });
    // Our own limiter sends the wait in the Retry-After header only.
    const header = Number(headers?.['retry-after']);
    if (status === 429 && data.retryAfter === undefined && header > 0) return { status, data: { ...data, retryAfter: header } };
    return { status, data };
}

export const BUSY_MESSAGE = 'GitReady is busy right now. Try again in a minute.';

/** The API's own error message when it sent one, a busy notice for an uncoded 503, and a plain fallback otherwise. */
export function apiError(err: unknown): string {
    const response = (err as { response?: { status?: number; data?: { error?: string; code?: string } } }).response;
    if (response?.status === 503 && !response.data?.code) return BUSY_MESSAGE;
    return response?.data?.error ?? 'That failed. Try again.';
}
