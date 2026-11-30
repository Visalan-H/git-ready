// Turning a GitHub username into a commit identity.

import { test, expect, describe, beforeEach } from 'bun:test';
import { api } from './auth';
import { cleanLogin, clearLookupCache, identityFromProfile, lookupGithubUser, waitText } from './githubUser';

test('the email is the noreply address GitHub links to the account', () => {
    expect(identityFromProfile({ id: 1024025, login: 'torvalds', name: 'Linus Torvalds' })).toEqual({
        name: 'Linus Torvalds',
        email: '1024025+torvalds@users.noreply.github.com',
    });
});

test('a profile with no display name uses the login as the name', () => {
    expect(identityFromProfile({ id: 7, login: 'ghost', name: null }).name).toBe('ghost');
    expect(identityFromProfile({ id: 7, login: 'ghost', name: '   ' }).name).toBe('ghost');
});

test('a pasted @, profile link or stray space still yields the login', () => {
    expect(cleanLogin('@torvalds')).toBe('torvalds');
    expect(cleanLogin('  torvalds ')).toBe('torvalds');
    expect(cleanLogin('https://github.com/torvalds')).toBe('torvalds');
    expect(cleanLogin('github.com/torvalds/')).toBe('torvalds');
});

test('text that cannot be a GitHub login yields nothing', () => {
    expect(cleanLogin('')).toBeNull();
    expect(cleanLogin('two words')).toBeNull();
    expect(cleanLogin('-leading')).toBeNull();
    expect(cleanLogin('double--dash')).toBeNull();
    expect(cleanLogin('a'.repeat(40))).toBeNull();
    expect(cleanLogin('me@example.com')).toBeNull();
});

describe('lookupGithubUser', () => {
    const calls: string[] = [];
    let reply: { status: number; data: unknown; headers?: Record<string, string> } = { status: 200, data: {} };

    beforeEach(() => {
        calls.length = 0;
        clearLookupCache();
        api.defaults.adapter = (config) => {
            calls.push(config.url ?? '');
            return Promise.resolve({ statusText: '', headers: {}, ...reply, config: config as never });
        };
    });

    test('a found user comes back as an identity and is cached', async () => {
        reply = { status: 200, data: { id: 5, login: 'Octo', name: 'Octo Cat', avatarUrl: 'https://a/u/5?v=4' } };
        const first = await lookupGithubUser('Octo');
        expect(first).toEqual({
            status: 'found',
            user: { name: 'Octo Cat', email: '5+Octo@users.noreply.github.com', login: 'Octo', avatarUrl: 'https://a/u/5?v=4' },
        });
        await lookupGithubUser('octo');
        expect(calls).toEqual(['/api/users/Octo']);
    });

    test('a missing user is cached too', async () => {
        reply = { status: 404, data: { error: 'No such user' } };
        expect(await lookupGithubUser('nobody')).toEqual({ status: 'missing' });
        await lookupGithubUser('nobody');
        expect(calls.length).toBe(1);
    });

    test('our own limiter sends the wait in a header, or nothing at all', async () => {
        reply = { status: 429, data: { error: 'slow down' }, headers: { 'retry-after': '30' } };
        expect(await lookupGithubUser('a')).toEqual({
            status: 'error',
            message: 'GitHub is limiting lookups. Try again in 1 minute.',
        });
        reply = { status: 429, data: { error: 'slow down' } };
        expect(await lookupGithubUser('a')).toEqual({
            status: 'error',
            message: 'GitHub is limiting lookups. Try again later.',
        });
    });

    test('a limit answer says how long to wait and is not cached', async () => {
        reply = { status: 429, data: { error: 'limited', retryAfter: 125 } };
        expect(await lookupGithubUser('slow')).toEqual({
            status: 'error',
            message: 'GitHub is limiting lookups. Try again in 3 minutes.',
        });
        await lookupGithubUser('slow');
        expect(calls.length).toBe(2);
    });
});

test('waitText rounds up and says an hour past 50 minutes', () => {
    expect(waitText(1)).toBe('1 minute');
    expect(waitText(61)).toBe('2 minutes');
    expect(waitText(3000)).toBe('50 minutes');
    expect(waitText(3001)).toBe('about an hour');
    expect(waitText(3600)).toBe('about an hour');
    expect(waitText(undefined)).toBe('1 minute');
});
