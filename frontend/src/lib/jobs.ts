/** Worker phases, in the order they are published. */
export type Phase = 'queued' | 'cloning' | 'rewriting' | 'pushing' | 'packaging' | 'refreshing';

/**
 * How the rename round trip that rebuilds GitHub's contributors list went. Only
 * "refreshed" means the user has nothing left to do. "stuck" means the default
 * branch is still under the temporary name in `branch`.
 */
export type ContributorsRefresh =
    | { status: 'refreshed' }
    | { status: 'forbidden' }
    | { status: 'failed' }
    | { status: 'stuck'; branch: string };

/** Which contributors notice the workspace shows, if any. */
export type StaleContributors =
    | { kind: 'manual' }
    | { kind: 'forbidden' }
    | { kind: 'stuck'; branch: string }
    | { kind: 'download' };

/**
 * The notice to show after a push that removed AI co-authors. Null when the rename
 * round trip went through, because then there is nothing left for the user to do.
 * A push to a branch other than the default one never attempts the rename, and
 * lands on the manual instructions like a failed attempt does.
 */
export function afterPush(refresh?: ContributorsRefresh): StaleContributors | null {
    switch (refresh?.status) {
        case 'refreshed':
            return null;
        case 'forbidden':
            return { kind: 'forbidden' };
        case 'stuck':
            return { kind: 'stuck', branch: refresh.branch };
        default:
            return { kind: 'manual' };
    }
}

export type JobEvent =
    | { type: 'progress'; phase: Phase; commits?: number }
    | {
          type: 'done';
          // A push job reports the branch move; a download job reports the file formats
          // it produced and touches neither backupRef nor newHead.
          output?: 'push' | 'download';
          formats?: string[];
          backupRef?: string;
          newHead?: string;
          restoredFrom?: string;
          contributors?: ContributorsRefresh;
      }
    | { type: 'noop' }
    | { type: 'lease-rejected' }
    | { type: 'failed'; message: string }
    // The event stream dropped for good. The job may still have finished on the worker.
    | { type: 'lost' };

const TERMINAL = ['done', 'noop', 'lease-rejected', 'failed', 'lost'];

export function isTerminal(event: JobEvent): boolean {
    return TERMINAL.includes(event.type);
}

/**
 * Follow one job to its end. Returns a function that closes the stream early.
 *
 * The stream carries its own token in the URL and goes straight to the worker, so no
 * cookie travels with it and this never touches the API. The worker replays whatever
 * already happened when the connection opens, so attaching late loses nothing.
 *
 * EventSource retries on its own, which is wrong once a job is over: the last event
 * is terminal, so close on it rather than reconnecting to a job that no longer exists.
 */
export function watchJob(streamUrl: string, onEvent: (event: JobEvent) => void): () => void {
    const source = new EventSource(streamUrl);

    const handle = (message: MessageEvent) => {
        const event = JSON.parse(message.data) as JobEvent;

        onEvent(event);
        if (isTerminal(event)) source.close();
    };

    (['progress', 'done', 'noop', 'lease-rejected', 'failed'] as const).forEach((type) =>
        source.addEventListener(type, handle),
    );

    source.onerror = () => {
        // Only a dropped connection reaches this, because a finished job closes above.
        if (source.readyState === EventSource.CLOSED) {
            onEvent({ type: 'lost' });
        }
    };

    return () => source.close();
}

const PHASE_TEXT: Record<Phase, string> = {
    queued: 'Waiting for another job on the worker to finish...',
    cloning: 'Cloning the repository...',
    rewriting: 'Rebuilding commits...',
    pushing: 'Pushing...',
    packaging: 'Packaging the download...',
    refreshing: 'Pushed. Renaming the branch and back so GitHub rebuilds the contributors list...',
};

/** One line of plain English for any job event, shared by every screen that runs one. */
export function describeJob(event: JobEvent): string {
    switch (event.type) {
        case 'progress':
            return PHASE_TEXT[event.phase];
        case 'done':
            if (event.restoredFrom) {
                return 'Restored. The branch is back at the backup, and the history it replaced was saved as a new backup.';
            }
            return event.output === 'download'
                ? 'Ready. Your rewritten history is packaged below, and GitHub was left untouched.'
                : event.contributors?.status === 'refreshed'
                  ? 'Done. A restore point was saved in the same push, and GitHub is rebuilding the contributors list.'
                  : 'Done. A restore point was saved in the same push.';
        case 'noop':
            return 'Nothing to do: the history already matches.';
        case 'lease-rejected':
            return 'The branch moved while this was running. Nothing was changed, reload and try again.';
        case 'failed':
            return `Failed: ${event.message}`;
        case 'lost':
            return 'We lost track of this job. It may still have finished, so reload the history before retrying.';
    }
}
