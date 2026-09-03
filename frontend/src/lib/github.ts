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
