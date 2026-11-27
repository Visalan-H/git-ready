// The plain-English job status every screen shows while a rewrite or restore runs.

import { test, expect } from 'bun:test';
import { describeJob, isTerminal, type JobEvent } from './jobs';

test('progress is not terminal, and every ending is', () => {
    expect(isTerminal({ type: 'progress', phase: 'cloning' })).toBe(false);
    for (const type of ['done', 'noop', 'lease-rejected'] as const) {
        expect(isTerminal({ type } as JobEvent)).toBe(true);
    }
    expect(isTerminal({ type: 'failed', message: 'x' })).toBe(true);
});

test('each phase has its own line', () => {
    const phases = ['cloning', 'rewriting', 'pushing', 'packaging'] as const;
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

test('a finished restore is described as a restore, not a rewrite', () => {
    expect(describeJob({ type: 'done', restoredFrom: 'refs/backup/main-1' })).toStartWith('Restored.');
});

test('a moved branch tells the user nothing changed', () => {
    expect(describeJob({ type: 'lease-rejected' })).toContain('Nothing was changed');
});

test('a failure carries its reason', () => {
    expect(describeJob({ type: 'failed', message: 'clone timed out' })).toBe('Failed: clone timed out');
});
