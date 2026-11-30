import type { Commit, Edits } from './github';
import { authorDate, dayKey } from './dates';

export const MS_PER_DAY = 86_400_000;

export function dayToMs(key: string): number {
    return Date.parse(`${key}T00:00:00Z`);
}

export function msToDay(ms: number): string {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function bucket(commits: Commit[], edits: Edits): Map<string, number> {
    const counts = new Map<string, number>();
    for (const commit of commits) {
        // A squashed commit folds into its neighbour and never reaches GitHub.
        if (edits[commit.sha]?.squash) continue;
        const iso = authorDate(commit, edits[commit.sha]?.authorDate);
        const key = dayKey(iso);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}

export function countToLevel(count: number, max: number): number {
    if (count === 0 || max === 0) return 0;
    return Math.min(4, Math.ceil((count / max) * 4));
}

/** Heat levels 0 to 4 for the last `weeks` weeks, ending with the week of the newest commit. */
export function miniGrid(commits: Commit[], edits: Edits, weeks: number): number[][] {
    const before = bucket(commits, {});
    const counts = bucket(commits, edits);
    const max = Math.max(0, ...before.values(), ...counts.values());
    const days = [...before.keys(), ...counts.keys()].map(dayToMs);
    const newest = days.length ? Math.max(...days) : 0;
    const lastSaturday = newest + (6 - new Date(newest).getUTCDay()) * MS_PER_DAY;
    const firstSunday = lastSaturday - (weeks * 7 - 1) * MS_PER_DAY;

    return Array.from({ length: weeks }, (_, w) =>
        Array.from({ length: 7 }, (_, d) =>
            countToLevel(counts.get(msToDay(firstSunday + (w * 7 + d) * MS_PER_DAY)) ?? 0, max),
        ),
    );
}

export interface GraphSummary {
    total: number;
    busiest: { day: string; count: number } | null;
    months: { month: string; count: number }[];
}

/** Totals for people who cannot see the squares: all commits, the busiest day and a count per month. */
export function summarize(counts: Map<string, number>): GraphSummary {
    let total = 0;
    let busiest: GraphSummary['busiest'] = null;
    const perMonth = new Map<string, number>();
    for (const [day, count] of counts) {
        total += count;
        if (!busiest || count > busiest.count) busiest = { day, count };
        const month = day.slice(0, 7);
        perMonth.set(month, (perMonth.get(month) ?? 0) + count);
    }
    const months = [...perMonth]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, count]) => ({ month, count }));
    return { total, busiest, months };
}
