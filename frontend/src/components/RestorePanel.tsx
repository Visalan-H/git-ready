import { Fragment, useEffect, useRef, useState } from 'react';
import { apiError, deleteBackup, listBackups, startRestore, type Backup, type Repo } from '../lib/github';
import { describeJob, watchJob, type JobEvent } from '../lib/jobs';
import { backupDate, backupTitle, commitsGoingBack, dedupeBackups, groupBackups, type BackupRow } from '../lib/backups';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { HoldButton } from './ui/hold-button';
import { Modal } from './ui/modal';
import { useLatest } from '../hooks/useLatest';

const DOTS = 12;


export interface RestorePanelProps {
    repo: Repo;
    /** The branch the live history belongs to. Defaults to the repo's default branch. */
    branch?: string;
    refreshKey?: number;
    // True while another job is moving the branch, so a restore would race it.
    disabled?: boolean;
    stagedCount?: number;
    /** Newest-first shas of the live branch, to count how far a backup goes back. */
    historyShas?: string[];
    /** Set to a backup ref to open its restore card, for example from "Undo push". */
    openRef?: string | null;
    onRunningChange?: (running: boolean) => void;
    onRestored?: (done: JobEvent) => void;
    onCountChange?: (count: number | null) => void;
}

export function RestorePanel({
    repo,
    branch = repo.default_branch,
    refreshKey = 0,
    disabled = false,
    stagedCount = 0,
    historyShas = [],
    openRef = null,
    onRunningChange,
    onRestored,
    onCountChange,
}: RestorePanelProps) {
    const [backups, setBackups] = useState<Backup[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [retry, setRetry] = useState(0);
    const [pendingRef, setPendingRef] = useState<string | null>(null);
    const [seenOpenRef, setSeenOpenRef] = useState<string | null>(null);
    const [event, setEvent] = useState<JobEvent | null>(null);
    const [deleting, setDeleting] = useState<BackupRow | null>(null);
    const [deleteBusy, setDeleteBusy] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const close = useRef<(() => void) | null>(null);
    const reportCount = useLatest(onCountChange);

    const running = event?.type === 'progress';

    if (openRef !== seenOpenRef) {
        setSeenOpenRef(openRef);
        if (openRef) setPendingRef(openRef);
    }

    useEffect(() => {
        let live = true;
        listBackups(repo.full_name)
            .then((list) => {
                if (!live) return;
                setError(null);
                setBackups(list);
                reportCount.current?.(list.length);
            })
            .catch((err) => {
                if (!live) return;
                setError(apiError(err));
                reportCount.current?.(null);
            });
        return () => {
            live = false;
        };
    }, [repo.full_name, refreshKey, retry, reportCount]);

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
        setPendingRef(null);
        setEvent({ type: 'progress', phase: 'cloning' });

        try {
            const job = await startRestore(repo.full_name, {
                branch: backup.branch,
                backupRef: backup.ref,
            });

            close.current = watchJob(job.streamUrl, (next) => {
                setEvent(next);
                if (next.type !== 'done') return;
                setRetry((n) => n + 1);
                onRestored?.(next);
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    }

    async function confirmDelete(backup: BackupRow) {
        setDeleteBusy(true);
        setDeleteError(null);
        try {
            // Delete every ref of the row, or a hidden duplicate keeps the old commits public.
            for (const ref of backup.refs) {
                try {
                    await deleteBackup(repo.full_name, ref);
                } catch (err) {
                    if ((err as { response?: { status?: number } }).response?.status !== 404) throw err;
                }
            }
            setDeleting(null);
            setEvent(null);
            setRetry((n) => n + 1);
        } catch (err) {
            // A 404 means it is already gone, so the list only needs a refresh.
            const gone = (err as { response?: { status?: number } }).response?.status === 404;
            if (gone) {
                setDeleting(null);
                setEvent(null);
                setRetry((n) => n + 1);
            } else {
                setDeleteError(apiError(err));
            }
        } finally {
            setDeleteBusy(false);
        }
    }

    const liveSha = historyShas[0];

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h1 className="font-serif text-[28px] leading-tight text-text">Backups</h1>
                <span className="text-sm text-mute">One is saved before every push</span>
            </div>

            {!repo.private && (
                <p className="max-w-[900px] rounded-lg border border-line bg-panel2 p-3 text-[13px] text-mute">
                    This repo is public, so anyone can read its backups. Deleting one removes it from the branch list, but GitHub may keep the old commits reachable by link for a while. GitHub Support can clear them for good.
                </p>
            )}

            <div role="status">
            {event && (
                <div
                    className={cn(
                        'flex items-center gap-2 rounded-lg border p-3 text-xs',
                        event.type === 'failed'
                            ? 'border-bad/40 bg-bad-soft text-bad'
                            : 'border-line bg-panel2 text-text',
                    )}
                >
                    <span className={cn('h-2 w-2 rounded-full bg-current', running && 'animate-pulse')} />
                    <span>{describeJob(event)}</span>
                </div>
            )}
            </div>

            {error ? (
                <p className="text-sm text-bad">
                    {error}{' '}
                    <button
                        type="button"
                        onClick={() => setRetry((n) => n + 1)}
                        className="cursor-pointer text-mute underline hover:text-text"
                    >
                        Retry
                    </button>
                </p>
            ) : !backups ? (
                <p className="text-sm text-faint">Loading backups…</p>
            ) : (
                <ol className="relative flex max-w-[900px] flex-col gap-1.5 before:absolute before:bottom-8 before:left-[19px] before:top-6 before:w-0.5 before:bg-line">
                    <Node
                        live
                        title={
                            <>
                                Live on GitHub
                                <span className="rounded-full bg-acc-soft px-2 py-0.5 text-[11px] font-medium text-acc-txt">
                                    now
                                </span>
                            </>
                        }
                        meta={
                            <>
                                {liveSha && <span>{liveSha.slice(0, 7)}</span>}
                                {historyShas.length > 0 && <span>{historyShas.length} commits</span>}
                            </>
                        }
                    />

                    {backups.length === 0 && <li className="py-4 pl-[52px] text-sm text-faint">No backups yet</li>}

                    {groupBackups(dedupeBackups(backups), branch).map((group) => (
                        <Fragment key={group.branch}>
                            {group.branch !== branch && (
                                <li className="mt-3 pl-[52px] text-xs font-medium text-faint">
                                    Branch <span className="font-mono">{group.branch}</span>
                                </li>
                            )}
                            {group.backups.map((backup) => {
                                const open = pendingRef === backup.ref;
                                const current = group.branch === branch;
                                const back = current ? commitsGoingBack(historyShas, backup.sha) : null;
                                const sameAsLive = current && backup.sha === liveSha;
                                return (
                                    <Node
                                        key={backup.ref}
                                        open={open}
                                        title={backupTitle(backup)}
                                        meta={
                                            <>
                                                <span>{backup.sha.slice(0, 7)}</span>
                                                <span>{backupDate(backup.createdAt)}</span>
                                            </>
                                        }
                                        action={
                                            open ? (
                                                <>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        aria-label={`Cancel restoring backup from ${backupDate(backup.createdAt)}`}
                                                        onClick={() => setPendingRef(null)}
                                                    >
                                                        Cancel
                                                    </Button>
                                                    <HoldButton
                                                        label="Hold to restore"
                                                        confirmTitle="Restore this backup?"
                                                        confirmText="Your live history is backed up first, then replaced by this backup."
                                                        hint="Hold to restore this backup"
                                                        size="md"
                                                        disabled={disabled || running}
                                                        onConfirm={() => confirmRestore(backup)}
                                                    />
                                                </>
                                            ) : (
                                                <>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        disabled={running}
                                                        aria-label={`Delete backup from ${backupDate(backup.createdAt)}`}
                                                        onClick={() => {
                                                            setDeleteError(null);
                                                            setDeleting(backup);
                                                        }}
                                                    >
                                                        Delete
                                                    </Button>
                                                    {sameAsLive ? (
                                                        <span className="px-2 text-xs text-faint">Same as live</span>
                                                    ) : (
                                                        <Button
                                                            variant="secondary"
                                                            size="sm"
                                                            disabled={running || disabled}
                                                            aria-label={`Restore backup from ${backupDate(backup.createdAt)}`}
                                                            onClick={() => setPendingRef(backup.ref)}
                                                        >
                                                            Restore
                                                        </Button>
                                                    )}
                                                </>
                                            )
                                        }
                                        detail={
                                            <>
                                                {back !== null ? (
                                                    <>
                                                        <span>
                                                            <b className="font-medium text-text">{back}</b> commits go back
                                                        </span>
                                                        <Dots filled={back} total={historyShas.length} />
                                                    </>
                                                ) : (
                                                    current &&
                                                    liveSha && (
                                                        <span className="font-mono">
                                                            {backup.sha.slice(0, 7)} replaces {liveSha.slice(0, 7)}
                                                        </span>
                                                    )
                                                )}
                                                <span>Live history is backed up first</span>
                                                {stagedCount > 0 && (
                                                    <span className="text-warn">
                                                        {stagedCount === 1
                                                            ? 'Your staged edit will be discarded'
                                                            : `Your ${stagedCount} staged edits will be discarded`}
                                                    </span>
                                                )}
                                            </>
                                        }
                                    />
                                );
                            })}
                        </Fragment>
                    ))}
                </ol>
            )}

            <Modal
                open={deleting !== null}
                onClose={() => !deleteBusy && setDeleting(null)}
                maxWidth="md"
                title="Delete this backup?"
            >
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-mute">
                        This cannot be undone, and you can no longer restore this history. GitHub may keep the old commits reachable by link for a while.
                    </p>
                    {deleteError && <p className="text-sm text-bad">{deleteError}</p>}
                    <div className="flex items-center justify-end gap-2">
                        <Button variant="ghost" size="sm" disabled={deleteBusy} onClick={() => setDeleting(null)}>
                            Keep it
                        </Button>
                        <Button
                            variant="danger"
                            size="sm"
                            isLoading={deleteBusy}
                            onClick={() => deleting && confirmDelete(deleting)}
                        >
                            Delete backup
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
}

function Node({
    live,
    open,
    title,
    meta,
    action,
    detail,
}: {
    live?: boolean;
    open?: boolean;
    title: React.ReactNode;
    meta: React.ReactNode;
    action?: React.ReactNode;
    detail?: React.ReactNode;
}) {
    return (
        <li
            className={cn(
                'group relative grid grid-cols-[40px_1fr] items-center gap-x-3 rounded-xl py-3.5 pr-4 sm:grid-cols-[40px_1fr_auto]',
                !live && 'focus-within:bg-panel hover:bg-panel hover:shadow-[inset_0_0_0_1px_var(--line2)]',
                open && 'bg-panel shadow-[inset_0_0_0_1px_var(--acc-line)] hover:shadow-[inset_0_0_0_1px_var(--acc-line)]',
            )}
        >
            <span
                aria-hidden="true"
                className={cn(
                    'relative z-10 h-3 w-3 justify-self-center rounded-full border-2',
                    live ? 'border-acc bg-acc shadow-[0_0_0_5px_var(--acc-soft)]' : 'border-faint bg-bg',
                )}
            />
            <div className="min-w-0">
                <div className="flex items-center gap-2.5 text-[15px] font-medium text-text">{title}</div>
                <div className="mt-0.5 flex gap-3 font-mono text-[12.5px] text-faint">{meta}</div>
            </div>
            {action && (
                <div className="col-start-2 mt-3 flex items-center gap-2 sm:col-start-3 sm:row-start-1 sm:mt-0">{action}</div>
            )}
            {detail && (
                <div className="expand col-start-2 sm:col-[2/4]" data-open={open ? 'true' : 'false'} inert={!open}>
                    <div>
                        <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3 text-[12.5px] text-mute sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
                            {detail}
                        </div>
                    </div>
                </div>
            )}
        </li>
    );
}

function Dots({ filled, total }: { filled: number; total: number }) {
    const on = total > 0 ? Math.max(1, Math.round((filled / total) * DOTS)) : 0;
    return (
        <span className="flex items-center gap-[3px]" aria-hidden="true">
            {Array.from({ length: DOTS }, (_, i) => (
                <i key={i} className={cn('h-1.5 w-1.5 rounded-full', i < on ? 'bg-acc' : 'bg-faint')} />
            ))}
        </span>
    );
}
