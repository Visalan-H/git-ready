import type { Commit, Edits } from '../lib/github';
import { applyZone, parseOffset, shiftIso } from '../lib/dates';

const TIMEZONE_PRESETS = [
    { label: 'IST', offset: '+05:30' },
    { label: 'UTC', offset: '+00:00' },
    { label: 'EST', offset: '-05:00' },
    { label: 'PST', offset: '-08:00' },
    { label: 'CET', offset: '+01:00' },
];

/**
 * Bulk date operations for a selected set of commits. Selection and per-commit editing
 * live in the commit list itself; this bar only ever acts on `selectedShas`, or every
 * commit when nothing is selected, so it never needs its own picture of "which one."
 */
export function DateBulkToolbar({
    commits,
    edits,
    onEditDate,
    disabled,
    selectedShas,
    onSelectShas,
}: {
    commits: Commit[];
    edits: Edits;
    onEditDate: (sha: string, iso: string) => void;
    disabled: boolean;
    selectedShas: Set<string>;
    onSelectShas: (shas: Set<string>) => void;
}) {
    const iso = (commit: Commit) => edits[commit.sha]?.authorDate ?? commit.commit.author.date;

    const changedCommits = commits.filter((c) => edits[c.sha]?.authorDate !== undefined);

    const activeSelected = selectedShas.size > 0
        ? commits.filter((c) => selectedShas.has(c.sha))
        : commits;

    function applyTimezone(offsetStr: string) {
        const parsed = parseOffset(offsetStr);
        if (disabled || parsed === null) return;
        for (const c of activeSelected) {
            onEditDate(c.sha, applyZone(iso(c), parsed));
        }
    }

    function shiftTime(minutes: number) {
        if (disabled) return;
        for (const c of activeSelected) {
            onEditDate(c.sha, shiftIso(iso(c), minutes));
        }
    }

    function resetAll() {
        if (disabled) return;
        for (const c of commits) {
            onEditDate(c.sha, c.commit.author.date);
        }
    }

    const nudgeBtn = 'px-2.5 py-1.5 rounded-md text-xs font-mono bg-canvas-soft dark:bg-primary-deep border border-hairline dark:border-hairline-dark hover:bg-hairline/60 dark:hover:bg-hairline-strong text-ink dark:text-on-primary transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none';

    return (
        <div className={`flex flex-col gap-3 p-3.5 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 text-xs">
                    <span className="font-semibold uppercase tracking-wider text-ink-mute dark:text-on-dark-mute">
                        Bulk date edit
                    </span>
                    <span className="text-ink-faint dark:text-on-dark-faint text-[11px]">
                        {selectedShas.size > 0 ? `${selectedShas.size} selected` : `all ${commits.length}`}
                    </span>
                    {changedCommits.length > 0 && (
                        <span className="font-mono font-medium text-amber-600 dark:text-amber-400">
                            {changedCommits.length} staged {changedCommits.length === 1 ? 'date' : 'dates'}
                        </span>
                    )}
                </div>

                {selectedShas.size > 0 && (
                    <button
                        type="button"
                        onClick={() => onSelectShas(new Set())}
                        className="text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary underline text-[11px] cursor-pointer"
                    >
                        clear selection
                    </button>
                )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
                <label className="flex items-center gap-1.5 mr-2">
                    <span className="text-[11px] text-ink-mute dark:text-on-dark-mute">Timezone</span>
                    {/* Always shows the placeholder, so picking any zone is a change and
                        applies, including the same zone twice in a row. */}
                    <select
                        value=""
                        onChange={(e) => applyTimezone(e.target.value)}
                        className="h-8 rounded-md border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel px-2 text-xs text-ink dark:text-on-primary cursor-pointer focus-visible:border-teal-mid dark:focus-visible:border-teal-bright focus-visible:outline-none"
                    >
                        <option value="" disabled>
                            Set zone…
                        </option>
                        {TIMEZONE_PRESETS.map((p) => (
                            <option key={p.offset} value={p.offset}>
                                {p.label} ({p.offset})
                            </option>
                        ))}
                    </select>
                </label>

                <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-ink-mute dark:text-on-dark-mute mr-1">Nudge:</span>
                    <button type="button" onClick={() => shiftTime(-24 * 60)} className={nudgeBtn} title="1 day earlier">−1d</button>
                    <button type="button" onClick={() => shiftTime(-60)} className={nudgeBtn} title="1 hour earlier">−1h</button>
                    <button type="button" onClick={() => shiftTime(60)} className={nudgeBtn} title="1 hour later">+1h</button>
                    <button type="button" onClick={() => shiftTime(24 * 60)} className={nudgeBtn} title="1 day later">+1d</button>
                </div>

                {changedCommits.length > 0 && (
                    <button
                        type="button"
                        onClick={resetAll}
                        className="ml-auto text-xs text-rose-500 hover:text-rose-600 underline cursor-pointer"
                    >
                        Revert all dates
                    </button>
                )}
            </div>

            <p className="text-[11px] text-ink-faint dark:text-on-dark-faint">
                Nudges and the timezone shift apply to the selected commits.
            </p>
        </div>
    );
}
