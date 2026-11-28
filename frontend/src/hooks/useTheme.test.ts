// Safari with storage blocked throws on any localStorage access. The theme has to
// survive that, or the app never renders.

import { test, expect, afterEach } from 'bun:test';
import { readTheme, saveTheme } from './useTheme';

const blocked = {
    getItem() {
        throw new Error('SecurityError');
    },
    setItem() {
        throw new Error('SecurityError');
    },
};

afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
});

test('blocked storage falls back to the default theme', () => {
    (globalThis as { localStorage?: unknown }).localStorage = blocked;
    expect(readTheme()).toBe('dark');
    expect(() => saveTheme('light')).not.toThrow();
});

test('a saved theme is read back', () => {
    const store = new Map<string, string>([['gitready-theme', 'light']]);
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
    };
    expect(readTheme()).toBe('light');
});
