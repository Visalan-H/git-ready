import type { Commit, Edits } from '../lib/github';

function subject(message: string) {
    return message.split('\n')[0];
}

/**
 * The window of commits, newest first, with the message editable in place.
 *
 * An edit only exists once the text actually differs from the original. Typing a
 * character and deleting it again leaves nothing behind, which matters more than it
 * sounds: an edit at depth N rebuilds every commit above it, so an accidental
 * no-op edit deep in the history would rewrite the whole log for nothing.
 */
export function CommitList({
    commits,
    edits,
    onEdit,
    disabled,
}: {
    commits: Commit[];
    edits: Edits;
    onEdit: (sha: string, message: string) => void;
    disabled: boolean;
}) {
    if (!commits.length) {
        return <p className="text-gray-500">No commits match that finding.</p>;
    }

    return (
        <ul className="flex flex-col divide-y divide-gray-200 border border-gray-200 rounded">
            {commits.map((commit) => {
                const original = commit.commit.message;
                const edited = edits[commit.sha]?.message;
                const value = edited ?? original;
                const changed = edited !== undefined;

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

                        {changed && (
                            <p className="text-sm text-gray-400 font-mono truncate">
                                was: {subject(original)}
                            </p>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
