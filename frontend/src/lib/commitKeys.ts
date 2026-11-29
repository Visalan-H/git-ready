export type RowAction = 'next' | 'prev' | 'toggle' | 'squash' | 'select' | 'close';

export function keyAction(e: {
    key: string;
    typing: boolean;
    hasRows: boolean;
    ctrl?: boolean;
    meta?: boolean;
    alt?: boolean;
}): RowAction | null {
    if (e.ctrl || e.meta || e.alt) return null;
    if (e.key === 'Escape') return 'close';
    if (e.typing || !e.hasRows) return null;
    switch (e.key.toLowerCase()) {
        case 'j':
        case 'arrowdown':
            return 'next';
        case 'k':
        case 'arrowup':
            return 'prev';
        case 'enter':
            return 'toggle';
        case 's':
            return 'squash';
        case 'x':
            return 'select';
        default:
            return null;
    }
}

export function moveIndex(current: number, delta: 1 | -1, length: number): number {
    if (length === 0) return -1;
    if (current < 0) return 0;
    return Math.min(length - 1, Math.max(0, current + delta));
}

export type Ghost = { kind: 'rest' | 'replace'; text: string };

const firstLine = (s: string) => s.split('\n')[0];

/**
 * What to draw after the typed subject. `rest` continues the text. `replace` is for a
 * message nobody has touched, where Tab swaps the whole subject. Null hides the ghost.
 */
export function ghostFor(typed: string, offer: string | undefined, original: string): Ghost | null {
    if (!offer) return null;
    const want = firstLine(offer);
    if (want === '' || typed === want) return null;
    if (typed === firstLine(original) && typed !== '') return { kind: 'replace', text: want };
    if (want.toLowerCase().startsWith(typed.toLowerCase())) return { kind: 'rest', text: want.slice(typed.length) };
    return null;
}
