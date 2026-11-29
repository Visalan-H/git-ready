import { describe, expect, test } from 'bun:test';
import { ghostFor, keyAction, moveIndex } from './commitKeys';

const base = { typing: false, hasRows: true };

describe('keyAction', () => {
    test('j, k and arrows move focus', () => {
        expect(keyAction({ ...base, key: 'j' })).toBe('next');
        expect(keyAction({ ...base, key: 'ArrowDown' })).toBe('next');
        expect(keyAction({ ...base, key: 'k' })).toBe('prev');
        expect(keyAction({ ...base, key: 'ArrowUp' })).toBe('prev');
    });

    test('s, x and enter map to their actions, upper case too', () => {
        expect(keyAction({ ...base, key: 's' })).toBe('squash');
        expect(keyAction({ ...base, key: 'X' })).toBe('select');
        expect(keyAction({ ...base, key: 'Enter' })).toBe('toggle');
    });

    test('escape closes even while typing', () => {
        expect(keyAction({ key: 'Escape', typing: true, hasRows: true })).toBe('close');
    });

    test('letters do nothing while typing', () => {
        expect(keyAction({ key: 'j', typing: true, hasRows: true })).toBeNull();
        expect(keyAction({ key: 's', typing: true, hasRows: true })).toBeNull();
    });

    test('modifier chords are ignored', () => {
        expect(keyAction({ ...base, key: 'x', ctrl: true })).toBeNull();
        expect(keyAction({ ...base, key: 's', meta: true })).toBeNull();
        expect(keyAction({ ...base, key: 'j', alt: true })).toBeNull();
    });

    test('nothing happens without rows', () => {
        expect(keyAction({ key: 'j', typing: false, hasRows: false })).toBeNull();
    });
});

describe('moveIndex', () => {
    test('clamps at both ends', () => {
        expect(moveIndex(0, -1, 5)).toBe(0);
        expect(moveIndex(4, 1, 5)).toBe(4);
        expect(moveIndex(2, 1, 5)).toBe(3);
    });

    test('starts at the first row when nothing is focused', () => {
        expect(moveIndex(-1, 1, 5)).toBe(0);
        expect(moveIndex(-1, -1, 5)).toBe(0);
    });

    test('empty list gives -1', () => {
        expect(moveIndex(-1, 1, 0)).toBe(-1);
    });
});

describe('ghostFor', () => {
    const offer = 'fix(api): redact tokens';

    test('shows the rest after a matching prefix', () => {
        expect(ghostFor('fix(api): ', offer, 'more stuff')).toEqual({ kind: 'rest', text: 'redact tokens' });
    });

    test('matches the prefix without caring about case', () => {
        expect(ghostFor('FIX(', offer, 'x')).toEqual({ kind: 'rest', text: 'api): redact tokens' });
    });

    test('an untouched message gets a replace ghost', () => {
        expect(ghostFor('more stuff', offer, 'more stuff')).toEqual({ kind: 'replace', text: offer });
    });

    test('an empty field gets the whole suggestion as a rest', () => {
        expect(ghostFor('', offer, 'more stuff')).toEqual({ kind: 'rest', text: offer });
    });

    test('hides once the text no longer matches', () => {
        expect(ghostFor('fix(ui)', offer, 'more stuff')).toBeNull();
    });

    test('hides when the text already equals the suggestion', () => {
        expect(ghostFor(offer, offer, 'more stuff')).toBeNull();
    });

    test('hides without a suggestion', () => {
        expect(ghostFor('a', undefined, 'b')).toBeNull();
    });

    test('compares the subject line only', () => {
        expect(ghostFor('fix(api): ', `${offer}\n\nbody`, 'x')).toEqual({ kind: 'rest', text: 'redact tokens' });
    });
});
