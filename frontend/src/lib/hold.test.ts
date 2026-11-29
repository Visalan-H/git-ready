import { describe, expect, test } from 'bun:test';
import { HOLD_MS, holdProgress, holdShown } from './hold';

describe('holdProgress', () => {
    test('starts at zero', () => {
        expect(holdProgress(0)).toBe(0);
    });

    test('is linear over the hold time', () => {
        expect(holdProgress(HOLD_MS / 2)).toBe(0.5);
    });

    test('clamps at one after the hold time', () => {
        expect(holdProgress(HOLD_MS)).toBe(1);
        expect(holdProgress(HOLD_MS * 3)).toBe(1);
    });

    test('ignores negative elapsed time', () => {
        expect(holdProgress(-50)).toBe(0);
    });

    test('uses a custom duration', () => {
        expect(holdProgress(250, 500)).toBe(0.5);
    });
});

describe('holdShown', () => {
    test('passes progress through when motion is allowed', () => {
        expect(holdShown(0.4, false)).toBe(0.4);
    });

    test('jumps to full only at completion under reduced motion', () => {
        expect(holdShown(0.4, true)).toBe(0);
        expect(holdShown(1, true)).toBe(1);
    });
});
