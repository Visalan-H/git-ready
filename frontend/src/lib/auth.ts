import axios from 'axios';
import { pageMockMode } from './demo';

const API_URL = import.meta.env.VITE_API_URL;

// Without it every request goes to the page's own origin and fails in confusing ways.
if (import.meta.env.PROD && !API_URL) {
    throw new Error('VITE_API_URL is not set for this build');
}

export interface User {
    id: string;
    githubId: string;
    username: string;
    email: string | null;
    avatarUrl: string | null;
    createdAt: string;
    /** Whether suggestions run on the user's own Groq key rather than the shared trial. */
    hasGroqKey?: boolean;
}

export async function saveGroqKey(key: string): Promise<void> {
    await api.put('/api/auth/groq-key', { key });
}

export async function deleteGroqKey(): Promise<void> {
    await api.delete('/api/auth/groq-key');
}

export const api = axios.create({
    baseURL: API_URL,
    withCredentials: true,
});

// `?demo` (any build) or `?mock` (dev only) serves canned data so the workspace renders
// with no backend. The mock loads on demand, so it stays its own chunk and a plain
// visit never downloads it.
const mockReady = pageMockMode()
    ? import('./mock').then(({ installMock }) => installMock(api))
    : Promise.resolve();

export function startLogin() {
    window.location.href = `${API_URL}/api/auth/github/url`;
}

/** Sign in, then come back to the CLI approval page instead of the dashboard. */
export function startCliLogin() {
    window.location.href = `${API_URL}/api/auth/github/url?next=cli`;
}

export async function fetchUser(): Promise<User | null> {
    // The first request of the app, so every later one also finds the mock in place.
    await mockReady;

    try {
        const { data } = await api.get<User>('/api/auth/me');
        return data;
    } catch (err) {
        // 401 is no session, 403 a session whose account is gone. Anything else is an
        // outage, and the caller shows it as one rather than as a logout.
        const status = axios.isAxiosError(err) ? err.response?.status : undefined;
        if (status === 401 || status === 403) return null;
        throw err;
    }
}

// The API answers 401 when the session ends or GitHub stops accepting the stored token.
// The session check and logout already end in the login screen, so they are skipped.
const SIGNED_OUT_ALREADY = ['/api/auth/me', '/api/auth/logout'];

/** Calls `handler` when a request finds the user signed out. Returns a function that stops it. */
export function onSignedOut(handler: () => void): () => void {
    const id = api.interceptors.response.use(undefined, (err) => {
        if (
            axios.isAxiosError(err) &&
            err.response?.status === 401 &&
            !SIGNED_OUT_ALREADY.includes(err.config?.url ?? '')
        ) {
            handler();
        }
        return Promise.reject(err);
    });
    return () => api.interceptors.response.eject(id);
}

export async function deleteAccount(): Promise<void> {
    await api.post('/api/auth/disconnect');
}

/** Throws when the server could not end the sessions, so the caller can offer a retry. */
export async function logout() {
    try {
        await api.post('/api/auth/logout');
    } catch (err) {
        const status = axios.isAxiosError(err) ? err.response?.status : undefined;
        if (status !== 401 && status !== 403) throw err;
    }
}

export function loginError(): string | null {
    return new URLSearchParams(window.location.search).get('error');
}
