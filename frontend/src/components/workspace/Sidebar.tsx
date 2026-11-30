import { memo, useState } from 'react';
import { Check } from 'lucide-react';
import type { Commit, Edits } from '../../lib/github';
import { miniGrid } from '../../lib/graph';
import type { Filter, Problem, Tone } from '../../lib/queue';
import { cn } from '../../lib/utils';
import { InfoTip } from '../ui/info-tip';

export type ViewName = 'commits' | 'backups' | 'review' | 'job';

const DOT: Record<Tone, string> = { bad: 'bg-bad', warn: 'bg-warn', ai: 'bg-ai' };
const HEAT = ['bg-heat0', 'bg-heat1', 'bg-heat2', 'bg-heat3', 'bg-heat4'];

function Row({
    active,
    onClick,
    children,
    count,
    dot,
    tip,
}: {
    active: boolean;
    onClick: () => void;
    children: React.ReactNode;
    count?: React.ReactNode;
    dot?: string;
    tip?: React.ReactNode;
}) {
    return (
        <div className="flex min-w-0 shrink-0 items-center gap-1 md:w-full">
            <button
                type="button"
                onClick={onClick}
                aria-current={active ? 'page' : undefined}
                className={cn(
                    'flex min-w-0 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border px-3 py-1.5 text-left text-[13px] cursor-pointer transition-colors duration-150 md:flex-1 md:shrink md:border-transparent',
                    active
                        ? 'border-line2 bg-panel2 text-text md:border-line2'
                        : 'border-line text-mute hover:bg-panel2/60 hover:text-text',
                )}
            >
                {dot && <span className={cn('h-2 w-2 shrink-0 rounded-full', dot)} aria-hidden="true" />}
                <span
                    className="min-w-0 flex-1 truncate md:line-clamp-2 md:whitespace-normal md:leading-snug"
                    title={typeof children === 'string' ? children : undefined}
                >
                    {children}
                </span>
                {count !== undefined && <span className="text-xs tabular-nums text-mute">{count}</span>}
            </button>
            {tip ?? <span className="hidden w-5 shrink-0 md:block" aria-hidden="true" />}
        </div>
    );
}

function Heading({ children }: { children: React.ReactNode }) {
    return (
        <h2 className="hidden px-3 pt-4 pb-1 text-[11px] font-medium uppercase tracking-wider text-faint md:block">
            {children}
        </h2>
    );
}

const MiniGraph = memo(function MiniGraph({ commits, edits, onOpen }: { commits: Commit[]; edits: Edits; onOpen: () => void }) {
    const [after, setAfter] = useState(true);
    const grid = miniGrid(commits, after ? edits : {}, 18);

    return (
        <div className="mt-auto hidden rounded-xl border border-line bg-panel p-3 md:block">
            <div className="mb-2 flex items-center justify-between text-xs text-mute">
                <span>Your graph</span>
                <span className="inline-flex gap-0.5 rounded-md bg-panel2 p-0.5 text-[10px]">
                    {(['Now', 'After'] as const).map((label) => (
                        <button
                            key={label}
                            type="button"
                            aria-pressed={after === (label === 'After')}
                            onClick={() => setAfter(label === 'After')}
                            className={cn(
                                'rounded px-1.5 py-0.5 cursor-pointer',
                                after === (label === 'After') ? 'bg-acc-soft text-acc-txt' : 'text-faint',
                            )}
                        >
                            {label}
                        </button>
                    ))}
                </span>
            </div>
            <button
                type="button"
                onClick={onOpen}
                aria-label="Open the full contribution graph"
                className="flex w-full cursor-pointer gap-[2px]"
            >
                {grid.map((week, w) => (
                    <span key={w} className="flex flex-1 flex-col gap-[2px]">
                        {week.map((level, d) => (
                            <span key={d} className={cn('aspect-square w-full rounded-[2px]', HEAT[level])} />
                        ))}
                    </span>
                ))}
            </button>
        </div>
    );
});

export const Sidebar = memo(function Sidebar({
    view,
    filter,
    counts,
    problems,
    backupCount,
    commits,
    edits,
    onShow,
    onShowBackups,
    onShowGraph,
}: {
    view: ViewName;
    filter: Filter;
    counts: { toFix: number; fixed: number; all: number };
    problems: Problem[];
    /** Null until the list has loaded. */
    backupCount: number | null;
    commits: Commit[];
    edits: Edits;
    onShow: (filter: Filter) => void;
    onShowBackups: () => void;
    onShowGraph: () => void;
}) {
    const onCommits = view === 'commits';
    const is = (f: 'to-fix' | 'fixed' | 'all') => onCommits && filter === f;

    return (
        <aside
            aria-label="Views and problems"
            className="flex min-w-0 flex-col border-b border-line md:sticky md:top-[52px] md:h-[calc(100vh-52px)] md:w-[232px] md:shrink-0 md:overflow-y-auto md:border-b-0 md:border-r md:px-3 md:py-4"
        >
            <nav className="no-scrollbar flex min-w-0 gap-2 overflow-x-auto px-4 py-3 [mask-image:linear-gradient(to_right,black_calc(100%-20px),transparent)] md:flex-col md:gap-0.5 md:overflow-visible md:p-0 md:[mask-image:none]">
                <Row active={is('to-fix')} onClick={() => onShow('to-fix')} count={counts.toFix}>
                    To fix
                </Row>
                <Row active={is('fixed')} onClick={() => onShow('fixed')} count={counts.fixed}>
                    Fixed
                </Row>
                <Row active={is('all')} onClick={() => onShow('all')} count={counts.all}>
                    All commits
                </Row>

                <Heading>Problems</Heading>
                {problems.map((p) => (
                    <Row
                        key={p.id}
                        dot={DOT[p.tone]}
                        active={onCommits && typeof filter === 'object' && filter.problem === p.id}
                        onClick={() => onShow({ problem: p.id })}
                        count={
                            p.open.length === 0 ? (
                                <Check className="h-3.5 w-3.5 text-acc-txt" aria-label="All fixed" />
                            ) : (
                                `${p.fixed} of ${p.shas.length}`
                            )
                        }
                        tip={
                            p.detail ? (
                                <InfoTip label={`About ${p.title}`} className="max-md:h-6 max-md:w-6">
                                    {p.detail}
                                </InfoTip>
                            ) : undefined
                        }
                    >
                        {p.title}
                    </Row>
                ))}

                <Heading>History</Heading>
                <Row active={view === 'backups'} onClick={onShowBackups} count={backupCount ?? undefined}>
                    Backups
                </Row>

                <button
                    type="button"
                    onClick={onShowGraph}
                    className="flex shrink-0 items-center whitespace-nowrap rounded-lg border border-line px-3 py-1.5 text-[13px] text-mute cursor-pointer hover:text-text md:hidden"
                >
                    Graph
                </button>
            </nav>

            <MiniGraph commits={commits} edits={edits} onOpen={onShowGraph} />
        </aside>
    );
});
