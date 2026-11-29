// The date math behind the timeline. Offsets, re-tagging, and day bucketing are all
// easy to get subtly wrong and impossible to eyeball in the UI, so they are pinned here.
// Run with `bun test`.

import { test, expect } from 'bun:test';
import {
    fromPickerValue,
    offsetOf,
    formatOffset,
    shiftIso,
    applyZone,
    dayKey,
    hourOf,
    parseOffset,
} from './dates';

test('offsetOf reads the tail of an ISO string', () => {
    expect(offsetOf('2026-01-01T02:00:00Z')).toBe(0);
    expect(offsetOf('2026-01-01T07:30:00+05:30')).toBe(330);
    expect(offsetOf('2026-01-01T02:00:00-08:00')).toBe(-480);
    expect(offsetOf('2026-01-01T02:00:00')).toBe(0);
});

test('formatOffset is the inverse spelling', () => {
    expect(formatOffset(0)).toBe('Z');
    expect(formatOffset(330)).toBe('+05:30');
    expect(formatOffset(-480)).toBe('-08:00');
});

test('shiftIso moves the instant and keeps the offset', () => {
    expect(shiftIso('2026-01-01T02:00:00Z', 330)).toBe('2026-01-01T07:30:00Z');
    // A shift on a zoned date stays in that zone.
    expect(shiftIso('2026-01-01T02:00:00+05:30', 60)).toBe('2026-01-01T03:00:00+05:30');
    // Negative shifts and day boundaries.
    expect(shiftIso('2026-01-01T00:30:00Z', -60)).toBe('2025-12-31T23:30:00Z');
});

test('applyZone writes an explicit UTC offset, while nudges and picked dates keep Z', () => {
    expect(applyZone('2026-01-01T07:30:00+05:30', 0)).toBe('2026-01-01T02:00:00+00:00');
    expect(applyZone('2026-01-01T02:00:00Z', 0)).toBe('2026-01-01T02:00:00+00:00');
    expect(offsetOf(applyZone('2026-01-01T02:00:00Z', 0))).toBe(0);
    expect(shiftIso('2026-01-01T02:00:00Z', 60)).toBe('2026-01-01T03:00:00Z');
    expect(fromPickerValue('2026-01-01T02:00', 0)).toBe('2026-01-01T02:00:00Z');
});

test('applyZone re-tags the same instant into a new offset', () => {
    const retagged = applyZone('2026-01-01T02:00:00Z', 330);
    expect(retagged).toBe('2026-01-01T07:30:00+05:30');
    // The whole point: the moment is unchanged, only the label moves.
    expect(Date.parse(retagged)).toBe(Date.parse('2026-01-01T02:00:00Z'));
});

test('dayKey buckets by the calendar day in the date own offset', () => {
    expect(dayKey('2026-01-01T02:00:00Z')).toBe('2026-01-01');
    // 22:00 in -05:00 is the next day in UTC, but the graph files it under the 1st.
    expect(dayKey('2026-01-01T22:00:00-05:00')).toBe('2026-01-01');
    // The IST re-tag keeps a late-UTC commit on the intended day and daytime hour.
    expect(dayKey('2026-01-01T21:00:00Z')).toBe('2026-01-01');
    expect(dayKey(applyZone('2026-01-01T21:00:00Z', 330))).toBe('2026-01-02');
});

test('hourOf reads local hour, not UTC hour', () => {
    expect(hourOf('2026-01-01T02:00:00Z')).toBe(2);
    expect(hourOf('2026-01-01T02:00:00+05:30')).toBe(2);
    expect(hourOf(applyZone('2026-01-01T02:00:00Z', 330))).toBe(7);
});

test('parseOffset accepts the forms a user would type', () => {
    expect(parseOffset('+5:30')).toBe(330);
    expect(parseOffset('5:30')).toBe(330);
    expect(parseOffset('+05:30')).toBe(330);
    expect(parseOffset('+0530')).toBe(330);
    expect(parseOffset('-8')).toBe(-480);
    expect(parseOffset('+14')).toBe(840);
});

test('parseOffset rejects nonsense and out-of-range offsets', () => {
    expect(parseOffset('')).toBeNull();
    expect(parseOffset('abc')).toBeNull();
    expect(parseOffset('+15')).toBeNull();
    expect(parseOffset('+5:99')).toBeNull();
});
