import { useCallback, useEffect, useRef, useState } from 'react';
import { apiError, listBackups, startRestore, type Backup, type Repo } from '../lib/github';
import { describeJob, watchJob, type JobEvent } from '../lib/jobs';
import { History, RotateCcw, AlertTriangle } from 'lucide-react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';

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

    useEffect(load, [load, refreshKey]);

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
                if (next.type === 'done') load();
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    }

    if (error) {
        return (
            <div className="p-4 rounded-lg border border-rose-500/20 bg-rose-500/5 text-center">
                <p className="text-xs text-rose-500 font-medium">{error}</p>
                <button
                    type="button"
                    onClick={load}
                    className="text-xs text-ink-mute hover:text-ink dark:hover:text-on-primary underline mt-1"
                >
                    Retry loading restore points
                </button>
            </div>
        );
    }

    return (
        <div className="p-4 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel flex flex-col gap-3">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-ink-faint" />
                    <h2 className="section-eyebrow text-ink-mute dark:text-on-dark-mute">
                        Restore points
                    </h2>
                </div>
                <span className="text-xs text-ink-faint dark:text-on-dark-faint">
                    A backup ref is cut before every force-push
                </span>
            </div>

            {event && (
                <div className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                    event.type === 'failed'
                        ? 'bg-rose-500/10 text-rose-600 border border-rose-500/20'
                        : 'bg-canvas-soft dark:bg-primary-deep text-ink dark:text-on-dark-mute border border-hairline dark:border-hairline-dark/80'
                }`}>
                    <span className="h-2 w-2 rounded-full bg-current animate-pulse" />
                    <span>{describeJob(event)}</span>
                </div>
            )}

            {!backups ? (
                <p className="text-xs text-ink-faint dark:text-on-dark-faint py-2">Loading restore points...</p>
            ) : backups.length === 0 ? (
                <div className="py-4 text-center text-xs text-ink-faint dark:text-on-dark-faint border border-dashed border-hairline dark:border-hairline-dark/80 rounded-lg">
                    No restore points yet. One is automatically captured every time history is rewritten.
                </div>
            ) : (
                <div className="rounded-lg border border-hairline dark:border-hairline-dark overflow-hidden divide-y divide-hairline dark:divide-hairline-dark/60">
                    {backups.map((backup) => (
                        <div
                            key={backup.ref}
                            className="p-3 flex items-center justify-between gap-3 hover:bg-canvas-soft/50 dark:hover:bg-primary-deep/40 transition-colors"
                        >
                            <div className="flex items-center gap-3 min-w-0">
                                <RotateCcw className="w-3.5 h-3.5 text-ink-faint shrink-0" />
                                <div className="flex flex-col min-w-0">
                                    <div className="flex items-center gap-2">
                                        <span className="font-mono text-xs font-semibold text-ink dark:text-on-primary">
                                            {backup.branch}
                                        </span>
                                        <Badge variant="outline" className="font-mono text-[10px]">
                                            {backup.sha.slice(0, 7)}
                                        </Badge>
                                    </div>
                                    <span className="text-[11px] text-ink-faint dark:text-on-dark-faint">
                                        {backup.createdAt
                                            ? new Date(backup.createdAt).toLocaleString(undefined, {
                                                  dateStyle: 'medium',
                                                  timeStyle: 'short',
                                              })
                                            : 'Unknown date'}
                                    </span>
                                </div>
                            </div>

                            {pending?.ref === backup.ref ? (
                                <div className="flex items-center gap-2 shrink-0">
                                    <Button
                                        variant="destructive"
                                        size="sm"
                                        onClick={() => confirmRestore(backup)}
                                        className="h-7 text-xs"
                                    >
                                        Confirm Restore
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => setPending(null)}
                                        className="h-7 text-xs"
                                    >
                                        Cancel
                                    </Button>
                                </div>
                            ) : (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={running}
                                    onClick={() => setPending(backup)}
                                    className="h-7 text-xs gap-1"
                                >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Restore to this point</span>
                                </Button>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {pending && (
                <div className="p-3 rounded-lg border border-amber-500/20 bg-amber-500/5 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500 mt-0.5" />
                    <div>
                        <p className="font-semibold">Confirm Rollback</p>
                        <p className="mt-0.5 leading-relaxed text-amber-700 dark:text-amber-400">
                            This force-pushes branch <span className="font-mono font-semibold">{pending.branch}</span> back to SHA{' '}
                            <span className="font-mono font-semibold">{pending.sha.slice(0, 7)}</span>. A fresh restore point will be captured first so this rollback itself can be undone.
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
}
