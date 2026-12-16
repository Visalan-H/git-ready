// Only the API saying "no session" means logged out. Anything else is an outage, and
// showing the login page for it would tell a signed-in user their session is gone.

import { test, expect } from 'bun:test';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { api, fetchUser, logout, onSignedOut } from './auth';

function answer(status: number) {
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
        const response = { status, data: {}, headers: {}, config, statusText: '' } as AxiosResponse;
        if (status >= 400) throw new AxiosError('failed', undefined, config, null, response);
        return response;
    };
}

test('a 401 means logged out', async () => {
    answer(401);
    expect(await fetchUser()).toBeNull();
});

test('a session whose account was deleted is logged out too', async () => {
    answer(403);
    expect(await fetchUser()).toBeNull();
});

test('a server error is an error, not a logout', async () => {
    answer(503);
    await expect(fetchUser()).rejects.toThrow();
});

// A 401 from any later call means GitHub or the session stopped accepting us mid-visit.

test('a 401 from a later call signs the user out', async () => {
    answer(401);
    let signedOut = 0;
    const stop = onSignedOut(() => signedOut++);
    await api.get('/api/repos').catch(() => {});
    stop();
    expect(signedOut).toBe(1);
});

test('a 401 from the session check or from logging out is not a second sign-out', async () => {
    answer(401);
    let signedOut = 0;
    const stop = onSignedOut(() => signedOut++);
    await fetchUser();
    await api.post('/api/auth/logout').catch(() => {});
    stop();
    expect(signedOut).toBe(0);
});

// Logout ends CLI sign-ins on the server, so a failed call must not look like a logout.

test('logout reports a server failure so the user can retry', async () => {
    answer(500);
    await expect(logout()).rejects.toThrow();
});

test('logout of a session that already ended is a success', async () => {
    answer(401);
    await logout();
});

test('other failures leave the user signed in', async () => {
    answer(502);
    let signedOut = 0;
    const stop = onSignedOut(() => signedOut++);
    await api.get('/api/repos').catch(() => {});
    stop();
    expect(signedOut).toBe(0);
});
