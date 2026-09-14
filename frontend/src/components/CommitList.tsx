import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { apiError, fetchCommitPatch, suggestMessage, type Commit, type Edits, type Patch } from '../lib/github';

function subject(message: string) {
    return message.split('\n')[0];
}

/**
 * The survivor sha for every commit in `commits` (newest first), given the current
 * squash flags. A commit that is not squash:true survives into itself and opens a new
 * run; a squash:true commit inherits the nearest newer non-squash commit's survivor,
 * which is exactly "fold into the first non-squash commit above the run" applied one
 * commit at a time.
 */
function survivorMap(commits: Commit[], edits: Edits): Map<string, string> {
    const survivors = new Map<string, string>();
    let current: string | null = null;

    for (const commit of commits) {
        if (edits[commit.sha]?.squash) {
            // The newest commit can never be squash:true (nothing above it), so
            // `current` is already set by the time this branch can run.
            if (current) survivors.set(commit.sha, current);
        } else {
            current = commit.sha;
            survivors.set(commit.sha, commit.sha);
        }
    }

    return survivors;
}

/** Every commit sha folded into `survivorSha`, oldest run member last, survivor excluded. */
function runMembers(commits: Commit[], survivors: Map<string, string>, survivorSha: string) {
    return commits.filter((c) => c.sha !== survivorSha && survivors.get(c.sha) === survivorSha);
}

/** Per-commit state for the suggest flow, keyed by sha. Lives outside `edits` because it is
 * UI state about a request, not a pending change to apply. */
type Pending = 'loading' | { error: string } | { patch: Patch | 'unavailable'; source: 'diff' | 'filenames' };

/** What the keyboard map reaches in from Workspace: put a commit's message field in
 * focus, or fire its Suggest button, without the mouse. */
export interface CommitListHandle {
    focusMessage: (sha: string) => void;
    suggest: (sha: string) => void;
}

/**
 * The window of commits, newest first, with the message editable in place.
 *
 * An edit only exists once the text actually differs from the original. Typing a
 * character and deleting it again leaves nothing behind, which matters more than it
 * sounds: an edit at depth N rebuilds every commit above it, so an accidental
 * no-op edit deep in the history would rewrite the whole log for nothing.
 *
 * Suggest asks the server for a message drawn from the commit's diff (M4). Accepting one
 * goes through the same `onEdit` path as typing, so it inherits the merge and drop-on-noop
 * rules unchanged. The diff pane is fetched separately and lazily, and its failure never
 * blocks the suggestion itself.
 *
 * Squash reuses `onEdit` for the survivor's combined message — the worker needs no special
 * message handling, so neither does this component. The flag itself is a separate axis
 * (an edit can carry a message and not be squash, or squash and no message of its own), so
 * it travels over its own callback, `onSquash`.
 *
 * TODO(M5): `onSquash` is optional with a no-op default only because Workspace.tsx is owned
 * by a parallel change and isn't wired yet. Once free, Workspace needs to pass
 * `onSquash={(sha, squash) => update(sha, { squash })}` alongside its existing `onEdit`, or
 * the squash toggle below has no effect.
 *
 * `ref` exposes `focusMessage`/`suggest` for the keyboard map (M5): `e` and `s` act on
 * whichever commit Workspace has focused, and this is the component that owns the
 * textarea and the suggest button they need to reach. `focusedSha` draws the ring that
 * shows which commit that is.
 */
export const CommitList = forwardRef<CommitListHandle, {
    commits: Commit[];
    edits: Edits;
    onEdit: (sha: string, message: string) => void;
    onSquash?: (sha: string, squash: boolean) => void;
    disabled: boolean;
    fullName: string;
    focusedSha?: string | null;
}>(function CommitList(
    { commits, edits, onEdit, onSquash = () => {}, disabled, fullName, focusedSha = null },
    ref,
) {
    const [pending, setPending] = useState<Record<string, Pending>>({});
    const textareas = useRef<Record<string, HTMLTextAreaElement | null>>({});

    // Registered before the empty-list early return below: hooks can't be conditional,
    // and there is nothing here for the keyboard map to reach anyway when it fires.
    useImperativeHandle(ref, () => ({
        focusMessage: (sha) => textareas.current[sha]?.focus(),
        suggest,
    }));

    if (!commits.length) {
        return <p className="text-gray-500">No commits match that finding.</p>;
    }

    const survivors = survivorMap(commits, edits);

    /** Mark or unmark a commit as squash, and, when marking it, fold its message into
     * the run's survivor so the combined text is right there to edit immediately. */
    function toggleSquash(sha: string, squash: boolean) {
        onSquash(sha, squash);

        if (!squash) return;

        const nextEdits: Edits = { ...edits, [sha]: { ...edits[sha], squash: true } };
        const nextSurvivors = survivorMap(commits, nextEdits);
        const survivorSha = nextSurvivors.get(sha);

        if (!survivorSha) return;

        const survivorCommit = commits.find((c) => c.sha === survivorSha);
        if (!survivorCommit) return;

        const messageOf = (commit: Commit) => edits[commit.sha]?.message ?? commit.commit.message;
        const combined = [
            messageOf(survivorCommit),
            ...runMembers(commits, nextSurvivors, survivorSha).map(messageOf),
        ].join('\n\n');

        onEdit(survivorSha, combined);
    }

    async function suggest(sha: string) {
        setPending((current) => ({ ...current, [sha]: 'loading' }));

        try {
            const result = await suggestMessage(fullName, sha);
            onEdit(sha, result.message);

            // The patch is for display only, so a failure here does not undo the suggestion.
            fetchCommitPatch(fullName, sha)
                .then((patch) => {
                    setPending((current) => ({ ...current, [sha]: { patch, source: result.source } }));
                })
                .catch(() => {
                    setPending((current) => ({
                        ...current,
                        [sha]: { patch: 'unavailable', source: result.source },
                    }));
                });
        } catch (err) {
            setPending((current) => ({ ...current, [sha]: { error: apiError(err) } }));
        }
    }

    return (
        <ul className="flex flex-col divide-y divide-gray-200 border border-gray-200 rounded">
            {commits.map((commit, index) => {
                const original = commit.commit.message;
                const edited = edits[commit.sha]?.message;
                const value = edited ?? original;
                const changed = edited !== undefined;
                const state = pending[commit.sha];
                const isMerge = commit.parents.length > 1;
                const isNewest = index === 0;
                const squashed = !!edits[commit.sha]?.squash;
                const survivorSha = survivors.get(commit.sha);
                const runSize = runMembers(commits, survivors, commit.sha).length;
                const hasRun = !squashed && runSize > 0;

                return (
                    <li
                        key={commit.sha}
                        className={`px-4 py-3 flex flex-col gap-1 ${squashed ? 'bg-gray-50' : ''} ${
                            commit.sha === focusedSha ? 'ring-2 ring-inset ring-blue-400' : ''
                        }`}
                    >
                        <div className="flex items-center gap-2 text-sm">
                            <span className="font-mono text-gray-400">
                                {commit.sha.slice(0, 7)}
                            </span>
                            <span className="text-gray-500">
                                {new Date(commit.commit.author.date).toLocaleDateString()}
                            </span>
                            <span className="text-gray-500 truncate">
                                {commit.commit.author.name}
                            </span>
                            {changed && !squashed && <span className="text-amber-700">edited</span>}
                            {squashed && survivorSha && (
                                <span className="text-blue-700">
                                    folds into ↑ {survivorSha.slice(0, 7)}
                                </span>
                            )}
                            {hasRun && (
                                <span className="text-blue-700">
                                    combines {runSize + 1} commit{runSize > 0 ? 's' : ''}
                                </span>
                            )}

                            <label className="ml-auto flex items-center gap-1 text-gray-500">
                                <input
                                    type="checkbox"
                                    checked={squashed}
                                    disabled={disabled || isNewest || isMerge}
                                    onChange={(e) => toggleSquash(commit.sha, e.target.checked)}
                                />
                                {isMerge ? "can't squash a merge" : 'squash into commit above'}
                            </label>
                        </div>

                        {!squashed && (
                            <div className="flex items-start gap-2">
                                <textarea
                                    ref={(el) => {
                                        textareas.current[commit.sha] = el;
                                    }}
                                    value={value}
                                    rows={value.includes('\n') ? 3 : 1}
                                    disabled={disabled}
                                    onChange={(e) => onEdit(commit.sha, e.target.value)}
                                    aria-label={`Message for ${commit.sha.slice(0, 7)}`}
                                    className={`w-full resize-y rounded border px-2 py-1 font-mono text-sm disabled:bg-gray-50 ${
                                        changed ? 'border-amber-400' : 'border-gray-200'
                                    }`}
                                />

                                <button
                                    type="button"
                                    disabled={disabled || state === 'loading'}
                                    onClick={() => suggest(commit.sha)}
                                    className="shrink-0 rounded border border-gray-300 px-3 py-1 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                                >
                                    {state === 'loading' ? 'Suggesting...' : 'Suggest'}
                                </button>
                            </div>
                        )}

                        {squashed && (
                            <p className="text-sm text-gray-400 font-mono truncate">
                                {subject(original)}
                            </p>
                        )}

                        {changed && !squashed && (
                            <p className="text-sm text-gray-400 font-mono truncate">
                                was: {subject(original)}
                            </p>
                        )}

                        {state && typeof state === 'object' && 'error' in state && (
                            <p className="text-sm text-gray-500">
                                Suggestion unavailable: {state.error}
                                {' '}
                                <button
                                    type="button"
                                    onClick={() => suggest(commit.sha)}
                                    className="underline"
                                >
                                    Retry
                                </button>
                            </p>
                        )}

                        {state && typeof state === 'object' && 'patch' in state && (
                            <div className="flex flex-col gap-1">
                                {state.source === 'filenames' && (
                                    <p className="text-sm text-gray-500">
                                        The diff was too large, so the suggestion came from the
                                        changed filenames.
                                    </p>
                                )}

                                {state.patch === 'unavailable' ? (
                                    <p className="text-sm text-gray-400">diff unavailable</p>
                                ) : (
                                    <pre className="w-full overflow-x-auto rounded border border-gray-200 bg-gray-50 px-2 py-1 font-mono text-xs text-gray-700">
                                        {state.patch.patch}
                                    </pre>
                                )}
                            </div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
});
