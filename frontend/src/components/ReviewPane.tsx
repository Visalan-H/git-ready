import type { Commit, Edits } from '../lib/github';
import { dayKey } from '../lib/dates';
import { SplitSquareVertical } from 'lucide-react';
import { Badge } from './ui/badge';

function subject(message: string) {
    return message.split('\n')[0];
}

export function ReviewPane({ commits, edits }: { commits: Commit[]; edits: Edits }) {
    const editedShas = Object.keys(edits);

    if (!editedShas.length) return null;

    const oldest = commits.map((c) => c.sha).findLastIndex((sha) => sha in edits);
    const scope = commits.slice(0, oldest + 1);
    const untouched = scope.length - editedShas.length;
    const afterScope = scope.filter((commit) => !edits[commit.sha]?.squash);

    const showAuthor = scope.some(
        (commit) =>
            edits[commit.sha]?.authorName !== undefined ||
            edits[commit.sha]?.authorEmail !== undefined,
    );

    return (
        <div className="flex flex-col gap-3 p-4 rounded-lg border border-line bg-surface">
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                    <SplitSquareVertical className="w-4 h-4 text-mute" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-mute">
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

            <p className="text-xs text-mute leading-relaxed">
                Git recalculates SHA hashes for all descendant commits down to the tip of the branch. File contents remain 100% untouched.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(['before', 'after'] as const).map((side) => {
                    const isAfter = side === 'after';
                    const list = isAfter ? afterScope : scope;

                    return (
                        <div
                            key={side}
                            className="flex flex-col rounded-lg border border-line overflow-hidden bg-sunken text-fg"
                        >
                            <div className="px-3 py-1.5 bg-surface-2 border-b border-line flex items-center justify-between text-[11px] font-mono">
                                <span className={`font-semibold ${isAfter ? 'text-fg' : 'text-mute'}`}>
                                    {isAfter ? 'Target (Rewritten)' : 'Current (Original)'}
                                </span>
                                <span className="text-faint">{list.length} commits</span>
                            </div>

                            <div className="p-2.5 max-h-72 overflow-x-auto overflow-y-auto font-mono text-[11px] leading-relaxed divide-y divide-surface-2">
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
                                                    ? 'bg-line/40 text-fg'
                                                    : 'text-mute'
                                            }`}
                                        >
                                            <span className={`shrink-0 font-semibold ${isAfter ? 'text-fg' : 'text-faint'}`}>
                                                {sha}
                                            </span>
                                            <span className="shrink-0 text-faint">{dayKey(date)}</span>
                                            {showAuthor && (
                                                <span className="shrink-0 text-faint max-w-[120px] truncate">
                                                    {email}
                                                </span>
                                            )}
                                            <span className="truncate text-fg">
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
