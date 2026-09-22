import { api } from './auth';

export interface Repo {
    id: number;
    name: string;
    full_name: string;
    default_branch: string;
    private: boolean;
}

export async function listRepos(): Promise<Repo[]> {
    const { data } = await api.get<Repo[]>('/api/repos');
    return data;
}

/** A point the worker can roll a branch back to, as cut by an earlier rewrite. */
export interface Backup {
    ref: string;
    sha: string;
    branch: string;
    createdAt: number | null;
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
    /** New author name. The worker sets GIT_AUTHOR_NAME; committer name is left alone. */
    authorName?: string;
    /** New author email. This is what decides whether a commit counts as a contribution. */
    authorEmail?: string;
    /**
     * Fold this commit into its immediate child (the next newer commit). A run of
     * consecutive squash commits all fold into the first non-squash commit above the
     * run, the run's survivor, which carries the combined text as an ordinary
     * `message` edit. The newest commit in the window and a merge commit can't be
     * squashed.
     */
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
    body: { branch: string; edits: Edits; output?: 'push' | 'download' },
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

/** A merged pull request that one of the commits in a rewrite belongs to. */
export interface MergedPull {
    number: number;
    title: string;
    url: string;
}

/** Keyed by commit SHA; commits that are in no merged PR are absent. */
export type MergedPulls = Record<string, MergedPull[]>;

export async function fetchMergedPulls(fullName: string, shas: string[]): Promise<MergedPulls> {
    const { data } = await api.post<MergedPulls>(`/api/repos/${fullName}/pulls/merged`, { shas });
    return data;
}

/** The API's own error message when it sent one, and a plain fallback when it did not. */
export function apiError(err: unknown): string {
    const message = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
    return message ?? 'Something went wrong';
}
