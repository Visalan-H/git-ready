import { useState } from 'react';
import { apiError, fetchCommitPatch, suggestMessage, type Commit, type Edits, type Patch } from '../lib/github';

function subject(message: string) {
    return message.split('\n')[0];
}

/** Per-commit state for the suggest flow, keyed by sha. Lives outside `edits` because it is
 * UI state about a request, not a pending change to apply. */
type Pending = 'loading' | { error: string } | { patch: Patch | 'unavailable'; source: 'diff' | 'filenames' };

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
 */
export function CommitList({
    commits,
    edits,
    onEdit,
    disabled,
    fullName,
}: {
    commits: Commit[];
    edits: Edits;
    onEdit: (sha: string, message: string) => void;
    disabled: boolean;
    fullName: string;
}) {
    const [pending, setPending] = useState<Record<string, Pending>>({});

    if (!commits.length) {
        return <p className="text-gray-500">No commits match that finding.</p>;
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
            {commits.map((commit) => {
                const original = commit.commit.message;
                const edited = edits[commit.sha]?.message;
                const value = edited ?? original;
                const changed = edited !== undefined;
                const state = pending[commit.sha];

                return (
                    <li key={commit.sha} className="px-4 py-3 flex flex-col gap-1">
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
                            {changed && <span className="text-amber-700">edited</span>}
                        </div>

                        <div className="flex items-start gap-2">
                            <textarea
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

                        {changed && (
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
}
