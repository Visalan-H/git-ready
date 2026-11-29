import type { Commit, Edits } from '../lib/github';
import { reviewRows, type RowKind } from '../lib/review';
import { cn } from '../lib/utils';

const ROW: Record<RowKind, string> = {
    changed: 'bg-gradient-to-r from-bad-soft via-transparent via-45% to-acc-soft',
    same: 'text-faint',
    fold: 'bg-gradient-to-r from-bad-soft via-transparent via-45% to-acc-soft',
};

const MID: Record<RowKind, string> = { changed: '→', same: '=', fold: '↑' };

export function ReviewPane({
    commits,
    edits,
    className,
}: {
    commits: Commit[];
    edits: Edits;
    className?: string;
}) {
    const rows = reviewRows(commits, edits);

    if (!rows.length) return null;

    return (
        <div
            className={cn(
                'overflow-hidden rounded-xl border border-line bg-panel font-mono text-[13px]',
                className,
            )}
        >
            <div className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] items-center gap-x-2 border-b border-line px-4 py-2.5 font-sans text-xs uppercase tracking-wider text-faint">
                <span>Now</span>
                <span />
                <span>After push</span>
            </div>
            <div className="max-h-[28rem] overflow-y-auto">
                {rows.map((row) => (
                    <div
                        key={row.key}
                        className={cn(
                            'grid min-h-11 grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] items-center gap-x-2 border-b border-line px-4 py-2 last:border-b-0',
                            ROW[row.kind],
                        )}
                    >
                        <span
                            className={cn(
                                'min-w-0 break-words',
                                row.kind === 'same' ? 'text-faint' : 'text-bad',
                                row.kind === 'fold' && 'opacity-70',
                            )}
                        >
                            {row.before}
                        </span>
                        <span className="text-center text-faint" aria-hidden="true">
                            {MID[row.kind]}
                        </span>
                        <span
                            className={cn(
                                'min-w-0 break-words',
                                row.kind === 'same' && 'text-faint',
                                row.kind === 'changed' && 'text-text',
                                row.kind === 'fold' && 'italic text-faint',
                            )}
                        >
                            {row.after}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}
