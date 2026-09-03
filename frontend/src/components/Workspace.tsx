import { useCallback, useEffect, useRef, useState } from 'react';
import { apiError, fetchAudit, startRewrite, type Audit, type Edits, type Repo } from '../lib/github';
import { describeJob, watchJob, type JobEvent } from '../lib/jobs';
import { AuditCards } from './AuditCards';
import { CommitList } from './CommitList';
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
    const [restoreKey, setRestoreKey] = useState(0);
    const close = useRef<(() => void) | null>(null);

    const running = event?.type === 'progress';
    const editedCount = Object.keys(edits).length;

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
    }, [repo.full_name]);

    useEffect(() => {
        if (!running) return;

        const warn = (e: BeforeUnloadEvent) => e.preventDefault();

        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [running]);

    useEffect(() => () => close.current?.(), []);

    function edit(sha: string, message: string) {
        setEdits((current) => {
            const next = { ...current };
            const original = audit?.commits.find((c) => c.sha === sha)?.commit.message;

            // Typed back to the original, so there is no edit any more. Leaving one
            // here would rebuild every commit above it for no change at all.
            if (message === original) delete next[sha];
            else next[sha] = { message };

            return next;
        });
    }

    async function apply() {
        if (!audit?.branch) return;

        setConfirming(false);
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

    const finding = audit.findings.find((f) => f.id === selected);
    const shown = finding
        ? audit.commits.filter((commit) => finding.shas.includes(commit.sha))
        : audit.commits;

    return (
        <div className="w-full max-w-3xl flex flex-col gap-8">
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

                <CommitList commits={shown} edits={edits} onEdit={edit} disabled={running} />
            </div>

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
                    <button
                        type="button"
                        disabled={editedCount === 0 || running}
                        onClick={() => setConfirming(true)}
                        className="self-start px-4 py-2 rounded bg-black text-white hover:bg-gray-800 disabled:opacity-40"
                    >
                        Apply {editedCount || ''} {editedCount === 1 ? 'edit' : 'edits'}
                    </button>
                )}
            </div>

            <RestorePanel repo={repo} refreshKey={restoreKey} />
        </div>
    );
}
