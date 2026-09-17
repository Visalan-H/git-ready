import type { Commit, Edits } from '../lib/github';
import { authorDate, dayKey } from '../lib/dates';
import { Calendar } from 'lucide-react';
import { useState } from 'react';

interface Cell {
    key: string;
    count: number;
    inRange: boolean;
}

const MAX_WEEKS = 53;
const MS_PER_DAY = 86_400_000;

// Authentic GitHub Contribution Palette in light and dark
const SHADES_LIGHT = [
    'bg-[#ebedf0] border-transparent',
    'bg-[#9be9a8] border-transparent',
    'bg-[#40c463] border-transparent',
    'bg-[#30a14e] border-transparent',
    'bg-[#216e39] border-transparent',
];

const SHADES_DARK = [
    'dark:bg-[#161b22] dark:border-hairline-dark/40',
    'dark:bg-[#0e4429] dark:border-transparent',
    'dark:bg-[#006d32] dark:border-transparent',
    'dark:bg-[#26a641] dark:border-transparent',
    'dark:bg-[#39d353] dark:border-transparent',
];

function dayToMs(key: string): number {
    return Date.parse(`${key}T00:00:00Z`);
}

function msToDay(ms: number): string {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function bucket(commits: Commit[], edits: Edits): Map<string, number> {
    const counts = new Map<string, number>();
    for (const commit of commits) {
        const iso = authorDate(commit, edits[commit.sha]?.authorDate);
        const key = dayKey(iso);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}

function countToLevel(count: number, max: number): number {
    if (count === 0 || max === 0) return 0;
    return Math.min(4, Math.ceil((count / max) * 4));
}

function buildWeeks(counts: Map<string, number>, startMs: number, endMs: number): Cell[][] {
    const weeks: Cell[][] = [];
    for (let weekStart = startMs; weekStart <= endMs; weekStart += 7 * MS_PER_DAY) {
        const week: Cell[] = [];
        for (let day = 0; day < 7; day++) {
            const key = msToDay(weekStart + day * MS_PER_DAY);
            const count = counts.get(key) ?? 0;
            week.push({ key, count, inRange: counts.has(key) });
        }
        weeks.push(week);
    }
    return weeks;
}

function Grid({
    label,
    counts,
    startMs,
    endMs,
    max,
    isModified,
}: {
    label: string;
    counts: Map<string, number>;
    startMs: number;
    endMs: number;
    max: number;
    isModified?: boolean;
}) {
    const weeks = buildWeeks(counts, startMs, endMs);
    const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
    const activeDays = counts.size;

    return (
        <div className="flex flex-col gap-2 p-4 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-ink dark:text-on-primary">
                        {label}
                    </span>
                    {isModified && (
                        <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                            with staged edits
                        </span>
                    )}
                </div>
                <span className="text-xs text-ink-faint dark:text-on-dark-faint">
                    {total} commits · {activeDays} active {activeDays === 1 ? 'day' : 'days'}
                </span>
            </div>

            <div className="flex gap-1 overflow-x-auto pb-1 pt-1">
                {weeks.map((week, i) => (
                    <div key={i} className="flex flex-col gap-1 shrink-0">
                        {week.map((cell) => {
                            const level = countToLevel(cell.count, max);
                            return (
                                <div
                                    key={cell.key}
                                    title={`${cell.count} ${
                                        cell.count === 1 ? 'commit' : 'commits'
                                    } on ${cell.key}`}
                                    className={`h-2.5 w-2.5 rounded-[2px] transition-transform hover:scale-125 border ${SHADES_LIGHT[level]} ${SHADES_DARK[level]}`}
                                />
                            );
                        })}
                    </div>
                ))}
            </div>
        </div>
    );
}

export function Heatmap({ commits, edits }: { commits: Commit[]; edits: Edits }) {
    const [view, setView] = useState<'both' | 'after' | 'before'>('both');

    if (!commits.length) {
        return <p className="text-xs text-ink-faint dark:text-on-dark-faint">No contribution data to preview.</p>;
    }

    const before = bucket(commits, {});
    const after = bucket(commits, edits);

    const hasEdits = Object.values(edits).some((e) => e?.authorDate !== undefined);

    const days = [...before.keys(), ...after.keys()].map(dayToMs);
    let minMs = Math.min(...days);
    const maxMs = Math.max(...days);

    const startSunday = minMs - new Date(minMs).getUTCDay() * MS_PER_DAY;
    const endSaturday = maxMs + (6 - new Date(maxMs).getUTCDay()) * MS_PER_DAY;

    const capMs = endSaturday - (MAX_WEEKS * 7 - 1) * MS_PER_DAY;
    minMs = Math.max(startSunday, capMs);

    const max = Math.max(0, ...before.values(), ...after.values());

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-ink-faint dark:text-on-dark-faint" />
                    <h2 className="section-eyebrow text-ink-mute dark:text-on-dark-mute">
                        Contribution graph
                    </h2>
                </div>

                <div className="flex items-center gap-4">
                    {/* Legend */}
                    <div className="flex items-center gap-1.5 text-[10px] text-ink-faint dark:text-on-dark-faint">
                        <span>Less</span>
                        {[0, 1, 2, 3, 4].map((lvl) => (
                            <span
                                key={lvl}
                                className={`h-2 w-2 rounded-[2px] border ${SHADES_LIGHT[lvl]} ${SHADES_DARK[lvl]}`}
                            />
                        ))}
                        <span>More</span>
                    </div>

                    {/* View Switcher */}
                    <div className="inline-flex rounded-lg p-0.5 bg-canvas-soft dark:bg-primary-deep border border-hairline dark:border-hairline-dark text-[11px] font-medium">
                        <button
                            type="button"
                            onClick={() => setView('both')}
                            className={`px-2.5 py-0.5 rounded-md cursor-pointer transition-colors ${
                                view === 'both'
                                    ? 'bg-ink text-canvas dark:bg-on-primary dark:text-primary font-semibold'
                                    : 'text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary'
                            }`}
                        >
                            Compare
                        </button>
                        <button
                            type="button"
                            onClick={() => setView('after')}
                            className={`px-2.5 py-0.5 rounded-md cursor-pointer transition-colors ${
                                view === 'after'
                                    ? 'bg-ink text-canvas dark:bg-on-primary dark:text-primary font-semibold'
                                    : 'text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary'
                            }`}
                        >
                            Rewritten
                        </button>
                    </div>
                </div>
            </div>

            <div className="flex flex-col gap-3">
                {(view === 'both' || view === 'before') && (
                    <Grid label="Original (Current)" counts={before} startMs={minMs} endMs={endSaturday} max={max} />
                )}
                {(view === 'both' || view === 'after') && (
                    <Grid
                        label="Rewritten Preview"
                        counts={after}
                        startMs={minMs}
                        endMs={endSaturday}
                        max={max}
                        isModified={hasEdits}
                    />
                )}
            </div>
        </div>
    );
}
