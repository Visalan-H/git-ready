import type { Commit, Edits } from '../lib/github';
import { bucket, countToLevel, dayToMs, msToDay, summarize, MS_PER_DAY } from '../lib/graph';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

interface Cell {
    key: string;
    count: number;
    inRange: boolean;
}

const MAX_WEEKS = 53;

const SHADES = ['bg-heat0', 'bg-heat1', 'bg-heat2', 'bg-heat3', 'bg-heat4'];

const CELL_MIN = 10;
const CELL_MAX = 18;
const GAP = 3;
const LABEL_COL = 28;
const DAY_LABELS: Record<number, string> = { 1: 'Mon', 3: 'Wed', 5: 'Fri' };

const longMonth = (key: string) =>
    new Date(dayToMs(`${key}-01`)).toLocaleString('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });

const monthOf = (key: string) =>
    new Date(dayToMs(key)).toLocaleString('en', { month: 'short', timeZone: 'UTC' });

function monthLabels(weeks: Cell[][]): Map<number, string> {
    const labels = new Map<number, string>();
    let last = -3;
    weeks.forEach((week, i) => {
        const month = monthOf(week[0].key);
        if (i > 0 && month === monthOf(weeks[i - 1][0].key)) return;
        if (i - last < 3) return;
        labels.set(i, month);
        last = i;
    });
    return labels;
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
    const months = monthLabels(weeks);
    const scroller = useRef<HTMLDivElement>(null);
    const summary = summarize(counts);

    useEffect(() => {
        const el = scroller.current;
        if (el) el.scrollLeft = el.scrollWidth;
    }, []);

    return (
        <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-text">
                        {label}
                    </span>
                    {isModified && (
                        <span className="text-xs font-medium text-warn">
                            with staged edits
                        </span>
                    )}
                </div>
                <span className="text-xs text-faint">
                    {total} commits · {activeDays} active {activeDays === 1 ? 'day' : 'days'}
                </span>
            </div>

            <p className="sr-only">
                {label}: {summary.total} {summary.total === 1 ? 'commit' : 'commits'} in total.
                {summary.busiest &&
                    ` Busiest day ${summary.busiest.day} with ${summary.busiest.count} ${summary.busiest.count === 1 ? 'commit' : 'commits'}.`}
                {summary.months.length > 0 &&
                    ` By month: ${summary.months.map((m) => `${longMonth(m.month)} ${m.count}`).join(', ')}.`}
            </p>
            <div ref={scroller} aria-hidden="true" tabIndex={-1} className="overflow-x-auto pb-1">
                <div
                    className="grid text-[10px] leading-none text-faint"
                    style={{
                        gridTemplateColumns: `${LABEL_COL}px repeat(${weeks.length}, minmax(${CELL_MIN}px, ${CELL_MAX}px))`,
                        gap: GAP,
                        justifyContent: 'center',
                        minWidth: LABEL_COL + weeks.length * (CELL_MIN + GAP),
                    }}
                >
                    {[...months].map(([i, month]) => (
                        <span key={i} className="whitespace-nowrap pb-1" style={{ gridRow: 1, gridColumn: i + 2 }}>
                            {month}
                        </span>
                    ))}
                    {Object.entries(DAY_LABELS).map(([day, name]) => (
                        <span key={day} className="self-center" style={{ gridRow: Number(day) + 2, gridColumn: 1 }}>
                            {name}
                        </span>
                    ))}
                    {weeks.map((week, i) =>
                        week.map((cell, day) => (
                            <div
                                key={cell.key}
                                title={`${cell.count} ${cell.count === 1 ? 'commit' : 'commits'} on ${cell.key}`}
                                className={`aspect-square rounded-[2px] ${SHADES[countToLevel(cell.count, max)]}`}
                                style={{ gridRow: day + 2, gridColumn: i + 2 }}
                            />
                        )),
                    )}
                </div>
            </div>
        </div>
    );
}

type View = 'both' | 'before' | 'after';

const VIEWS: { id: View; label: string }[] = [
    { id: 'both', label: 'Compare' },
    { id: 'before', label: 'Before' },
    { id: 'after', label: 'After' },
];

function ViewTabs({ view, onChange }: { view: View; onChange: (view: View) => void }) {
    const index = VIEWS.findIndex(({ id }) => id === view);
    const tabs = useRef<(HTMLButtonElement | null)[]>([]);

    function onKeyDown(e: KeyboardEvent) {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        const edge = e.key === 'Home' ? 0 : e.key === 'End' ? VIEWS.length - 1 : null;
        if (!step && edge === null) return;
        e.preventDefault();
        const next = edge ?? (index + step + VIEWS.length) % VIEWS.length;
        onChange(VIEWS[next].id);
        tabs.current[next]?.focus();
    }

    return (
        <div
            role="tablist"
            aria-label="Graph view"
            onKeyDown={onKeyDown}
            className="relative grid w-full grid-cols-3 rounded-lg border border-line bg-panel2 p-0.5 text-xs font-medium sm:w-auto"
        >
            <span
                aria-hidden="true"
                className="absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md bg-text transition-transform duration-200 ease-out"
                style={{ transform: `translateX(${index * 100}%)` }}
            />
            {VIEWS.map(({ id, label }, i) => (
                <button
                    key={id}
                    ref={(el) => {
                        tabs.current[i] = el;
                    }}
                    id={`graph-tab-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={view === id}
                    aria-controls="graph-panel"
                    tabIndex={view === id ? 0 : -1}
                    onClick={() => onChange(id)}
                    className={`relative z-10 h-7 cursor-pointer rounded-md px-3 transition-colors duration-200 ${
                        view === id ? 'font-semibold text-bg' : 'text-mute hover:text-text'
                    }`}
                >
                    {label}
                </button>
            ))}
        </div>
    );
}

export function Heatmap({ commits, edits }: { commits: Commit[]; edits: Edits }) {
    const [view, setView] = useState<View>('both');

    if (!commits.length) {
        return <p className="text-xs text-faint">No contribution data to preview.</p>;
    }

    const before = bucket(commits, {});
    const after = bucket(commits, edits);

    const hasEdits = Object.values(edits).some((e) => e?.authorDate !== undefined || e?.squash);

    const days = [...before.keys(), ...after.keys()].map(dayToMs);
    let minMs = Math.min(...days);
    const maxMs = Math.max(...days);

    const startSunday = minMs - new Date(minMs).getUTCDay() * MS_PER_DAY;
    const endSaturday = maxMs + (6 - new Date(maxMs).getUTCDay()) * MS_PER_DAY;

    const capMs = endSaturday - (MAX_WEEKS * 7 - 1) * MS_PER_DAY;
    minMs = Math.max(startSunday, capMs);

    const max = Math.max(0, ...before.values(), ...after.values());

    return (
        <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="flex items-center gap-1.5 text-[11px] text-faint">
                    <span>Less</span>
                    {[0, 1, 2, 3, 4].map((lvl) => (
                        <span key={lvl} className={`h-2.5 w-2.5 rounded-[2px] ${SHADES[lvl]}`} />
                    ))}
                    <span>More</span>
                    <span aria-hidden>·</span>
                    <span>Days in UTC</span>
                </div>

                <ViewTabs view={view} onChange={setView} />
            </div>

            <div id="graph-panel" role="tabpanel" aria-labelledby={`graph-tab-${view}`} className="flex flex-col gap-3">
                {(view === 'both' || view === 'before') && (
                    <Grid label="Before" counts={before} startMs={minMs} endMs={endSaturday} max={max} />
                )}
                {(view === 'both' || view === 'after') && (
                    <Grid
                        label="After"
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
