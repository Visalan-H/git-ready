// The plain-English job status every screen shows while a rewrite or restore runs.

import { test, expect } from 'bun:test';
import { afterPush, describeJob, isTerminal, type JobEvent } from './jobs';

test('a refreshed contributors list needs no notice, every other outcome does', () => {
    expect(afterPush({ status: 'refreshed' })).toBeNull();
    expect(afterPush({ status: 'forbidden' })).toEqual({ kind: 'forbidden' });
    expect(afterPush({ status: 'failed' })).toEqual({ kind: 'manual' });
    expect(afterPush({ status: 'stuck', branch: 'gitready-refresh-1' })).toEqual({
        kind: 'stuck',
        branch: 'gitready-refresh-1',
    });
    // A push to another branch never tries the rename, so the worker reports nothing.
    expect(afterPush(undefined)).toEqual({ kind: 'manual' });
});

test('a push that refreshed the contributors list says so', () => {
    expect(describeJob({ type: 'done', contributors: { status: 'refreshed' } })).toContain('contributors list');
    expect(describeJob({ type: 'done', contributors: { status: 'failed' } })).not.toContain('contributors');
});

test('progress is not terminal, and every ending is', () => {
    expect(isTerminal({ type: 'progress', phase: 'cloning' })).toBe(false);
    for (const type of ['done', 'noop', 'lease-rejected'] as const) {
        expect(isTerminal({ type } as JobEvent)).toBe(true);
    }
    expect(isTerminal({ type: 'failed', message: 'x' })).toBe(true);
});

test('each phase has its own line', () => {
    const phases = ['queued', 'cloning', 'rewriting', 'pushing', 'packaging', 'refreshing'] as const;
    const lines = phases.map((phase) => describeJob({ type: 'progress', phase }));

    expect(new Set(lines).size).toBe(phases.length);
    expect(lines.every((line) => line.length > 0)).toBe(true);
});

test('a finished push mentions the restore point', () => {
    expect(describeJob({ type: 'done', output: 'push', newHead: 'a' })).toContain('restore point');
});

test('a finished download says GitHub was left alone', () => {
    expect(describeJob({ type: 'done', output: 'download' })).toContain('GitHub was left untouched');
});

test('a lost stream is its own state, not a failure', () => {
    expect(isTerminal({ type: 'lost' })).toBe(true);
    const text = describeJob({ type: 'lost' });
    expect(text).toContain('lost track');
    expect(text).toContain('reload the history');
    expect(text).not.toStartWith('Failed');
});

test('a finished restore is described as a restore, not a rewrite', () => {
    expect(describeJob({ type: 'done', restoredFrom: 'refs/backup/main-1' })).toStartWith('Restored.');
});

test('a moved branch tells the user nothing changed', () => {
    expect(describeJob({ type: 'lease-rejected' })).toContain('Nothing was changed');
});

test('a failure carries its reason', () => {
    expect(describeJob({ type: 'failed', message: 'clone timed out' })).toBe('Failed: clone timed out');
});
