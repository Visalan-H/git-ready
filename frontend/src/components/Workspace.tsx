import { useCallback, useEffect, useRef, useState } from 'react';
import { apiError, fetchAudit, startRewrite, type Audit, type Downloads, type Edit, type Edits, type Repo } from '../lib/github';
import { describeJob, watchJob, type JobEvent } from '../lib/jobs';
import { useKeyboardMap } from '../hooks/useKeyboardMap';
import { AuditCards } from './AuditCards';
import { CommitList, type CommitListHandle } from './CommitList';
import { KeyboardHelp } from './KeyboardHelp';
import { Timeline } from './Timeline';
import { AuthorPanel } from './AuthorPanel';
import { PortfolioPrep } from './PortfolioPrep';
import { Heatmap } from './Heatmap';
import { ReviewPane } from './ReviewPane';
import { RestorePanel } from './RestorePanel';

/**
 * One repository, end to end: what is wrong with it, the edits, the review, the
 * force-push, and the way back.
 *
 * The restore panel sits on the same screen rather than behind a menu. Undo is a
 * feature of this app, so it is visible before the user needs it, not after.
 */
export function Workspace({ repo }: { repo: Repo }) {
    const [audit, setAudit] = useState<Audit | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [edits, setEdits] = useState<Edits>({});
    const [event, setEvent] = useState<JobEvent | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [downloads, setDownloads] = useState<Downloads | null>(null);
    const [restoreKey, setRestoreKey] = useState(0);
    const close = useRef<(() => void) | null>(null);
    const commitList = useRef<CommitListHandle>(null);

    const running = event?.type === 'progress';
    const editedCount = Object.keys(edits).length;

    // Computed ahead of the loading/error early returns below so the shape stays stable
    // for useKeyboardMap, which (like every hook) can't be called conditionally.
    const commits = audit?.commits ?? [];
    const finding = audit?.findings.find((f) => f.id === selected) ?? null;
    const shown = finding ? commits.filter((commit) => finding.shas.includes(commit.sha)) : commits;

    const { focusedSha, showHelp, setShowHelp } = useKeyboardMap({
        commits: shown,
        disabled: running,
        onFocusMessage: (sha) => commitList.current?.focusMessage(sha),
        onSuggest: (sha) => commitList.current?.suggest(sha),
    });

    const load = useCallback(() => {
        setError(null);
        setAudit(null);
        fetchAudit(repo.full_name)
            .then(setAudit)
            .catch((err) => setError(apiError(err)));
    }, [repo.full_name]);

    useEffect(load, [load]);

    // Reset when the repo changes: edits are keyed by SHA and mean nothing elsewhere.
    useEffect(() => {
        setEdits({});
        setSelected(null);
        setEvent(null);
        setDownloads(null);
    }, [repo.full_name]);

    useEffect(() => {
        if (!running) return;

        const warn = (e: BeforeUnloadEvent) => e.preventDefault();

        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [running]);

    useEffect(() => () => close.current?.(), []);

    // Message and date edits are independent fields on one commit, so they merge rather
    // than overwrite: dragging a date must not wipe a rewritten message, or the reverse.
    // A field that matches the original is dropped, and a commit with no fields left is
    // dropped entirely, because an edit at depth N rebuilds every commit above it and a
    // no-op edit deep in the history would rewrite the whole log for nothing.
    function update(sha: string, patch: Edit) {
        // A download link reflects the edit set at generation time, so any new edit makes it stale.
        setDownloads(null);
        setEdits((current) => {
            const commit = audit?.commits.find((c) => c.sha === sha);
            const merged: Edit = { ...current[sha], ...patch };

            if (merged.message === commit?.commit.message) delete merged.message;
            if (merged.authorDate === commit?.commit.author.date) delete merged.authorDate;
            if (merged.authorName === commit?.commit.author.name) delete merged.authorName;
            if (merged.authorEmail === commit?.commit.author.email) delete merged.authorEmail;
            // squash is a flag, not a value edit: false means "not folded", same as absent, so
            // drop it rather than leaving {squash:false} to widen the rewrite scope for nothing.
            if (!merged.squash) delete merged.squash;

            const next = { ...current };
            if (Object.keys(merged).length === 0) delete next[sha];
            else next[sha] = merged;

            return next;
        });
    }

    const edit = (sha: string, message: string) => update(sha, { message });
    const editDate = (sha: string, authorDate: string) => update(sha, { authorDate });
    const editAuthor = (sha: string, authorName: string, authorEmail: string) =>
        update(sha, { authorName, authorEmail });

    async function apply() {
        if (!audit?.branch) return;

        setConfirming(false);
        setDownloads(null);
        setEvent({ type: 'progress', phase: 'cloning' });

        try {
            const job = await startRewrite(repo.full_name, { branch: audit.branch, edits });

            close.current = watchJob(job.streamUrl, (next) => {
                setEvent(next);

                if (next.type === 'done') {
                    // The SHAs in `edits` no longer exist, and a new restore point does.
                    setEdits({});
                    setRestoreKey((key) => key + 1);
                    load();
                }
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    }

    // The same rewrite, packaged for download instead of pushed. GitHub is untouched, so
    // the edits and the audit stay put, and the links the response carried are revealed
    // once the files exist on the worker.
    async function download() {
        if (!audit?.branch) return;

        setDownloads(null);
        setEvent({ type: 'progress', phase: 'cloning' });

        try {
            const job = await startRewrite(repo.full_name, {
                branch: audit.branch,
                edits,
                output: 'download',
            });

            close.current = watchJob(job.streamUrl, (next) => {
                setEvent(next);
                if (next.type === 'done' && job.downloads) setDownloads(job.downloads);
            });
        } catch (err) {
            setEvent({ type: 'failed', message: apiError(err) });
        }
    }

    if (error) {
        return (
            <div className="w-full max-w-3xl text-center">
                <p className="text-red-600">{error}</p>
                <button type="button" onClick={load} className="text-sm text-gray-500 underline">
                    Try again
                </button>
            </div>
        );
    }

    if (!audit) return <p className="text-gray-500">Reading the last commits...</p>;

    return (
        <div className="w-full max-w-3xl flex flex-col gap-8">
            <KeyboardHelp open={showHelp} onClose={() => setShowHelp(false)} />

            <AuditCards
                findings={audit.findings}
                window={audit.window}
                selected={selected}
                onSelect={setSelected}
            />

            <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between">
                    <h2 className="font-medium text-gray-900">
                        {audit.branch}
                        {finding && (
                            <span className="text-gray-500 font-normal"> · {finding.title}</span>
                        )}
                    </h2>
                    <span className="text-sm text-gray-500">
                        {editedCount === 0
                            ? 'Edit any message below'
                            : `${editedCount} edited`}
                    </span>
                </div>

                <CommitList
                    ref={commitList}
                    commits={shown}
                    edits={edits}
                    onEdit={edit}
                    onSquash={(sha, squash) => update(sha, { squash })}
                    disabled={running}
                    fullName={repo.full_name}
                    focusedSha={focusedSha}
                />
            </div>

            <Timeline
                commits={audit.commits}
                edits={edits}
                onEditDate={editDate}
                disabled={running}
            />

            <AuthorPanel
                commits={audit.commits}
                edits={edits}
                onEditAuthor={editAuthor}
                disabled={running}
            />

            <PortfolioPrep
                audit={audit}
                edits={edits}
                fullName={repo.full_name}
                onEditAuthor={editAuthor}
                onEditMessage={edit}
                disabled={running}
            />

            <Heatmap commits={audit.commits} edits={edits} />

            <ReviewPane commits={audit.commits} edits={edits} />

            <div className="flex flex-col gap-2">
                {event && (
                    <p className={event.type === 'failed' ? 'text-red-600' : 'text-gray-700'}>
                        {describeJob(event)}
                    </p>
                )}

                {confirming ? (
                    <div className="flex flex-col gap-2">
                        <p className="text-sm text-gray-600">
                            This force-pushes {audit.branch}. A restore point is cut in the same
                            push, so you can put it back. Anyone who already cloned this repo
                            keeps the old commits.
                        </p>
                        <div className="flex items-center gap-3">
                            <button
                                type="button"
                                onClick={apply}
                                className="px-4 py-2 rounded bg-red-600 text-white hover:bg-red-700"
                            >
                                Rewrite {editedCount} and force-push
                            </button>
                            <button
                                type="button"
                                onClick={() => setConfirming(false)}
                                className="text-sm text-gray-500 underline"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            disabled={editedCount === 0 || running}
                            onClick={() => setConfirming(true)}
                            className="self-start px-4 py-2 rounded bg-black text-white hover:bg-gray-800 disabled:opacity-40"
                        >
                            Apply {editedCount || ''} {editedCount === 1 ? 'edit' : 'edits'}
                        </button>
                        <button
                            type="button"
                            disabled={editedCount === 0 || running}
                            onClick={download}
                            className="text-sm text-gray-600 underline disabled:opacity-40 disabled:no-underline"
                        >
                            Download the fixed history instead
                        </button>
                    </div>
                )}

                {downloads && !running && (
                    <div className="flex flex-col gap-1 rounded border border-gray-200 bg-gray-50 p-3 text-sm">
                        <p className="text-gray-600">
                            Your rewritten history, ready to push yourself. Nothing was sent to
                            GitHub.
                        </p>
                        <div className="flex flex-wrap gap-4">
                            <a href={downloads.zip} className="text-gray-900 underline">
                                Download .zip
                            </a>
                            <a href={downloads.bundle} className="text-gray-900 underline">
                                Download .bundle (advanced)
                            </a>
                        </div>
                        <p className="text-gray-400">
                            The zip includes a README with the exact commands to push it when you
                            are ready.
                        </p>
                    </div>
                )}
            </div>

            <RestorePanel repo={repo} refreshKey={restoreKey} />
        </div>
    );
}
