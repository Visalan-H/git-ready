/** Worker phases, in the order they are published. */
export type Phase = 'cloning' | 'rewriting' | 'pushing';

export type JobEvent =
    | { type: 'progress'; phase: Phase; commits?: number }
    | { type: 'done'; backupRef: string; newHead: string; restoredFrom?: string }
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
