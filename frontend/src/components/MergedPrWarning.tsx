import type { MergedPull } from '../lib/github';
import type { MergedCheck } from '../hooks/useMergedPulls';

// Past this many, a count says enough.
const MAX_LISTED = 3;

/**
 * A warning, never a block: rewriting a commit that came in through a merged PR is
 * allowed, but that PR keeps listing the old commits, so the user should know first.
 */
export function MergedPrWarning({ check }: { check: MergedCheck }) {
    if (check.status === 'failed') {
        return (
            <p className="text-xs text-ink-faint dark:text-on-dark-faint">
                Couldn't check for merged PRs.
            </p>
        );
    }

    if (check.status !== 'done') return null;

    // One PR usually covers several commits in the scope; list each PR once.
    const byNumber = new Map<number, MergedPull>();
    Object.values(check.pulls)
        .flat()
        .forEach((pr) => byNumber.set(pr.number, pr));

    const pulls = [...byNumber.values()].sort((a, b) => a.number - b.number);
    if (!pulls.length) return null;

    const listed = pulls.slice(0, MAX_LISTED);
    const rest = pulls.length - listed.length;

    return (
        <p className="text-xs text-amber-700 dark:text-amber-400">
            Merged in{' '}
            {listed.map((pr, i) => (
                <span key={pr.number}>
                    {i > 0 && ', '}
                    <a
                        href={pr.url}
                        title={pr.title}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono underline underline-offset-2"
                    >
                        #{pr.number}
                    </a>
                </span>
            ))}
            {rest > 0 && ` and ${rest} more`}. {pulls.length === 1 ? 'That PR' : 'Those PRs'} will keep
            showing the old commits.
        </p>
    );
}
