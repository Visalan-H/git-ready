import { useState } from 'react';
import type { Commit, Edits } from '../lib/github';
import { reviewRows, type RowKind } from '../lib/review';
import { cn } from '../lib/utils';

const ROW: Record<RowKind, string> = {
    changed: 'bg-gradient-to-r from-bad-soft via-transparent via-45% to-acc-soft',
    same: 'text-faint',
    fold: 'bg-gradient-to-r from-bad-soft via-transparent via-45% to-acc-soft',
};

const MID: Record<RowKind, string> = { changed: '→', same: '=', fold: '↑' };

const SCROLL_AFTER = 40;

const PERSON = /^(.*?)\s*(<[^<>\s]+>)$/;
const BARE_EMAIL = /^[^\s<>]+@[^\s<>]+$/;

function Text({ value }: { value: string }) {
    const person = PERSON.exec(value);
    const email = person ? person[2] : BARE_EMAIL.test(value) ? value : null;
    if (email === null) return <>{value}</>;
    const name = person?.[1];
    const at = email.indexOf('@') + 1;
    return (
        <>
            {name && `${name} `}
            <span className="inline-block max-w-full align-bottom [overflow-wrap:anywhere]" title={email}>
                {email.slice(0, at)}
                <wbr />
                {email.slice(at)}
            </span>
        </>
    );
}

export function ReviewPane({
    commits,
    edits,
    className,
}: {
    commits: Commit[];
    edits: Edits;
    className?: string;
}) {
    const [showAll, setShowAll] = useState(false);
    const all = reviewRows(commits, edits);
    const changed = all.filter((row) => row.kind !== 'same');
    const hidden = all.length - changed.length;
    const rows = showAll ? [...changed, ...all.filter((row) => row.kind === 'same')] : changed;

    if (!all.length) return null;

    return (
        <div
            className={cn(
                'overflow-hidden rounded-xl border border-line bg-panel font-mono text-[13px]',
                className,
            )}
        >
            <div role="table" aria-label="Before and after">
            <div
                role="row"
                className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] items-center gap-x-2 border-b border-line px-4 py-2.5 font-sans text-xs uppercase tracking-wider text-faint"
            >
                <span role="columnheader">Now</span>
                <span role="columnheader" aria-hidden="true" />
                <span role="columnheader">After push</span>
            </div>
            <div role="rowgroup" className={cn(rows.length > SCROLL_AFTER && 'max-h-[40rem] overflow-y-auto')}>
                {rows.map((row) => (
                    <div
                        key={row.key}
                        role="row"
                        className={cn(
                            'grid min-h-11 grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] items-center gap-x-2 border-b border-line px-4 py-2 last:border-b-0',
                            ROW[row.kind],
                        )}
                    >
                        <span
                            role="cell"
                            className={cn(
                                'min-w-0 break-words',
                                row.kind === 'same' ? 'text-faint' : 'text-bad',
                                row.kind === 'fold' && 'opacity-70',
                            )}
                        >
                            <Text value={row.before} />
                        </span>
                        <span role="cell" className="text-center text-faint" aria-hidden="true">
                            {MID[row.kind]}
                        </span>
                        <span
                            role="cell"
                            className={cn(
                                'min-w-0 break-words',
                                row.kind === 'same' && 'text-faint',
                                row.kind === 'changed' && 'text-text',
                                row.kind === 'fold' && 'italic text-faint',
                            )}
                        >
                            <Text value={row.after} />
                        </span>
                    </div>
                ))}
            </div>
            </div>
            {hidden > 0 && (
                <button
                    type="button"
                    onClick={() => setShowAll((v) => !v)}
                    aria-expanded={showAll}
                    className="flex min-h-10 w-full cursor-pointer items-center justify-center border-t border-line px-4 font-sans text-xs text-mute hover:bg-panel2 hover:text-text"
                >
                    {showAll
                        ? 'Hide unchanged commits'
                        : `Show ${hidden} unchanged ${hidden === 1 ? 'commit' : 'commits'}`}
                </button>
            )}
        </div>
    );
}
