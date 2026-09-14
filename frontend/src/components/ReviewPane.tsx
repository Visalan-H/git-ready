import type { Commit, Edits } from '../lib/github';
import { dayKey } from '../lib/dates';

function subject(message: string) {
    return message.split('\n')[0];
}

/**
 * The last screen before the force-push, in the format the user already reads faster
 * than any table: two logs, side by side.
 *
 * It shows the full rewrite scope, not only the edited commits. Everything above the
 * oldest edit gets a new SHA whether or not its message changed, and hiding that would
 * be hiding the actual cost of the operation.
 *
 * A squashed run is where before and after genuinely diverge in shape, not only in
 * text: the before side still lists every commit in the run, but the after side shows
 * the survivor once, because that run really does become one commit.
 */
export function ReviewPane({ commits, edits }: { commits: Commit[]; edits: Edits }) {
    const editedShas = Object.keys(edits);

    if (!editedShas.length) return null;

    // Commits arrive newest first, so the oldest edit is the last one that has an edit.
    const oldest = commits.map((c) => c.sha).findLastIndex((sha) => sha in edits);
    const scope = commits.slice(0, oldest + 1);
    const untouched = scope.length - editedShas.length;
    // The after side drops every squashed commit and keeps only its survivor.
    const afterScope = scope.filter((commit) => !edits[commit.sha]?.squash);

    // Only show the author column when an author edit exists, so the common message- or
    // date-only rewrite stays narrow and readable.
    const showAuthor = scope.some(
        (commit) =>
            edits[commit.sha]?.authorName !== undefined ||
            edits[commit.sha]?.authorEmail !== undefined,
    );

    return (
        <div className="flex flex-col gap-2">
            <h2 className="font-medium text-gray-900">Review</h2>

            <p className="text-sm text-gray-600">
                {scope.length} commits get a new SHA.{' '}
                {untouched > 0 && (
                    <>
                        {editedShas.length} because you edited them, {untouched} because they sit
                        on top of an edited commit and every descendant is rebuilt.{' '}
                    </>
                )}
                File contents are untouched: every commit keeps its original tree.
            </p>

            <div className="grid grid-cols-2 gap-3">
                {(['before', 'after'] as const).map((side) => (
                    <div key={side}>
                        <p className="text-sm text-gray-500 mb-1">{side}</p>
                        <pre className="text-xs font-mono bg-gray-50 border border-gray-200 rounded p-3 overflow-x-auto">
                            {(side === 'after' ? afterScope : scope)
                                .map((commit) => {
                                    const edit = edits[commit.sha];
                                    const message =
                                        side === 'after'
                                            ? (edit?.message ?? commit.commit.message)
                                            : commit.commit.message;
                                    const date =
                                        side === 'after'
                                            ? (edit?.authorDate ?? commit.commit.author.date)
                                            : commit.commit.author.date;
                                    const sha =
                                        side === 'after'
                                            ? '???????'
                                            : commit.sha.slice(0, 7);

                                    if (!showAuthor) {
                                        return `${sha}  ${dayKey(date)}  ${subject(message)}`;
                                    }

                                    const email =
                                        side === 'after'
                                            ? (edit?.authorEmail ?? commit.commit.author.email)
                                            : commit.commit.author.email;

                                    return `${sha}  ${dayKey(date)}  ${email}  ${subject(message)}`;
                                })
                                .join('\n')}
                        </pre>
                    </div>
                ))}
            </div>

            <p className="text-sm text-gray-400">
                New SHAs are unknown until the rewrite runs, which is why the right side shows
                none.
            </p>
        </div>
    );
}
