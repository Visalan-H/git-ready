import { describe, expect, test } from 'bun:test';
import type { JobEvent } from './jobs';
import { emptyTimeline, jobSteps, trackJob, type JobKind, type Timeline } from './steps';

function run(events: [number, JobEvent][]): Timeline {
    return events.reduce((timeline, [at, event]) => trackJob(timeline, event, at), emptyTimeline);
}

const states = (steps: { state: string }[]) => steps.map((s) => s.state);
const labels = (steps: { label: string }[]) => steps.map((s) => s.label);

function steps(kind: JobKind, timeline: Timeline, event: JobEvent | null, now: number, refreshes = false) {
    return jobSteps({ kind, refreshes, commits: 9, event, timeline, now });
}

describe('push', () => {
    const live: [number, JobEvent][] = [
        [1000, { type: 'progress', phase: 'cloning' }],
        [5000, { type: 'progress', phase: 'rewriting', commits: 9 }],
    ];

    test('marks earlier steps done, the current one active and the rest pending', () => {
        const list = steps('push', run(live), live[1][1], 11000, true);

        expect(labels(list)).toEqual([
            'Backup saved',
            'Cloned',
            'Rewriting 9 commits',
            'Push',
            'Refresh contributors',
        ]);
        expect(states(list)).toEqual(['done', 'done', 'active', 'pending', 'pending']);
    });

    test('reports elapsed seconds for finished steps and the active one', () => {
        const list = steps('push', run(live), live[1][1], 11000, true);

        expect(list[1].seconds).toBe(4);
        expect(list[2].seconds).toBe(6);
        expect(list[3].seconds).toBeUndefined();
    });

    test('leaves out the contributors step when the push does not refresh', () => {
        expect(steps('push', run(live), live[1][1], 11000, false)).toHaveLength(4);
    });

    test('checks every step once the job is done', () => {
        const done: JobEvent = { type: 'done', backupRef: 'refs/backup/main-1', contributors: { status: 'refreshed' } };
        const timeline = run([...live, [9000, { type: 'progress', phase: 'pushing' }], [12000, done]]);
        const list = steps('push', timeline, done, 20000, true);

        expect(states(list)).toEqual(['done', 'done', 'done', 'done', 'done']);
        expect(labels(list)[2]).toBe('Rewrote 9 commits');
        expect(labels(list)[4]).toBe('Contributors refreshed');
    });

    test('flags the refresh step when the rename did not go through', () => {
        const done: JobEvent = { type: 'done', contributors: { status: 'forbidden' } };
        const list = steps('push', run([...live, [12000, done]]), done, 20000, true);

        expect(states(list)).toEqual(['done', 'done', 'done', 'done', 'failed']);
    });

    test('shows the refresh step as active while the branch is renamed', () => {
        const event: JobEvent = { type: 'progress', phase: 'refreshing' };
        const list = steps('push', run([...live, [9000, event]]), event, 10000, true);

        expect(states(list)).toEqual(['done', 'done', 'done', 'done', 'active']);
    });

    test('fails the step that was running', () => {
        const failed: JobEvent = { type: 'failed', message: 'boom' };
        const list = steps('push', run([...live, [7000, failed]]), failed, 8000, true);

        expect(states(list)).toEqual(['done', 'done', 'failed', 'pending', 'pending']);
    });

    test('a lost stream marks the running step failed', () => {
        const lost: JobEvent = { type: 'lost' };
        const list = steps('push', run([...live, [7000, lost]]), lost, 8000, true);

        expect(states(list)).toEqual(['done', 'done', 'failed', 'pending', 'pending']);
    });

    test('fails the first step when no phase arrived', () => {
        const failed: JobEvent = { type: 'failed', message: 'clone timed out' };
        const list = steps('push', run([[0, failed]]), failed, 1000);

        expect(states(list)[0]).toBe('failed');
    });

    test('a no-op has no steps', () => {
        expect(steps('push', run([[0, { type: 'noop' }]]), { type: 'noop' }, 1000)).toEqual([]);
    });

    test('starts on the first step before any event arrives', () => {
        expect(states(steps('push', emptyTimeline, null, 0))[0]).toBe('active');
    });
});

describe('download', () => {
    test('clones, rewrites and packages', () => {
        const event: JobEvent = { type: 'progress', phase: 'packaging' };
        const timeline = run([
            [0, { type: 'progress', phase: 'cloning' }],
            [2000, { type: 'progress', phase: 'rewriting' }],
            [4000, event],
        ]);
        const list = steps('download', timeline, event, 5000);

        expect(labels(list)).toEqual(['Cloned', 'Rewrote 9 commits', 'Packaging the download']);
        expect(states(list)).toEqual(['done', 'done', 'active']);
    });

    test('is all done with the done event', () => {
        const done: JobEvent = { type: 'done', output: 'download', formats: ['zip'] };
        const list = steps('download', run([[0, done]]), done, 1000);

        expect(states(list)).toEqual(['done', 'done', 'done']);
        expect(labels(list)[2]).toBe('Download packaged');
    });
});

describe('restore', () => {
    test('backs up the live history, clones, then moves the branch', () => {
        const event: JobEvent = { type: 'progress', phase: 'pushing' };
        const list = steps('restore', run([[0, event]]), event, 1000);

        expect(labels(list)).toEqual(['Live history backed up', 'Cloned', 'Restoring the backup']);
        expect(states(list)).toEqual(['done', 'done', 'active']);
    });
});

test('a push the worker never started claims no backup', () => {
    const failed: JobEvent = { type: 'failed', message: 'Could not start the rewrite' };
    const timeline = run([[1000, { type: 'progress', phase: 'queued' }], [1200, failed]]);

    expect(states(steps('push', timeline, failed, 1300))).toEqual(['failed', 'pending', 'pending', 'pending']);
});
