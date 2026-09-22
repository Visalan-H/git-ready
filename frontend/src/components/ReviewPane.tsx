import type { Commit, Edits } from '../lib/github';
import { dayKey } from '../lib/dates';
import { rewriteScope } from '../lib/scope';
import { SplitSquareVertical } from 'lucide-react';
import { Badge } from './ui/badge';
import { MergedPrWarning } from './MergedPrWarning';
import type { MergedCheck } from '../hooks/useMergedPulls';

function subject(message: string) {
    return message.split('\n')[0];
}

export function ReviewPane({
    commits,
    edits,
    mergedCheck = { status: 'idle' },
}: {
    commits: Commit[];
    edits: Edits;
    mergedCheck?: MergedCheck;
}) {
    const editedShas = Object.keys(edits);

    if (!editedShas.length) return null;

    const scope = rewriteScope(commits, edits);
    const untouched = scope.length - editedShas.length;
    const afterScope = scope.filter((commit) => !edits[commit.sha]?.squash);

    const showAuthor = scope.some(
        (commit) =>
            edits[commit.sha]?.authorName !== undefined ||
            edits[commit.sha]?.authorEmail !== undefined,
    );

    return (
        <div className="flex flex-col gap-3 p-4 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary">
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                    <SplitSquareVertical className="w-4 h-4 text-zinc-400" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-mute dark:text-on-dark-mute">
                        History Rewrite Scope & Verification
                    </h3>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-mono">
                    <Badge variant="warning">{editedShas.length} directly modified</Badge>
                    {untouched > 0 && (
                        <Badge variant="secondary">+{untouched} child commits re-hashed</Badge>
                    )}
                </div>
            </div>

            <p className="text-xs text-ink-mute dark:text-on-dark-mute leading-relaxed">
                Git recalculates SHA hashes for all descendant commits down to the tip of the branch. File contents remain 100% untouched.
            </p>

            <MergedPrWarning check={mergedCheck} />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(['before', 'after'] as const).map((side) => {
                    const isAfter = side === 'after';
                    const list = isAfter ? afterScope : scope;

                    return (
                        <div
                            key={side}
                            className="flex flex-col rounded-lg border border-zinc-200/80 dark:border-zinc-850 overflow-hidden bg-zinc-950 text-zinc-300"
                        >
                            <div className="px-3 py-1.5 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between text-[11px] font-mono">
                                <span className={`font-semibold ${isAfter ? 'text-zinc-300' : 'text-zinc-400'}`}>
                                    {isAfter ? 'Target (Rewritten)' : 'Current (Original)'}
                                </span>
                                <span className="text-zinc-500">{list.length} commits</span>
                            </div>

                            <div className="p-2.5 max-h-72 overflow-x-auto overflow-y-auto font-mono text-[11px] leading-relaxed divide-y divide-zinc-900">
                                {list.map((commit) => {
                                    const edit = edits[commit.sha];
                                    const isEdited = edit !== undefined;
                                    const message = isAfter
                                        ? (edit?.message ?? commit.commit.message)
                                        : commit.commit.message;
                                    const date = isAfter
                                        ? (edit?.authorDate ?? commit.commit.author.date)
                                        : commit.commit.author.date;
                                    const sha = isAfter ? '● new' : commit.sha.slice(0, 7);
                                    const email = isAfter
                                        ? (edit?.authorEmail ?? commit.commit.author.email)
                                        : commit.commit.author.email;

                                    return (
                                        <div
                                            key={commit.sha}
                                            className={`py-1 px-1.5 flex items-baseline gap-2 truncate ${
                                                isAfter && isEdited
                                                    ? 'bg-zinc-800/40 text-zinc-200'
                                                    : 'text-zinc-400'
                                            }`}
                                        >
                                            <span className={`shrink-0 font-semibold ${isAfter ? 'text-zinc-300' : 'text-zinc-500'}`}>
                                                {sha}
                                            </span>
                                            <span className="shrink-0 text-zinc-500">{dayKey(date)}</span>
                                            {showAuthor && (
                                                <span className="shrink-0 text-zinc-500 max-w-[120px] truncate">
                                                    {email}
                                                </span>
                                            )}
                                            <span className="truncate text-zinc-200">
                                                {subject(message)}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
