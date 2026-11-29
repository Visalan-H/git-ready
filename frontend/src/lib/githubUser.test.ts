// Turning a GitHub username into a commit identity.

import { test, expect } from 'bun:test';
import { cleanLogin, identityFromProfile } from './githubUser';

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
