import type { Commit, Edits } from './github';

/**
 * Every commit a rewrite gives a new SHA: the oldest edited commit and everything above
 * it up to the tip. Commits arrive newest first, so that is a prefix of the list. An
 * untouched commit inside the range still counts, because its parent moved.
 */
export function rewriteScope(commits: Commit[], edits: Edits): Commit[] {
    const oldest = commits.map((c) => c.sha).findLastIndex((sha) => sha in edits);
    return commits.slice(0, oldest + 1);
}
