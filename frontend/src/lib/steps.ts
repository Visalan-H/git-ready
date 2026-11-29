import { isTerminal, type JobEvent, type Phase } from './jobs';

export type JobKind = 'push' | 'download' | 'restore';
export type StepState = 'done' | 'active' | 'pending' | 'failed';

export interface Step {
    key: string;
    label: string;
    state: StepState;
    /** Elapsed seconds. Absent for a step that never started. */
    seconds?: number;
}

/** When the job reported each phase. The page records it, because the worker sends no clock. */
export interface Timeline {
    startedAt?: number;
    endedAt?: number;
    marks: Partial<Record<Phase, number>>;
    last?: Phase;
    commits?: number;
}

export const emptyTimeline: Timeline = { marks: {} };

const ORDER: Phase[] = ['queued', 'cloning', 'rewriting', 'pushing', 'packaging', 'refreshing'];
const order = (phase: Phase) => ORDER.indexOf(phase);

export function trackJob(timeline: Timeline, event: JobEvent, now: number): Timeline {
    const next: Timeline = { ...timeline, startedAt: timeline.startedAt ?? now };

    if (event.type === 'progress') {
        next.marks = { ...timeline.marks, [event.phase]: timeline.marks[event.phase] ?? now };
        next.last = event.phase;
        if (event.commits !== undefined) next.commits = event.commits;
    }
    if (isTerminal(event)) next.endedAt = now;

    return next;
}

interface Def {
    key: string;
    from: Phase;
    pending: string;
    active: string;
    done: string;
}

function defs(kind: JobKind, refreshes: boolean, count: string): Def[] {
    const clone = { key: 'clone', pending: 'Clone', active: 'Cloning', done: 'Cloned' };
    const rewrite = {
        key: 'rewrite',
        pending: `Rewrite ${count}`,
        active: `Rewriting ${count}`,
        done: `Rewrote ${count}`,
    };

    if (kind === 'download') {
        return [
            { ...clone, from: 'queued' },
            { ...rewrite, from: 'rewriting' },
            {
                key: 'package',
                from: 'packaging',
                pending: 'Package the download',
                active: 'Packaging the download',
                done: 'Download packaged',
            },
        ];
    }

    const backup: Def = {
        key: 'backup',
        from: 'queued',
        pending: 'Save a backup',
        active: 'Saving a backup',
        done: kind === 'restore' ? 'Live history backed up' : 'Backup saved',
    };

    if (kind === 'restore') {
        return [
            backup,
            { ...clone, from: 'cloning' },
            {
                key: 'restore',
                from: 'rewriting',
                pending: 'Restore the backup',
                active: 'Restoring the backup',
                done: 'Backup restored',
            },
        ];
    }

    const list: Def[] = [
        backup,
        { ...clone, from: 'cloning' },
        { ...rewrite, from: 'rewriting' },
        { key: 'push', from: 'pushing', pending: 'Push', active: 'Pushing', done: 'Pushed' },
    ];

    if (refreshes) {
        list.push({
            key: 'refresh',
            from: 'refreshing',
            pending: 'Refresh contributors',
            active: 'Refreshing contributors',
            done: 'Contributors refreshed',
        });
    }

    return list;
}

export interface StepsInput {
    kind: JobKind;
    /** The push renames the default branch and back to rebuild the contributors list. */
    refreshes: boolean;
    /** Commits the job rewrites, until the worker reports its own count. */
    commits: number;
    event: JobEvent | null;
    timeline: Timeline;
    now: number;
}

export function jobSteps({ kind, refreshes, commits, event, timeline, now }: StepsInput): Step[] {
    if (event?.type === 'noop') return [];

    const count = `${timeline.commits ?? commits} ${(timeline.commits ?? commits) === 1 ? 'commit' : 'commits'}`;
    const list = defs(kind, refreshes, count);

    // The index of the step the job is on. Past the end means every step finished.
    let current = 0;
    if (event?.type === 'done') {
        current = list.length;
    } else if (timeline.last) {
        const phase = timeline.last;
        current = list.findLastIndex((def) => order(def.from) <= order(phase));
        if (current < 0) current = 0;
    }

    const failedAt = event?.type === 'failed' || event?.type === 'lease-rejected' || event?.type === 'lost';
    const refreshMissed =
        event?.type === 'done' && kind === 'push' && refreshes && event.contributors?.status !== 'refreshed';

    const starts = list.map((def, i) => {
        if (i === 0) return timeline.startedAt;
        return timeline.marks[def.from];
    });

    return list.map((def, i): Step => {
        const state: StepState =
            i < current && !(refreshMissed && def.key === 'refresh')
                ? 'done'
                : i === current
                  ? failedAt
                      ? 'failed'
                      : 'active'
                  : refreshMissed && def.key === 'refresh'
                    ? 'failed'
                    : 'pending';

        const start = starts[i];
        let seconds: number | undefined;
        if (start !== undefined && state !== 'pending') {
            const nextStart = starts.slice(i + 1).find((at) => at !== undefined);
            const end = nextStart ?? timeline.endedAt ?? now;
            seconds = Math.max(0, Math.round((end - start) / 1000));
        }

        const label = state === 'done' ? def.done : state === 'active' ? def.active : def.pending;

        return { key: def.key, label: state === 'failed' && refreshMissed ? 'Contributors not refreshed' : label, state, seconds };
    });
}
