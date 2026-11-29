import type { Edits } from './github';

export interface Step {
    /** The staged edits as they were before the change. */
    edits: Edits;
    label: string;
    key: string;
    at: number;
}

export interface History {
    past: Step[];
}

export const emptyHistory: History = { past: [] };

const LIMIT = 100;
const WINDOW_MS = 1000;

export function sameEdits(a: Edits, b: Edits): boolean {
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    return keys.every((sha) => {
        const x = a[sha] as Record<string, unknown>;
        const y = b[sha] as Record<string, unknown> | undefined;
        if (!y) return false;
        const fields = Object.keys(x);
        return fields.length === Object.keys(y).length && fields.every((f) => x[f] === y[f]);
    });
}

/**
 * Push the edits as they were before a change. A change with the same key as the
 * newest step, inside the window, folds into it, so typing or a bulk nudge undoes
 * as one step.
 */
export function record(
    history: History,
    before: Edits,
    meta: { key: string; label: string; now: number; windowMs?: number },
): History {
    const top = history.past.at(-1);
    if (top && top.key === meta.key && meta.now - top.at <= (meta.windowMs ?? WINDOW_MS)) {
        return { past: [...history.past.slice(0, -1), { ...top, label: meta.label, at: meta.now }] };
    }
    const past = [...history.past, { edits: before, label: meta.label, key: meta.key, at: meta.now }];
    return { past: past.slice(-LIMIT) };
}

export function undo(history: History): { history: History; edits: Edits; label: string } | null {
    const top = history.past.at(-1);
    if (!top) return null;
    return { history: { past: history.past.slice(0, -1) }, edits: top.edits, label: top.label };
}
