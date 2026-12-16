import { describe, expect, test } from 'bun:test';
import { cliFailureMessage, formatUserCode, isCliPath, isCompleteCode } from './cliLogin';

describe('formatUserCode', () => {
    test('uppercases and puts the dash after four characters', () => {
        expect(formatUserCode('abcdefgh')).toBe('ABCD-EFGH');
        expect(formatUserCode('abc')).toBe('ABC');
        expect(formatUserCode('abcde')).toBe('ABCD-E');
    });
    test('accepts a pasted code with its dash, spaces or stray characters', () => {
        expect(formatUserCode(' abcd-efgh ')).toBe('ABCD-EFGH');
        expect(formatUserCode('ab cd.ef_gh')).toBe('ABCD-EFGH');
    });
    test('stops at eight characters', () => {
        expect(formatUserCode('abcdefghjk')).toBe('ABCD-EFGH');
    });
    test('an empty entry stays empty', () => {
        expect(formatUserCode('')).toBe('');
        expect(formatUserCode('--')).toBe('');
    });
});

describe('isCompleteCode', () => {
    test('needs all eight characters', () => {
        expect(isCompleteCode('ABCD-EFGH')).toBe(true);
        expect(isCompleteCode('ABCD-EFG')).toBe(false);
        expect(isCompleteCode('')).toBe(false);
    });
});

describe('cliFailureMessage', () => {
    test('a 404 covers an unknown, expired or used code', () => {
        expect(cliFailureMessage(404)).toContain('not valid');
        expect(cliFailureMessage(404)).toContain('gitready login');
    });
    test('a 429 asks the user to wait', () => {
        expect(cliFailureMessage(429)).toContain('Too many');
    });
    test('a missing Origin or a stale session gets the generic text', () => {
        expect(cliFailureMessage(403)).toBe('That failed. Try again.');
        expect(cliFailureMessage(undefined)).toBe('That failed. Try again.');
    });
});

describe('isCliPath', () => {
    test('matches /cli with or without a trailing slash', () => {
        expect(isCliPath('/cli')).toBe(true);
        expect(isCliPath('/cli/')).toBe(true);
    });
    test('matches nothing else', () => {
        expect(isCliPath('/')).toBe(false);
        expect(isCliPath('/client')).toBe(false);
        expect(isCliPath('/cli/x')).toBe(false);
        expect(isCliPath('/r/cli/cli')).toBe(false);
    });
});
