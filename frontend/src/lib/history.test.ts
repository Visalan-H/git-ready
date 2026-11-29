// The undo stack over staged edits.

import { test, expect } from 'bun:test';
import { emptyHistory, record, undo, sameEdits } from './history';

const a = { x1: { message: 'a' } };
const b = { x1: { message: 'ab' } };

test('undo returns the edits from before the last change', () => {
    const h = record(emptyHistory, {}, { key: 'message:x1', label: 'Message edited', now: 0 });
    const result = undo(h);
    expect(result?.edits).toEqual({});
    expect(result?.label).toBe('Message edited');
    expect(result?.history.past).toHaveLength(0);
});

test('undo on an empty stack does nothing', () => {
    expect(undo(emptyHistory)).toBeNull();
});

test('changes with the same key inside the window fold into one step', () => {
    let h = record(emptyHistory, {}, { key: 'message:x1', label: 'Message edited', now: 0 });
    h = record(h, a, { key: 'message:x1', label: 'Message edited', now: 300 });
    expect(h.past).toHaveLength(1);
    expect(undo(h)?.edits).toEqual({});
});

test('a different key or a pause starts a new step', () => {
    let h = record(emptyHistory, {}, { key: 'message:x1', label: 'm', now: 0 });
    h = record(h, a, { key: 'date', label: 'd', now: 100 });
    h = record(h, b, { key: 'date', label: 'd', now: 5000 });
    expect(h.past).toHaveLength(3);
    expect(undo(h)?.edits).toEqual(b);
});

test('an infinite window keeps a long run as one step', () => {
    let h = record(emptyHistory, {}, { key: 'run', label: 'r', now: 0, windowMs: Infinity });
    h = record(h, a, { key: 'run', label: 'r', now: 60_000, windowMs: Infinity });
    expect(h.past).toHaveLength(1);
});

test('the stack keeps only the newest 100 steps', () => {
    let h = emptyHistory;
    for (let i = 0; i < 120; i++) {
        h = record(h, { x: { message: String(i) } }, { key: `k${i}`, label: '', now: i * 10_000 });
    }
    expect(h.past).toHaveLength(100);
});

test('sameEdits compares by value', () => {
    expect(sameEdits(a, { x1: { message: 'a' } })).toBe(true);
    expect(sameEdits(a, b)).toBe(false);
    expect(sameEdits({}, {})).toBe(true);
});
