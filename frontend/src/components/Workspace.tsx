import { useCallback, useEffect, useRef, useState } from 'react';
import {
    apiError,
    fetchAudit,
    startRewrite,
    type Audit,
    type Downloads,
    type Edit,
    type Edits,
    type Repo,
} from '../lib/github';
import { afterPush, describeJob, watchJob, type JobEvent, type StaleContributors } from '../lib/jobs';
import { removesAiCoAuthors } from '../lib/trailers';
import { mergeEdit } from '../lib/edits';
import { AuditCards } from './AuditCards';
import { CommitList } from './CommitList';
import { BulkToolbar } from './BulkToolbar';
import { PortfolioPrep } from './PortfolioPrep';
import { Heatmap } from './Heatmap';
import { ReviewPane } from './ReviewPane';
import { RestorePanel } from './RestorePanel';
import { Button } from './ui/button';
import { buttonClasses } from './ui/button-classes';
import { Modal } from './ui/modal';
import { Input } from './ui/input';

const STEPS = ['Audit', 'Fix', 'Review', 'Push'];

type Tab = 'commits' | 'restore';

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
    const [selected, setSelected] = useState<string | null>(null);
    const [edits, setEdits] = useState<Edits>({});
    const [event, setEvent] = useState<JobEvent | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [confirmText, setConfirmText] = useState('');
    const [downloads, setDownloads] = useState<Downloads | null>(null);
    const [restoreKey, setRestoreKey] = useState(0);
    const [activeTab, setActiveTab] = useState<Tab>('commits');
    const [showDiffModal, setShowDiffModal] = useState(false);
    const [mobileAuditOpen, setMobileAuditOpen] = useState(false);
    const [selectedShas, setSelectedShas] = useState<Set<string>>(new Set());
    const [showGraph, setShowGraph] = useState(false);
    // Set when a finished job took AI co-authors off commits. GitHub's contributors
    // list is cached and keeps showing them until the default branch is renamed, so
    // the user needs telling, or the removal looks like it failed. 'download' means
    // the rewrite has not reached GitHub yet.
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

    const commits = audit?.commits ?? [];
    const finding = audit?.findings.find((f) => f.id === selected) ?? null;
    // Every commit from the oldest edited one up to the tip gets a new sha, edited or
    // not, and a new commit has no signature. Count the Verified badges that costs.
    const oldestEdited = commits.findLastIndex((commit) => commit.sha in edits);
    const rewritten = oldestEdited + 1;
    const losingVerified = commits.slice(0, oldestEdited + 1).filter((commit) => commit.verified).length;
    // GitHub builds the contributors list from the default branch only, so that is the
    // one branch the post-push rename round trip runs on.
    const refreshesContributors =
        audit?.branch === repo.default_branch && removesAiCoAuthors(commits, edits);

    const issueCount = audit?.findings.reduce((sum, f) => sum + f.count, 0) ?? 0;
    // The step indicator follows the work: fixing until something is staged, then
    // reviewing, then pushing once the confirm dialog is open or a push is running.
    const step = confirming || pushing ? 3 : editedCount > 0 ? 2 : 1;

    const shown = finding ? commits.filter((commit) => finding.shas.includes(commit.sha)) : commits;

    const load = useCallback(() => {
        setError(null);
        const show = (next: Audit | null) => {
            latestAudit.current = next;
            setAudit(next);
        };

        show(null);
        fetchAudit(repo.full_name)
            .then(show)
            .catch((err) => setError(apiError(err)));
    }, [repo.full_name]);

    useEffect(load, [load]);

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

    // Staged edits live only in memory, so a reload loses them just like a running job.
    const unsaved = running || editedCount > 0;
    useEffect(() => {
        if (!unsaved) return;
        const warn = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [unsaved]);

    useEffect(() => () => close.current?.(), []);

    function update(sha: string, patch: Edit) {
        // Read through the ref: a suggestion can land after a push or restore replaced
        // the history its caller saw, and an edit for a vanished sha blocks every push.
        const history = latestAudit.current?.commits;
        if (!history?.some((c) => c.sha === sha)) return;

        setDownloads(null);
        // A finished job's banner describes the old edits, so a new edit retires it.
        setEvent((current) => (current?.type === 'progress' ? current : null));
        setEdits((current) => mergeEdit(current, latestAudit.current?.commits, sha, patch));
    }

    const edit = (sha: string, message: string) => update(sha, { message });
    const editDate = (sha: string, authorDate: string) => update(sha, { authorDate });
    const editAuthor = (sha: string, authorName: string, authorEmail: string) =>
        update(sha, { authorName, authorEmail });

    function toggleSelect(sha: string) {
        setSelectedShas((prev) => {
            const next = new Set(prev);
            if (next.has(sha)) next.delete(sha);
            else next.add(sha);
            return next;
        });
    }

    // A finding filter hides commits, so drop any selection it hides. Otherwise the
    // "N selected" count and bulk nudges include commits the user can't see.
    function selectFinding(id: string | null) {
        setSelected(id);
        const next = audit?.findings.find((f) => f.id === id);
        if (!next) return;
        setSelectedShas((prev) => new Set([...prev].filter((sha) => next.shas.includes(sha))));
    }

    const allSelected = shown.length > 0 && shown.every((c) => selectedShas.has(c.sha));
    const toggleSelectAll = () =>
        setSelectedShas(allSelected ? new Set() : new Set(shown.map((c) => c.sha)));

    async function apply() {
        if (!audit?.branch) return;

        setConfirming(false);
        setDownloads(null);
        setEvent({ type: 'progress', phase: 'cloning' });

        // Read now: the edits are cleared by the time the job reports done.
        const stripsAi = removesAiCoAuthors(audit.commits, edits);

        try {
            const job = await startRewrite(repo.full_name, {
                branch: audit.branch,
                edits,
                refreshContributors: refreshesContributors,
            });

            close.current = watchJob(job.streamUrl, (next) => {
                setEvent(next);

                if (next.type === 'done') {
                    if (stripsAi) setStaleContributors(afterPush(next.contributors));
                    setEdits({});
                    setSelectedShas(new Set());
                    setRestoreKey((key) => key + 1);
                    load();
                }
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    }

    // A restore rewrote the branch, so the loaded commits and any staged edits point at
    // history that no longer exists. Start over from the restored branch.
    function restored(done: JobEvent) {
        setRestoring(false);
        setEdits({});
        setSelectedShas(new Set());
        setSelected(null);
        setDownloads(null);
        // The restored history has its co-authors back, so the rename advice is moot.
        setStaleContributors(null);
        setEvent(done);
        load();
    }

    async function download() {
        if (!audit?.branch) return;

        setDownloads(null);
        setEvent({ type: 'progress', phase: 'cloning' });

        const stripsAi = removesAiCoAuthors(audit.commits, edits);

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
                if (stripsAi) setStaleContributors((current) => current ?? { kind: 'download' });
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    }

    if (error) {
        return (
            <div className="w-full max-w-4xl mx-auto py-12 px-4 text-center flex flex-col items-center gap-3">
                <span className="font-mono text-xs font-bold text-danger">[error]</span>
                <p className="text-sm font-medium text-danger">{error}</p>
                <Button variant="outline" size="sm" onClick={load}>
                    Try again
                </Button>
            </div>
        );
    }

    if (!audit) {
        return (
            <div className="w-full max-w-4xl mx-auto py-24 px-4 text-center flex flex-col items-center justify-center gap-3">
                <span className="text-sm font-mono animate-pulse text-mute">
                    [ auditing commit history... ]
                </span>
            </div>
        );
    }

    return (
        <div className="w-full max-w-[1240px] mx-auto flex flex-col gap-5 pb-32">
            {/* Modal for full review diff */}
            <Modal
                open={showDiffModal}
                onClose={() => setShowDiffModal(false)}
                maxWidth="4xl"
                title="Review Staged Changes"
                description="Inspect the rewritten commit history before applying or downloading."
            >
                <ReviewPane commits={audit.commits} edits={edits} />
            </Modal>

            <Modal
                open={confirming}
                onClose={() => setConfirming(false)}
                maxWidth="lg"
                title={`Force-push ${audit.branch}?`}
                description={`This rewrites ${rewritten} ${rewritten === 1 ? 'commit' : 'commits'} on GitHub. Anyone who pulled ${audit.branch} will need to reset.`}
            >
                <div className="flex flex-col gap-4">
                    <dl className="rounded-[10px] border border-line font-mono text-[13px]">
                        <div className="flex justify-between gap-4 border-b border-line px-3.5 py-3">
                            <dt className="text-mute">staged edits</dt>
                            <dd className="text-right">{editedCount}</dd>
                        </div>
                        <div className="flex justify-between gap-4 border-b border-line px-3.5 py-3">
                            <dt className="text-mute">commits rewritten</dt>
                            <dd className="text-right">
                                {rewritten} of {audit.commits.length}
                            </dd>
                        </div>
                        <div className="flex justify-between gap-4 px-3.5 py-3">
                            <dt className="text-mute">restore point</dt>
                            <dd className="text-right text-accent-text">saved in the same push</dd>
                        </div>
                        {refreshesContributors && (
                            <div className="flex justify-between gap-4 border-t border-line px-3.5 py-3">
                                <dt className="text-mute">contributors list</dt>
                                <dd className="text-right">rebuilt after push</dd>
                            </div>
                        )}
                    </dl>
                    {refreshesContributors && (
                        <p className="text-[13px] leading-relaxed text-mute">
                            GitHub only rebuilds the contributors list when the default branch is renamed. After the
                            push, GitReady renames <span className="font-mono text-fg">{audit.branch}</span> and
                            straight back, so the AI co-authors drop off. Open pull requests and branch rules follow
                            the branch both ways.
                        </p>
                    )}
                    {losingVerified > 0 && (
                        <p className="rounded-lg bg-warn/10 px-3 py-2.5 text-[13px] leading-relaxed text-warn">
                            {losingVerified} {losingVerified === 1 ? 'commit loses its' : 'commits lose their'} Verified
                            badge. Only your own key can sign a rewritten commit, so download the rewrite instead if
                            you want to sign it and push it yourself.
                        </p>
                    )}
                    <label className="flex flex-col gap-2 text-[13px] text-mute">
                        <span>
                            Type <b className="font-mono font-medium text-fg">{audit.branch}</b> to confirm
                        </span>
                        <Input
                            isMono
                            value={confirmText}
                            onChange={(e) => setConfirmText(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && confirmText === audit.branch) apply();
                            }}
                            autoComplete="off"
                            spellCheck={false}
                            data-autofocus
                            aria-label={`Type ${audit.branch} to confirm`}
                        />
                    </label>
                    <div className="flex items-center justify-end gap-2 pt-1">
                        <Button variant="secondary" size="sm" onClick={() => setConfirming(false)}>
                            Cancel
                        </Button>
                        <Button
                            variant="destructive"
                            size="sm"
                            onClick={apply}
                            disabled={confirmText !== audit.branch}
                        >
                            Force-push {audit.branch}
                        </Button>
                    </div>
                </div>
            </Modal>

            <div className="flex flex-col gap-5 pt-6 sm:pt-8 lg:flex-row lg:items-end lg:justify-between">
                <div className="flex min-w-0 flex-col gap-2">
                    <h1 className="font-display-heading text-[30px] sm:text-[36px]">
                        {issueCount > 0
                            ? `${issueCount} ${issueCount === 1 ? 'thing' : 'things'} to clean up`
                            : 'This history reads well'}
                    </h1>
                    <p className="flex items-center gap-2 text-[13px] text-mute">
                        <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-xs">{audit.branch}</span>
                        <span>{audit.commits.length} commits</span>
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <ol aria-label="Progress" className="flex gap-1 rounded-[10px] border border-line bg-surface p-1 text-[13px]">
                        {STEPS.map((label, i) => {
                            const done = i < step;
                            const current = i === step;
                            return (
                                <li
                                    key={label}
                                    aria-current={current ? 'step' : undefined}
                                    className={`rounded-[7px] px-3 py-1.5 ${
                                        current
                                            ? 'bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--accent-line)]'
                                            : done
                                              ? 'text-accent-text'
                                              : 'text-mute'
                                    }`}
                                >
                                    {done ? '✓' : i + 1} {label}
                                </li>
                            );
                        })}
                    </ol>
                <div className="max-w-full overflow-x-auto no-scrollbar">
                    <div className="inline-flex rounded-[10px] p-1 bg-surface border border-line text-[13px] font-medium" role="group" aria-label="View">
                        <button
                            type="button"
                            onClick={() => setActiveTab('commits')}
                            aria-pressed={activeTab === 'commits'}
                            className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-[7px] transition-all cursor-pointer ${
                                activeTab === 'commits'
                                    ? 'bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--line-strong)]'
                                    : 'text-mute hover:text-fg'
                            }`}
                        >
                            <span>Commits ({audit.commits.length})</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('restore')}
                            aria-pressed={activeTab === 'restore'}
                            className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-[7px] transition-all cursor-pointer ${
                                activeTab === 'restore'
                                    ? 'bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--line-strong)]'
                                    : 'text-mute hover:text-fg'
                            }`}
                        >
                            <span>Backups</span>
                        </button>
                    </div>
                </div>
            </div>
            </div>

            {/* Active Job Progress Banner */}
            {event && (
                <div
                    className={`p-4 rounded-lg border flex items-center gap-3 text-xs ${
                        event.type === 'failed'
                            ? 'bg-danger/10 border-danger/30 text-danger'
                            : 'bg-surface-2 border-line text-fg'
                    }`}
                >
                    <span className="font-mono font-bold text-xs">
                        {pushing ? '[working]' : event.type === 'done' || event.type === 'noop' ? '[done]' : '[error]'}
                    </span>
                    <span className="font-medium">{describeJob(event)}</span>
                    {!pushing && (
                        <button
                            type="button"
                            onClick={() => setEvent(null)}
                            className="ml-auto text-faint hover:text-fg cursor-pointer"
                            aria-label="Dismiss"
                        >
                            ✕
                        </button>
                    )}
                </div>
            )}

            {/* Contributors cache notice */}
            {staleContributors && !running && (
                <div className="p-4 rounded-lg border border-warn/30 bg-warn/5 flex flex-col sm:flex-row items-start justify-between gap-3 text-xs">
                    <div className="flex flex-col gap-1">
                        {staleContributors.kind === 'stuck' ? (
                            <>
                                <p className="font-semibold text-danger">
                                    Your default branch needs its name back
                                </p>
                                <p className="text-mute leading-relaxed">
                                    The push went through. To rebuild the contributors list, GitReady renamed{' '}
                                    <span className="font-mono font-semibold text-fg">{audit.branch}</span> to{' '}
                                    <span className="font-mono font-semibold text-fg">{staleContributors.branch}</span>,
                                    but GitHub refused to rename it back. Rename it to{' '}
                                    <span className="font-mono font-semibold text-fg">{audit.branch}</span> on
                                    GitHub now. That rename also finishes clearing the list.
                                </p>
                            </>
                        ) : (
                            <>
                                <p className="font-semibold text-fg">
                                    One more step to clear the contributors list
                                </p>
                                <p className="text-mute leading-relaxed">
                                    {staleContributors.kind === 'download'
                                        ? 'Once you push this history, GitHub will still show the AI co-authors, because it caches the contributors list.'
                                        : 'The AI co-authors are gone from your commits, but GitHub caches the contributors list and still shows them.'}{' '}
                                    {staleContributors.kind === 'forbidden' &&
                                        'GitReady could not rename the branch for you, because renaming the default branch takes admin rights on the repo. '}
                                    The list only rebuilds when the default branch is renamed. Rename{' '}
                                    <span className="font-mono font-semibold text-fg">{audit.branch}</span>{' '}
                                    to anything else, then rename it straight back.
                                </p>
                            </>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <a
                            href={`https://github.com/${repo.full_name}/branches`}
                            target="_blank"
                            rel="noreferrer"
                            className={buttonClasses({ variant: 'secondary', size: 'sm', className: 'gap-1 text-xs' })}
                        >
                            Open branches on GitHub
                        </a>
                        <button
                            type="button"
                            onClick={() => setStaleContributors(null)}
                            className="text-faint hover:text-fg cursor-pointer"
                            aria-label="Dismiss"
                        >
                            ✕
                        </button>
                    </div>
                </div>
            )}

            {/* Downloads Notification Box */}
            {downloads && !running && (
                <div className="p-4 rounded-lg border border-accent-text/30 bg-accent-text/[0.04] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                    <div>
                        <p className="font-semibold text-fg">
                            Rewritten History Ready for Download
                        </p>
                        <p className="text-mute">
                            GitHub was untouched. You can test and push this bundle locally.
                        </p>
                    </div>

                    {/* The files live on the worker's origin, where a browser ignores the
                        download attribute. A new tab keeps the attempt from navigating
                        this page, which would fire the unsaved-edits prompt. */}
                    <div className="flex items-center gap-2 shrink-0">
                        <a
                            href={downloads.zip}
                            target="_blank"
                            rel="noopener"
                            className={buttonClasses({ variant: 'secondary', size: 'sm', className: 'gap-1 text-xs' })}
                        >
                            Download .zip
                        </a>
                        <a
                            href={downloads.bundle}
                            target="_blank"
                            rel="noopener"
                            className={buttonClasses({ variant: 'outline', size: 'sm', className: 'gap-1 text-xs' })}
                        >
                            .bundle
                        </a>
                    </div>
                </div>
            )}

            {/* Tab 1: Commits & Audit — commits are the primary content, so they lead
                and take the wide column; the audit summary rides alongside as a sticky
                sidebar on desktop instead of pushing the commit log down the page. There's
                no room for a sidebar on mobile, and stacking it below 12 commits just
                buries it again — so mobile gets a collapsed summary right under the tabs
                instead: one line, tap to expand, doesn't push the commit log down. */}
            {activeTab === 'commits' && (
                <div className="flex flex-col gap-4 animate-in fade-in duration-150">
                    <div className="lg:hidden flex flex-col gap-3">
                        <button
                            type="button"
                            onClick={() => setMobileAuditOpen((open) => !open)}
                            aria-expanded={mobileAuditOpen}
                            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-line bg-surface cursor-pointer"
                        >
                            <span className="flex items-center gap-2 text-xs">
                                <span className="font-semibold text-fg">Review & fix</span>
                                {audit.findings.length > 0 ? (
                                    <span className="text-warn font-medium">
                                        {audit.findings.reduce((sum, f) => sum + f.count, 0)} issues
                                    </span>
                                ) : (
                                    <span className="text-accent-text font-medium">clean</span>
                                )}
                            </span>
                            <span className="text-[11px] text-faint">
                                {mobileAuditOpen ? 'hide ▲' : 'review ▼'}
                            </span>
                        </button>

                        {mobileAuditOpen && (
                            <div className="flex flex-col gap-4">
                                <AuditCards
                                    findings={audit.findings}
                                    window={audit.window}
                                    selected={selected}
                                    onSelect={selectFinding}
                                />

                                <PortfolioPrep
                                    audit={audit}
                                    edits={edits}
                                    fullName={repo.full_name}
                                    onEditMessage={edit}
                                    onRunningChange={setSuggesting}
                                    disabled={running}
                                />
                            </div>
                        )}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] xl:grid-cols-[1fr_360px] gap-6 items-start">
                        <div className="flex flex-col gap-2 min-w-0">
                            <div className="flex h-5 items-center justify-between">
                                <h2 className="section-eyebrow text-mute">
                                    Commit log
                                    {finding && (
                                        <span className="ml-1.5 font-normal normal-case tracking-normal text-faint">
                                            · {finding.title}
                                        </span>
                                    )}
                                </h2>
                                <div className="flex items-center gap-3">
                                    {shown.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={toggleSelectAll}
                                            className="text-xs text-faint hover:text-fg cursor-pointer"
                                        >
                                            {allSelected ? 'Clear' : 'Select all'}
                                        </button>
                                    )}
                                    <span className="text-xs tabular-nums text-faint">
                                        {shown.length} {shown.length === 1 ? 'commit' : 'commits'}
                                    </span>
                                </div>
                            </div>

                            {/* Bulk date and author controls surface only when commits are
                                selected — a contextual toolbar instead of a permanent block in the rail. */}
                            {selectedShas.size > 0 && (
                                <BulkToolbar
                                    commits={audit.commits}
                                    edits={edits}
                                    onEditDate={editDate}
                                    onEditAuthor={editAuthor}
                                    disabled={running}
                                    selectedShas={selectedShas}
                                    onSelectShas={setSelectedShas}
                                />
                            )}

                            <CommitList
                                commits={shown}
                                history={audit.commits}
                                edits={edits}
                                onEdit={edit}
                                onEditDate={editDate}
                                onEditAuthor={editAuthor}
                                onSquash={(sha, squash) => update(sha, { squash })}
                                disabled={running}
                                fullName={repo.full_name}
                                selectedShas={selectedShas}
                                onToggleSelect={toggleSelect}
                            />
                        </div>

                        <aside aria-label="Findings and quick fixes" className="hidden lg:flex lg:flex-col gap-6 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-96px)] lg:overflow-y-auto rounded-xl border border-line bg-surface p-5">
                            <AuditCards
                                findings={audit.findings}
                                window={audit.window}
                                selected={selected}
                                onSelect={selectFinding}
                            />

                            <div className="flex flex-col gap-2">
                                <div className="flex h-5 items-center justify-between">
                                    <h2 className="section-eyebrow text-mute">
                                        Quick fixes
                                    </h2>
                                </div>

                                <PortfolioPrep
                                    audit={audit}
                                    edits={edits}
                                    fullName={repo.full_name}
                                    onEditMessage={edit}
                                    onRunningChange={setSuggesting}
                                    disabled={running}
                                />
                            </div>
                        </aside>
                    </div>

                    {/* Contribution graph is a wide, occasional-use preview — full width and
                        collapsed by default so it never crowds the working columns. */}
                    <div className="border-t border-line pt-4">
                        <button
                            type="button"
                            onClick={() => setShowGraph((open) => !open)}
                            aria-expanded={showGraph}
                            className="flex items-center gap-2 text-xs font-medium text-mute hover:text-fg cursor-pointer"
                        >
                            <span>{showGraph ? '▾' : '▸'}</span>
                            <span>Contribution preview</span>
                        </button>

                        {showGraph && (
                            <div className="mt-4 animate-in fade-in duration-150">
                                <Heatmap commits={audit.commits} edits={edits} />
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Tab 2: Restore Points */}
            {/* Stays mounted while hidden: a restore streams its progress into this
                panel, and unmounting it on a tab switch would drop that stream. */}
            <div
                className={
                    activeTab === 'restore' ? 'flex flex-col gap-6 animate-in fade-in duration-150' : 'hidden'
                }
            >
                <RestorePanel
                    repo={repo}
                    refreshKey={restoreKey}
                    disabled={pushing}
                    stagedCount={editedCount}
                    onRunningChange={setRestoring}
                    onRestored={restored}
                />
            </div>

            {editedCount > 0 && (
                <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-3 sm:bottom-6">
                    <div
                        role="region"
                        aria-label="Staged edits"
                        className="flex w-full max-w-2xl flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line-strong bg-surface px-4 py-3 shadow-[var(--shadow)]"
                    >
                        <span className="text-[13px] text-mute">
                            <b className="font-semibold text-fg tabular-nums">
                                {editedCount} {editedCount === 1 ? 'edit' : 'edits'}
                            </b>{' '}
                            staged
                        </span>
                        <div className="ml-auto flex flex-wrap items-center gap-2">
                            <Button variant="ghost" size="sm" onClick={() => setShowDiffModal(true)}>
                                Review diff
                            </Button>
                            <Button variant="secondary" size="sm" disabled={running || suggesting} onClick={download}>
                                Download instead
                            </Button>
                            <Button
                                size="sm"
                                disabled={running || suggesting}
                                onClick={() => {
                                    setConfirmText('');
                                    setConfirming(true);
                                }}
                            >
                                Push to GitHub →
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
