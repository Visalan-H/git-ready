import { describe, expect, test } from 'bun:test';
import { apiError, BUSY_MESSAGE } from './github';

const fail = (status: number, data: object = {}) => ({ response: { status, data } });

describe('apiError', () => {
    test('shows the server message on a 429', () => {
        const error = 'You already have a job running. Wait for it to finish.';
        expect(apiError(fail(429, { error }))).toBe(error);
    });
    test('shows the busy notice when the job server is full', () => {
        expect(apiError(fail(503, { error: 'queue full', code: 'BUSY' }))).toBe(BUSY_MESSAGE);
    });
    test('keeps the message of any other 503', () => {
        expect(apiError(fail(503, { error: 'Database unavailable' }))).toBe('Database unavailable');
    });
    test('keeps a coded 503 message', () => {
        expect(apiError(fail(503, { error: 'Fix your key.', code: 'key' }))).toBe('Fix your key.');
    });
    test('falls back when there is no message', () => {
        expect(apiError(new Error('x'))).toBe('That failed. Try again.');
    });
});
