import { useCallback, useEffect, useRef, useState } from 'react';
import { apiError, listBackups, startRestore, type Backup, type Repo } from '../lib/github';
import { describeJob, watchJob, type JobEvent } from '../lib/jobs';
import { History, RotateCcw, AlertTriangle } from 'lucide-react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';

export function RestorePanel({
    repo,
    refreshKey = 0,
    disabled = false,
    stagedCount = 0,
    onRunningChange,
    onRestored,
}: {
    repo: Repo;
    refreshKey?: number;
    // True while another job is moving the branch, so a restore would race it.
    disabled?: boolean;
    stagedCount?: number;
    onRunningChange?: (running: boolean) => void;
    onRestored?: (done: JobEvent) => void;
}) {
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

    useEffect(() => {
        onRunningChange?.(running);
    }, [running, onRunningChange]);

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
                if (next.type !== 'done') return;
                load();
                onRestored?.(next);
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    }

    if (error) {
        return (
            <div className="p-4 rounded-lg border border-danger/20 bg-danger/5 text-center">
                <p className="text-xs text-danger font-medium">{error}</p>
                <button
                    type="button"
                    onClick={load}
                    className="text-xs text-mute hover:text-fg underline mt-1"
                >
                    Retry
                </button>
            </div>
        );
    }

    return (
        <div className="p-4 rounded-lg border border-line bg-surface flex flex-col gap-3">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-faint" />
                    <h2 className="section-eyebrow text-mute">
                        Backups
                    </h2>
                </div>
                <span className="text-xs text-faint">
                    Saved before every push
                </span>
            </div>

            {event && (
                <div className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                    event.type === 'failed'
                        ? 'bg-danger/10 text-danger border border-danger/20'
                        : 'bg-surface-2 text-fg border border-line'
                }`}>
                    <span className="h-2 w-2 rounded-full bg-current animate-pulse" />
                    <span>{describeJob(event)}</span>
                </div>
            )}

            {!backups ? (
                <p className="text-xs text-faint py-2">Loading…</p>
            ) : backups.length === 0 ? (
                <div className="py-4 text-center text-xs text-faint border border-dashed border-line rounded-lg">
                    No backups yet — one is saved before each push.
                </div>
            ) : (
                <div className="rounded-lg border border-line overflow-hidden divide-y divide-line">
                    {backups.map((backup) => (
                        <div
                            key={backup.ref}
                            className="p-3 flex items-center justify-between gap-3 hover:bg-surface-2/50 transition-colors"
                        >
                            <div className="flex items-center gap-3 min-w-0">
                                <RotateCcw className="w-3.5 h-3.5 text-faint shrink-0" />
                                <div className="flex flex-col min-w-0">
                                    <div className="flex items-center gap-2">
                                        <span className="font-mono text-xs font-semibold text-fg">
                                            {backup.branch}
                                        </span>
                                        <Badge variant="outline" className="font-mono text-[10px]">
                                            {backup.sha.slice(0, 7)}
                                        </Badge>
                                    </div>
                                    <span className="text-[11px] text-faint">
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
                                        disabled={disabled}
                                        onClick={() => confirmRestore(backup)}
                                        className="h-7 text-xs"
                                    >
                                        Confirm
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
                                    disabled={running || disabled}
                                    onClick={() => setPending(backup)}
                                    className="h-7 text-xs gap-1"
                                >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Restore</span>
                                </Button>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {pending && (
                <div className="p-3 rounded-lg border border-warn/20 bg-warn/5 text-warn text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-warn mt-0.5" />
                    <div>
                        <p className="font-semibold">Restore this backup?</p>
                        <p className="mt-0.5 leading-relaxed text-warn">
                            Force-pushes <span className="font-mono font-semibold">{pending.branch}</span> back to{' '}
                            <span className="font-mono font-semibold">{pending.sha.slice(0, 7)}</span>. A new backup is saved first, so this is undoable too.
                        </p>
                        {stagedCount > 0 && (
                            <p className="mt-1 font-semibold">
                                {stagedCount === 1
                                    ? 'Your staged edit will be discarded, because it belongs'
                                    : `Your ${stagedCount} staged edits will be discarded, because they belong`}{' '}
                                to the history being replaced.
                            </p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
