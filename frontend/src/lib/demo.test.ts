import { describe, expect, test } from 'bun:test';
import { mockMode } from './demo';

describe('mockMode', () => {
    test('a plain visit installs nothing', () => {
        expect(mockMode(true, '')).toBeNull();
        expect(mockMode(false, '')).toBeNull();
    });

    test('?demo installs the mock in production builds too', () => {
        expect(mockMode(false, '?demo')).toBe('demo');
        expect(mockMode(true, '?demo')).toBe('demo');
    });

    test('?mock works in dev only', () => {
        expect(mockMode(true, '?mock')).toBe('mock');
        expect(mockMode(true, '?mock=stuck')).toBe('mock');
        expect(mockMode(false, '?mock')).toBeNull();
    });

    test('demo wins when both are present', () => {
        expect(mockMode(true, '?mock&demo')).toBe('demo');
    });

    test('a param that only starts with demo is not demo', () => {
        expect(mockMode(false, '?demos')).toBeNull();
    });
});
