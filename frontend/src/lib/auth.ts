import axios from 'axios';
import { installMock, mockEnabled } from './mock';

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

// Dev-only: `vite dev` + `?mock` in the URL serves canned data so the full workspace
// renders with no backend. mock.ts is side-effect-free, so it tree-shakes out of
// production builds where import.meta.env.DEV is false.
if (import.meta.env.DEV && mockEnabled()) {
    installMock(api);
}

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
