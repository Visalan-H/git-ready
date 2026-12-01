import type { Commit, Edit, Edits } from './github';
import { hasSubject } from './messages';

/**
 * Fold one change into the staged edits. Fields set back to the commit's original
 * value are dropped, and so is a commit left with no changes. A change for a commit
 * missing from `commits` is ignored: it comes from an async result that landed after
 * a push or restore replaced the history.
 */
export function mergeEdit(current: Edits, commits: Commit[] | undefined, sha: string, patch: Edit): Edits {
    const commit = commits?.find((c) => c.sha === sha);
    if (!commit) return current;

    const merged: Edit = { ...current[sha], ...patch };

    // A message with no subject line is not a change.
    if (merged.message === commit.commit.message || (merged.message !== undefined && !hasSubject(merged.message))) {
        delete merged.message;
    }
    if (merged.authorDate === commit.commit.author.date) delete merged.authorDate;
    if (merged.authorName === commit.commit.author.name) delete merged.authorName;
    if (merged.authorEmail === commit.commit.author.email) delete merged.authorEmail;
    if (!merged.squash) delete merged.squash;

    const next = { ...current };
    if (Object.keys(merged).length === 0) delete next[sha];
    else next[sha] = merged;

    return next;
}

/** The commits whose date or author a bulk revert would put back. */
export function revertable(commits: Commit[], edits: Edits) {
    return {
        dates: commits.filter((c) => edits[c.sha]?.authorDate !== undefined),
        authors: commits.filter(
            (c) => edits[c.sha]?.authorName !== undefined || edits[c.sha]?.authorEmail !== undefined,
        ),
    };
}
