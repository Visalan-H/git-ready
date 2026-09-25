/** Worker phases, in the order they are published. */
export type Phase = 'cloning' | 'rewriting' | 'pushing' | 'packaging';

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
      }
    | { type: 'noop' }
    | { type: 'lease-rejected' }
    | { type: 'failed'; message: string };

const TERMINAL = ['done', 'noop', 'lease-rejected', 'failed'];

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
            onEvent({ type: 'failed', message: 'Lost the connection to the worker' });
        }
    };

    return () => source.close();
}

const PHASE_TEXT: Record<Phase, string> = {
    cloning: 'Cloning the repository...',
    rewriting: 'Rebuilding commits...',
    pushing: 'Pushing...',
    packaging: 'Packaging the download...',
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
                : 'Done. A restore point was saved in the same push.';
        case 'noop':
            return 'Nothing to do: the history already matches.';
        case 'lease-rejected':
            return 'The branch moved while this was running. Nothing was changed, reload and try again.';
        case 'failed':
            return `Failed: ${event.message}`;
    }
}
