import { useCallback, useEffect, useRef, useState } from 'react';
import { apiError, listBackups, startRestore, type Backup, type Repo } from '../lib/github';
import { describeJob, watchJob, type JobEvent } from '../lib/jobs';

/**
 * The restore points for one repository, and the button that rolls the branch back
 * to one of them.
 *
 * This ships before any editing feature exists, which is deliberate: undo has to work
 * before there is anything to undo.
 */
export function RestorePanel({ repo, refreshKey = 0 }: { repo: Repo; refreshKey?: number }) {
    const [backups, setBackups] = useState<Backup[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState<Backup | null>(null);
    const [event, setEvent] = useState<JobEvent | null>(null);
    const close = useRef<(() => void) | null>(null);

    const running = event?.type === 'progress';

    const load = useCallback(() => {
        setError(null);
        listBackups(repo.full_name)
            .then(setBackups)
            .catch((err) => setError(apiError(err)));
    }, [repo.full_name]);

    // refreshKey changes when a rewrite lands: that cuts a restore point, so the list
    // on screen is stale the moment it does.
    useEffect(load, [load, refreshKey]);

    // Closing the tab mid-push does not stop the worker, but it does mean nobody sees
    // how it ended, and the next list is the only way to find out.
    useEffect(() => {
        if (!running) return;

        const warn = (e: BeforeUnloadEvent) => e.preventDefault();

        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [running]);

    useEffect(() => () => close.current?.(), []);

    async function confirmRestore(backup: Backup) {
        setPending(null);
        setEvent({ type: 'progress', phase: 'cloning' });

        try {
            const job = await startRestore(repo.full_name, {
                branch: backup.branch,
                backupRef: backup.ref,
            });

            close.current = watchJob(job.streamUrl, (next) => {
                setEvent(next);
                // A restore cuts a restore point of its own, so the list is stale the
                // moment one lands.
                if (next.type === 'done') load();
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    }

    if (error) {
        return (
            <div className="text-center">
                <p className="text-red-600">{error}</p>
                <button type="button" onClick={load} className="text-sm text-gray-500 underline">
                    Try again
                </button>
            </div>
        );
    }

    if (!backups) return <p className="text-gray-500">Loading restore points...</p>;

    return (
        <div className="flex flex-col gap-3">
            <h2 className="font-medium text-gray-900">Restore points</h2>

            {event && (
                <p className={event.type === 'failed' ? 'text-red-600' : 'text-gray-700'}>
                    {describeJob(event)}
                </p>
            )}

            {backups.length === 0 ? (
                <p className="text-gray-500">
                    None yet. One is cut automatically every time a rewrite is applied.
                </p>
            ) : (
                <ul className="divide-y divide-gray-200 border border-gray-200 rounded">
                    {backups.map((backup) => (
                        <li key={backup.ref} className="px-4 py-3 flex items-center gap-3">
                            <div className="flex-1 min-w-0">
                                <p className="text-gray-900 truncate">
                                    {backup.branch}{' '}
                                    <span className="text-gray-400 font-mono text-sm">
                                        {backup.sha.slice(0, 7)}
                                    </span>
                                </p>
                                <p className="text-sm text-gray-500">
                                    {backup.createdAt
                                        ? new Date(backup.createdAt).toLocaleString()
                                        : 'unknown date'}
                                </p>
                            </div>

                            {pending?.ref === backup.ref ? (
                                <div className="flex items-center gap-2 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => confirmRestore(backup)}
                                        className="px-3 py-1 rounded bg-red-600 text-white text-sm hover:bg-red-700"
                                    >
                                        Force-push
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPending(null)}
                                        className="text-sm text-gray-500 underline"
                                    >
                                        Cancel
                                    </button>
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    disabled={running}
                                    onClick={() => setPending(backup)}
                                    className="shrink-0 px-3 py-1 rounded border border-gray-300 text-sm hover:bg-gray-100 disabled:opacity-40"
                                >
                                    Restore
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            )}

            {pending && (
                <p className="text-sm text-gray-600">
                    This force-pushes {pending.branch} back to {pending.sha.slice(0, 7)}. Anything
                    pushed since is left behind, and a fresh restore point is cut first so this
                    itself can be undone.
                </p>
            )}
        </div>
    );
}
