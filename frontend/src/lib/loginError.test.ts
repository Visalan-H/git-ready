import { expect, test } from 'bun:test';
import { loginErrorMessage } from './loginError';

test('no error code shows nothing', () => {
    expect(loginErrorMessage(null)).toBeNull();
});

test('known codes map to fixed text', () => {
    expect(loginErrorMessage('cancelled')).toBe('Sign-in was cancelled.');
    expect(loginErrorMessage('state')).toBe('Sign-in expired. Try again.');
    expect(loginErrorMessage('github')).toBe("GitHub didn't answer. Try again.");
    expect(loginErrorMessage('ended')).toBe('Your sign-in ended. Sign in again.');
});

test('anything else gets the generic text and never echoes the query', () => {
    expect(loginErrorMessage('server')).toBe('Sign-in failed. Try again.');
    expect(loginErrorMessage('<b>Call 555-0100</b>')).toBe('Sign-in failed. Try again.');
    expect(loginErrorMessage('constructor')).toBe('Sign-in failed. Try again.');
    expect(loginErrorMessage('')).toBe('Sign-in failed. Try again.');
});
