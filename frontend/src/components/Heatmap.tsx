import type { Commit, Edits } from '../lib/github';
import { authorDate, dayKey } from '../lib/dates';

/**
 * The before/after contribution graph.
 *
 * GitHub files a commit onto the calendar day of its author date (PRD 1.8), so this is
 * the one view where a timeline edit becomes visible the way a recruiter will see it.
 * Both grids share one intensity scale so a cell that moved does not also change shade
 * for a reason the user did not ask for. An honest comparison is the whole point.
 */

// One green cell of the calendar, plus the metadata its hover text needs.
interface Cell {
    key: string;
    count: number;
    inRange: boolean;
}

// GitHub tops out around a year of history in one strip. Past that the columns get too
// thin to read, so we cap at the most recent 53 weeks and drop the older tail.
const MAX_WEEKS = 53;
const MS_PER_DAY = 86_400_000;

// Level 0 is a light gray so empty days still read as calendar, not as a hole. The four
// green shades climb from there. Index into this with the level from countToLevel.
const SHADES = ['bg-gray-100', 'bg-green-200', 'bg-green-400', 'bg-green-600', 'bg-green-800'];

// A day key is a pure calendar date, so anchor it at UTC midnight. Reading it back with
// the getUTC* accessors then keeps the browser's own zone out of the grid math entirely.
function dayToMs(key: string): number {
    return Date.parse(`${key}T00:00:00Z`);
}

function msToDay(ms: number): string {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Count the commits landing on each day for one side of the comparison. */
function bucket(commits: Commit[], edits: Edits): Map<string, number> {
    const counts = new Map<string, number>();
    for (const commit of commits) {
        const iso = authorDate(commit, edits[commit.sha]?.authorDate);
        const key = dayKey(iso);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}

/** Map a daily count to 0..4 against the shared max, so both grids agree on shade. */
function countToLevel(count: number, max: number): number {
    if (count === 0 || max === 0) return 0;
    return Math.min(4, Math.ceil((count / max) * 4));
}

/**
 * Lay out the whole grid rectangle as columns of 7 day-cells, Sunday at top. The range
 * covers every commit on either side, widened to whole weeks so no column is ragged.
 */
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
}: {
    label: string;
    counts: Map<string, number>;
    startMs: number;
    endMs: number;
    max: number;
}) {
    const weeks = buildWeeks(counts, startMs, endMs);
    const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
    const activeDays = counts.size;

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between">
                <p className="text-sm text-gray-500">{label}</p>
                <p className="text-sm text-gray-400">
                    {total} commits across {activeDays} active{' '}
                    {activeDays === 1 ? 'day' : 'days'}
                </p>
            </div>

            <div className="flex gap-1 overflow-x-auto">
                {weeks.map((week, i) => (
                    <div key={i} className="flex flex-col gap-1">
                        {week.map((cell) => {
                            const level = countToLevel(cell.count, max);
                            return (
                                <div
                                    key={cell.key}
                                    title={`${cell.count} ${
                                        cell.count === 1 ? 'commit' : 'commits'
                                    } on ${cell.key}`}
                                    className={`h-3 w-3 rounded-sm ${SHADES[level]}`}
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
    if (!commits.length) {
        return <p className="text-gray-400">Nothing to preview yet.</p>;
    }

    const before = bucket(commits, {});
    const after = bucket(commits, edits);

    // The rectangle has to hold both sides, so span from the earliest day either bucket
    // touches to the latest. A day that only lights up after an edit still needs a slot.
    const days = [...before.keys(), ...after.keys()].map(dayToMs);
    let minMs = Math.min(...days);
    const maxMs = Math.max(...days);

    // Widen to whole weeks: back to the Sunday of the first week, forward to the Saturday
    // of the last. getUTCDay is 0 for Sunday, 6 for Saturday.
    const startSunday = minMs - new Date(minMs).getUTCDay() * MS_PER_DAY;
    const endSaturday = maxMs + (6 - new Date(maxMs).getUTCDay()) * MS_PER_DAY;

    // Apply the 53-week cap by pulling the start forward, keeping the most recent weeks.
    const capMs = endSaturday - (MAX_WEEKS * 7 - 1) * MS_PER_DAY;
    minMs = Math.max(startSunday, capMs);

    // One scale for both grids: the busiest single day on either side sets level 4.
    const max = Math.max(0, ...before.values(), ...after.values());

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between">
                <h2 className="font-medium text-gray-900">Contribution preview</h2>

                <div className="flex items-center gap-1 text-sm text-gray-400">
                    <span>Less</span>
                    {SHADES.map((shade) => (
                        <span key={shade} className={`h-3 w-3 rounded-sm ${shade}`} />
                    ))}
                    <span>More</span>
                </div>
            </div>

            <Grid label="before" counts={before} startMs={minMs} endMs={endSaturday} max={max} />
            <Grid label="after" counts={after} startMs={minMs} endMs={endSaturday} max={max} />
        </div>
    );
}
