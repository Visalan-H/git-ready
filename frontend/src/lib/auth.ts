import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL;

export interface User {
    id: string;
    githubId: string;
    username: string;
    email: string | null;
    avatarUrl: string | null;
    createdAt: string;
}

export const api = axios.create({
    baseURL: API_URL,
    withCredentials: true,
});

export function startLogin() {
    window.location.href = `${API_URL}/api/auth/github/url`;
}

export async function fetchUser(): Promise<User | null> {
    try {
        const { data } = await api.get<User>('/api/auth/me');
        return data;
    } catch {
        return null;
    }
}

export async function logout() {
    try {
        await api.post('/api/auth/logout');
    } catch {
        // ignored: the UI logs out either way
    }
}

export function loginError(): string | null {
    return new URLSearchParams(window.location.search).get('error');
}
