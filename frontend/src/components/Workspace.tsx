import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    apiError,
    fetchAudit,
    startRewrite,
    type Audit,
    type Commit,
    type Downloads,
    type Edit,
    type Edits,
    type Repo,
} from '../lib/github';
import { afterPush, watchJob, type JobEvent, type StaleContributors } from '../lib/jobs';
import { changesContributors } from '../lib/authors';
import { mergeEdit } from '../lib/edits';
import { cacheScore, scoreOf } from '../lib/picker';
import { emptyHistory, record, sameEdits, undo, type History } from '../lib/history';
import { doneShas, filterCommits, problemsOf, progressOf, type Filter } from '../lib/queue';
import { cn } from '../lib/utils';
import { useLatest } from '../hooks/useLatest';
import { useJobTimeline } from '../hooks/useJobTimeline';
import { useQuickFixes } from '../hooks/useQuickFixes';
import { Heatmap } from './Heatmap';
import { JobNotices } from './JobNotices';
import { Dock } from './workspace/Dock';
import { Sidebar, type ViewName } from './workspace/Sidebar';
import { BackupsView } from './views/BackupsView';
import { CommitsView } from './views/CommitsView';
import { JobView, type JobInfo } from './views/JobView';
import { ReviewView } from './views/ReviewView';
import { Button } from './ui/button';
import { Modal } from './ui/modal';
import { Toast } from './ui/toast';

interface Patch {
    sha: string;
    patch: Edit;
}

const NO_COMMITS: Commit[] = [];

// A function with a fixed identity that always calls the latest closure, so memoized
// children skip renders without the callback going stale.
function useStable<A extends unknown[], R>(fn: (...args: A) => R) {
    const ref = useLatest(fn);
    return useCallback((...args: A) => ref.current(...args), [ref]);
}

const isTextField = (el: EventTarget | null) =>
    el instanceof HTMLElement &&
    (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export function Workspace({
    repo,
    onEditedCountChange,
    onRunningChange,
}: {
    repo: Repo;
    onEditedCountChange?: (count: number) => void;
    onRunningChange?: (running: boolean) => void;
}) {
    const [audit, setAudit] = useState<Audit | null>(null);
    // The history as of now, for async callers. Set together with the state rather
    // than after the next render, so a suggestion landing in between cannot see the
    // history a push just replaced.
    const latestAudit = useRef<Audit | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [view, setView] = useState<ViewName>('commits');
    const [filter, setFilter] = useState<Filter>('to-fix');
    const [edits, setEdits] = useState<Edits>({});
    const editsRef = useRef<Edits>({});
    const historyRef = useRef<History>(emptyHistory);
    const [canUndo, setCanUndo] = useState(false);
    const [toast, setToast] = useState<string | null>(null);
    const [event, setEvent] = useState<JobEvent | null>(null);
    const [downloads, setDownloads] = useState<Downloads | null>(null);
    const [job, setJob] = useState<JobInfo | null>(null);
    const [backupToUndo, setBackupToUndo] = useState<string | null>(null);
    const timeline = useJobTimeline(event);
    const [restoreKey, setRestoreKey] = useState(0);
    const [backupCount, setBackupCount] = useState<number | null>(null);
    const [selectedShas, setSelectedShas] = useState<Set<string>>(new Set());
    const [showGraph, setShowGraph] = useState(false);
    // Off by default: the refresh takes the default branch away for about 20 seconds.
    const [refreshChoice, setRefreshChoice] = useState(false);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const quickFailureRef = useRef<HTMLParagraphElement>(null);
    const quickWasRunning = useRef(false);
    // Set when a job removed AI co-authors, because GitHub's cached contributors list
    // still shows them. 'download' means the rewrite is not on GitHub yet.
    const [staleContributors, setStaleContributors] = useState<StaleContributors | null>(null);

    const close = useRef<(() => void) | null>(null);

    const [restoring, setRestoring] = useState(false);
    // Rewrite vague messages is still landing suggestions. A push or download now would
    // miss the rest, and they would arrive for shas the push replaced.
    const [suggesting, setSuggesting] = useState(false);

    // Two jobs can move the branch, a push from here and a restore from Backups. Either
    // one locks editing and the other job until it ends.
    const pushing = event?.type === 'progress';
    const running = pushing || restoring;
    const editedCount = Object.keys(edits).length;

    const commits = audit?.commits ?? NO_COMMITS;
    // Every commit from the oldest edited one up to the tip gets a new sha, edited or
    // not, and a new commit has no signature. Count the Verified badges that costs.
    const oldestEdited = commits.findLastIndex((commit) => commit.sha in edits);
    const losingVerified = commits.slice(0, oldestEdited + 1).filter((commit) => commit.verified).length;
    // GitHub builds the contributors list from the default branch only, so that is the
    // one branch the post-push rename round trip runs on.
    const canRefreshContributors =
        audit?.branch === repo.default_branch && changesContributors(commits, edits);
    const refreshesContributors = canRefreshContributors && refreshChoice;

    const problems = useMemo(() => (audit ? problemsOf(audit, edits) : []), [audit, edits]);
    const { total, left } = progressOf(problems);
    const shown = useMemo(
        () => filterCommits(commits, filter, problems, edits),
        [commits, filter, problems, edits],
    );
    const historyShas = useMemo(() => commits.map((commit) => commit.sha), [commits]);
    const counts = useMemo(
        () => ({ toFix: left, fixed: doneShas(problems, edits).size, all: commits.length }),
        [left, problems, edits, commits.length],
    );

    function resetEdits() {
        editsRef.current = {};
        historyRef.current = emptyHistory;
        setEdits({});
        setCanUndo(false);
        setToast(null);
        setSelectedShas(new Set());
        setRefreshChoice(false);
    }

    const fetchHistory = useCallback(() => {
        fetchAudit(repo.full_name)
            .then((next) => {
                latestAudit.current = next;
                setAudit(next);
                cacheScore(repo.full_name, scoreOf(next));
                setFilter(progressOf(problemsOf(next, {})).left > 0 ? 'to-fix' : 'all');
            })
            .catch((err) => setError(apiError(err)));
    }, [repo.full_name]);

    // Keeps the shown audit while the fresh one loads, so open views keep their state.
    // Clearing latestAudit stops late suggestions from landing on the old history.
    function load() {
        setError(null);
        latestAudit.current = null;
        fetchHistory();
    }

    useEffect(fetchHistory, [fetchHistory]);

    useEffect(() => {
        onEditedCountChange?.(editedCount);
    }, [editedCount, onEditedCountChange]);

    useEffect(() => {
        onRunningChange?.(running);
    }, [running, onRunningChange]);

    // Unmounting means the user left this repo, so the app has nothing staged or
    // running to guard anymore.
    useEffect(() => () => onEditedCountChange?.(0), [onEditedCountChange]);
    useEffect(() => () => onRunningChange?.(false), [onRunningChange]);

    // Staged edits live only in memory, so a reload loses them. A running job lives on
    // the worker, so leaving then is safe.
    const unsaved = !running && editedCount > 0;
    useEffect(() => {
        if (!unsaved) return;
        const warn = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [unsaved]);

    useEffect(() => () => close.current?.(), []);

    // Folds changes into the staged edits and records one undo step. Reads through the
    // refs: a suggestion can land after a push or restore replaced the history its
    // caller saw, and an edit for a vanished sha blocks every push.
    function stage(patches: Patch[], label: string, key: string, windowMs?: number) {
        const history = latestAudit.current?.commits;
        let next = editsRef.current;
        for (const { sha, patch } of patches) {
            if (history?.some((c) => c.sha === sha)) next = mergeEdit(next, history, sha, patch);
        }
        if (sameEdits(next, editsRef.current)) return;

        historyRef.current = record(historyRef.current, editsRef.current, {
            key,
            label,
            now: Date.now(),
            windowMs,
        });
        editsRef.current = next;
        setEdits(next);
        setCanUndo(true);
        setDownloads(null);
        // A finished job's banner describes the old edits, so a new edit retires it.
        setEvent((current) => (current?.type === 'progress' ? current : null));

        const typing = key.startsWith('message:') && isTextField(document.activeElement);
        if (!typing) setToast(label);
    }

    const undoLast = useStable(() => {
        if (running) return;
        const result = undo(historyRef.current);
        if (!result) return;
        historyRef.current = result.history;
        editsRef.current = result.edits;
        setEdits(result.edits);
        setCanUndo(result.history.past.length > 0);
        setDownloads(null);
        setEvent((current) => (current?.type === 'progress' ? current : null));
        setToast(null);
    });

    const undoRef = useLatest(() => {
        if (view === 'commits' || view === 'review') undoLast();
    });
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
            if (isTextField(e.target)) return;
            if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return;
            e.preventDefault();
            undoRef.current();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [undoRef]);

    const edit = useStable((sha: string, message: string) =>
        stage([{ sha, patch: { message } }], 'Message edited', `message:${sha}`),
    );
    const editDate = useStable((sha: string, authorDate: string) =>
        stage([{ sha, patch: { authorDate } }], 'Date changed', 'date'),
    );
    const editAuthor = useStable((sha: string, authorName: string, authorEmail: string) =>
        stage([{ sha, patch: { authorName, authorEmail } }], 'Author changed', 'author'),
    );
    const squash = useStable((sha: string, value: boolean, notes: { sha: string; message: string }[]) =>
        stage(
            [{ sha, patch: { squash: value } }, ...notes.map(({ sha: to, message }) => ({ sha: to, patch: { message } }))],
            value ? 'Squashed into the commit above' : 'Squash removed',
            'squash',
        ),
    );

    const quick = useQuickFixes({
        audit,
        edits,
        fullName: repo.full_name,
        disabled: running,
        onStage: (list, label, group) =>
            stage(list.map(({ sha, message }) => ({ sha, patch: { message } })), label, group, Infinity),
        onRunningChange: setSuggesting,
    });

    // The Fix all button disables while it runs, which drops focus. Hand it to the
    // failure line, or the heading, when the run ends.
    useEffect(() => {
        if (quickWasRunning.current && !quick.running) {
            const failure = quickFailureRef.current?.textContent ? quickFailureRef.current : null;
            (failure ?? headingRef.current)?.focus({ preventScroll: true });
        }
        quickWasRunning.current = quick.running;
    }, [quick.running]);

    // The page title follows the screen, so tabs and history entries tell screens apart.
    useEffect(() => {
        const screen = {
            commits: '',
            review: 'Review · ',
            backups: 'Backups · ',
            job: job?.kind === 'download' ? 'Download · ' : job?.kind === 'restore' ? 'Restore · ' : 'Push · ',
        }[view];
        document.title = `${screen}${repo.full_name} · GitReady`;
    }, [view, job?.kind, repo.full_name]);

    const toggleSelect = useCallback((sha: string) => {
        setSelectedShas((prev) => {
            const next = new Set(prev);
            if (next.has(sha)) next.delete(sha);
            else next.add(sha);
            return next;
        });
    }, []);

    // A filter hides commits, so drop any selection it hides. Otherwise the
    // "N selected" count and bulk nudges include commits the user can't see.
    const show = useStable((next: Filter) => {
        setBackupToUndo(null);
        setView('commits');
        setFilter(next);
        if (!audit) return;
        const visible = new Set(
            filterCommits(commits, next, problems, edits).map((c) => c.sha),
        );
        setSelectedShas((prev) => new Set([...prev].filter((sha) => visible.has(sha))));
    });

    const undoPush = useStable(() => {
        if (event?.type !== 'done' || !event.backupRef) return;
        setBackupToUndo(event.backupRef);
        setView('backups');
    });

    const apply = useStable(async () => {
        if (!audit?.branch) return;

        setDownloads(null);
        setJob({ kind: 'push', refreshes: refreshesContributors, commits: audit.commits, edits });
        setView('job');
        setEvent({ type: 'progress', phase: 'queued' });

        // Read now: the edits are cleared by the time the job reports done.
        const movesCredit = changesContributors(audit.commits, edits);

        try {
            const job = await startRewrite(repo.full_name, {
                branch: audit.branch,
                edits,
                refreshContributors: refreshesContributors,
            });

            close.current = watchJob(job.streamUrl, (next) => {
                setEvent(next);

                if (next.type === 'done') {
                    if (movesCredit) setStaleContributors(afterPush(next.contributors));
                    resetEdits();
                    setRestoreKey((key) => key + 1);
                    load();
                }
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    });

    // A restore rewrote the branch, so the loaded commits and any staged edits point at
    // history that no longer exists. Start over from the restored branch.
    const restored = useStable((done: JobEvent) => {
        setRestoring(false);
        setBackupToUndo(null);
        resetEdits();
        setDownloads(null);
        // The restored history has its co-authors back, so the rename advice is moot.
        setStaleContributors(null);
        setEvent(done);
        setRestoreKey((key) => key + 1);
        load();
    });

    const download = useStable(async () => {
        if (!audit?.branch) return;

        setDownloads(null);
        setJob({ kind: 'download', refreshes: false, commits: audit.commits, edits });
        setView('job');
        setEvent({ type: 'progress', phase: 'queued' });

        const movesCredit = changesContributors(audit.commits, edits);

        try {
            const job = await startRewrite(repo.full_name, {
                branch: audit.branch,
                edits,
                output: 'download',
            });

            close.current = watchJob(job.streamUrl, (next) => {
                setEvent(next);
                if (next.type !== 'done') return;
                if (job.downloads) setDownloads(job.downloads);
                // An earlier push's advice still stands, so a download never replaces it.
                if (movesCredit) setStaleContributors((current) => current ?? { kind: 'download' });
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    });

    const retry = useStable(() => {
        if (job?.kind === 'download') void download();
        else void apply();
    });

    const showBackups = useCallback(() => setView('backups'), []);
    const showGraphModal = useCallback(() => setShowGraph(true), []);
    const hideGraphModal = useCallback(() => setShowGraph(false), []);
    const reviewEdits = useCallback(() => setView('review'), []);
    const backToCommits = useCallback(() => setView('commits'), []);
    const dismissEvent = useCallback(() => setEvent(null), []);
    const dismissStale = useCallback(() => setStaleContributors(null), []);
    const dismissToast = useCallback(() => setToast(null), []);
    const leaveJob = useCallback(() => {
        setBackupToUndo(null);
        setEvent((current) => (current?.type === 'progress' ? current : null));
        setView('commits');
    }, []);
    const reloadHistory = useStable(() => {
        leaveJob();
        load();
    });

    if (error) {
        return (
            <div className="w-full max-w-4xl mx-auto py-12 px-4 text-center flex flex-col items-center gap-3">
                <p className="text-sm font-medium text-bad">{error}</p>
                <Button variant="secondary" size="sm" onClick={load}>
                    Try again
                </Button>
            </div>
        );
    }

    if (!audit) {
        return (
            <div className="w-full max-w-4xl mx-auto py-24 px-4 text-center flex flex-col items-center justify-center gap-3">
                <span role="status" className="text-sm animate-pulse text-mute">
                    Reading your history…
                </span>
            </div>
        );
    }

    const busy = running || suggesting;
    const dockShown = editedCount > 0 && view !== 'review' && view !== 'job';
    // The Backups panel reports its own restore, so the banner would say it twice there.
    const restoreShownInPanel = view === 'backups' && event?.type === 'done' && !!event.restoredFrom;
    const notices = (
        <JobNotices
            event={restoreShownInPanel ? null : event}
            downloads={downloads}
            stale={staleContributors}
            branch={audit.branch}
            fullName={repo.full_name}
            running={running}
            onDismissEvent={dismissEvent}
            onDismissStale={dismissStale}
        />
    );

    return (
        <div className="flex w-full flex-1 flex-col md:flex-row">
            <Sidebar
                view={view}
                filter={filter}
                counts={counts}
                problems={problems}
                backupCount={backupCount}
                commits={commits}
                edits={edits}
                onShow={show}
                onShowBackups={showBackups}
                onShowGraph={showGraphModal}
            />

            <Modal
                open={showGraph}
                onClose={hideGraphModal}
                maxWidth="4xl"
                title="Contribution graph"
            >
                <Heatmap commits={commits} edits={edits} />
            </Modal>

            <div className="min-w-0 flex-1 px-4 py-6 pb-32 md:px-8">
                <div className="mx-auto flex max-w-4xl flex-col gap-5">
                    {view === 'commits' && (
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                            <h1 ref={headingRef} tabIndex={-1} className="font-serif text-[28px] leading-tight text-text outline-none">
                                {left > 0 ? `${left} left to fix` : 'All clean. Ready to push.'}
                            </h1>
                            {total > 0 && (
                                <div className="flex items-center gap-2.5 text-xs text-mute">
                                    <div
                                        className="h-1.5 w-28 overflow-hidden rounded-full bg-line"
                                        role="progressbar"
                                        aria-valuemin={0}
                                        aria-valuemax={total}
                                        aria-valuenow={total - left}
                                        aria-label="Problems fixed"
                                    >
                                        <div
                                            className="h-full bg-acc transition-[width] duration-300"
                                            style={{ width: `${((total - left) / total) * 100}%` }}
                                        />
                                    </div>
                                    <span className="tabular-nums">
                                        {total - left} of {total}
                                    </span>
                                </div>
                            )}
                            {(quick.count > 0 || quick.running) && (
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    className="ml-auto pointer-coarse:min-h-10"
                                    disabled={running || quick.running}
                                    onClick={quick.run}
                                >
                                    {quick.running
                                        ? `Fixing ${quick.progress}/${quick.total}`
                                        : quick.retrying
                                          ? `Retry ${quick.count}`
                                          : `Fix all ${quick.count}`}
                                </Button>
                            )}
                            {(quick.count > 0 || quick.running) && (
                                <p className="basis-full text-xs text-mute">
                                    Sends each commit's changes to Groq to write messages.
                                </p>
                            )}
                            <p
                                ref={quickFailureRef}
                                role="status"
                                tabIndex={-1}
                                className="basis-full text-xs text-bad outline-none empty:hidden"
                            >
                                {quick.failure && !quick.running && (
                                    <>
                                        {quick.failure.count} {quick.failure.count === 1 ? 'commit' : 'commits'} could
                                        not be rewritten: {quick.failure.reason}
                                    </>
                                )}
                            </p>
                        </div>
                    )}

                    {(view === 'commits' || view === 'backups') && notices}

                    <div key={view} className={view === 'backups' ? 'hidden' : 'motion-fade'}>
                    {view === 'commits' && (
                        <CommitsView
                            commits={shown}
                            history={commits}
                            problems={problems}
                            edits={edits}
                            disabled={running}
                            fullName={repo.full_name}
                            selectedShas={selectedShas}
                            onToggleSelect={toggleSelect}
                            onSelectShas={setSelectedShas}
                            onEdit={edit}
                            onEditDate={editDate}
                            onEditAuthor={editAuthor}
                            onSquash={squash}
                        />
                    )}

                    {view === 'review' && (
                        <ReviewView
                            commits={commits}
                            edits={edits}
                            branch={audit.branch}
                            losingVerified={losingVerified}
                            canRefreshContributors={canRefreshContributors}
                            refreshesContributors={refreshesContributors}
                            onRefreshChange={setRefreshChoice}
                            busy={busy}
                            publicRepo={!repo.private}
                            onPush={apply}
                            onDownload={download}
                            onBack={backToCommits}
                        />
                    )}

                    {view === 'job' && (
                        <JobView
                            event={event}
                            downloads={downloads}
                            stale={staleContributors}
                            branch={audit.branch}
                            fullName={repo.full_name}
                            running={running}
                            job={job}
                            timeline={timeline}
                            onRetry={retry}
                            onReload={reloadHistory}
                            onUndoPush={undoPush}
                            onDismissEvent={dismissEvent}
                            onDismissStale={dismissStale}
                            onBack={leaveJob}
                        />
                    )}
                    </div>

                    {/* Stays mounted while hidden: a restore streams its progress into this
                        view, and unmounting it on a view switch would drop that stream. */}
                    <div className={view === 'backups' ? 'flex flex-col gap-6 motion-fade' : 'hidden'}>
                        <BackupsView
                            openRef={backupToUndo}
                            repo={repo}
                            branch={audit.branch ?? undefined}
                            refreshKey={restoreKey}
                            disabled={pushing}
                            stagedCount={editedCount}
                            historyShas={historyShas}
                            onRunningChange={setRestoring}
                            onRestored={restored}
                            onCountChange={setBackupCount}
                        />
                    </div>
                </div>
            </div>

            <Dock
                show={dockShown}
                count={editedCount}
                disabled={busy}
                onDownload={download}
                onReview={reviewEdits}
            />

            {toast && canUndo && (
                <Toast
                    message={toast}
                    actionLabel="Undo"
                    actionHint="Ctrl Z"
                    onAction={undoLast}
                    onDismiss={dismissToast}
                    className={cn('md:left-[232px]', dockShown ? 'bottom-[88px]' : 'bottom-6')}
                />
            )}
        </div>
    );
}
