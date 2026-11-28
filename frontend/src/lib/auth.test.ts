// Only the API saying "no session" means logged out. Anything else is an outage, and
// showing the login page for it would tell a signed-in user their session is gone.

import { test, expect } from 'bun:test';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { api, fetchUser } from './auth';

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
