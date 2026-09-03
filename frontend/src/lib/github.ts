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
