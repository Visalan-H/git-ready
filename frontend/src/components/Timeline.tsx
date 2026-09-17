import { useMemo, useState } from 'react';
import type { Commit, Edits } from '../lib/github';
import { applyZone, hourOf, isoAt, offsetOf, parseOffset, shiftIso } from '../lib/dates';
import { Button } from './ui/button';

function wallMsOf(iso: string): number {
    return Date.parse(iso) + offsetOf(iso) * 60_000;
}

function pad(n: number): string {
    return String(n).padStart(2, '0');
}

/** `datetime-local` wants "YYYY-MM-DDTHH:mm" in the offset the date already carries. */
function toPickerValue(iso: string): string {
    const wall = new Date(wallMsOf(iso));
    return `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}T${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`;
}

/** The reverse: a picker value plus the offset to keep, back into a real ISO string. */
function fromPickerValue(value: string, offsetMinutes: number): string | null {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
    if (!match) return null;
    const [, y, mo, d, h, mi] = match.map(Number) as unknown as number[];
    const wallMs = Date.UTC(y, mo - 1, d, h, mi, 0);
    return isoAt(wallMs - offsetMinutes * 60_000, offsetMinutes);
}

const TIMEZONE_PRESETS = [
    { label: 'IST', offset: '+05:30' },
    { label: 'UTC', offset: '+00:00' },
    { label: 'EST', offset: '-05:00' },
    { label: 'PST', offset: '-08:00' },
    { label: 'CET', offset: '+01:00' },
];

function timeOfDayLabel(hour: number): { label: string; isOffHours: boolean } {
    if (hour >= 1 && hour <= 5) return { label: 'late night', isOffHours: true };
    if (hour >= 6 && hour < 12) return { label: 'morning', isOffHours: false };
    if (hour >= 12 && hour < 18) return { label: 'afternoon', isOffHours: false };
    if (hour >= 18 && hour < 23) return { label: 'evening', isOffHours: false };
    return { label: 'late night', isOffHours: true };
}

export function Timeline({
    commits,
    edits,
    onEditDate,
    disabled,
}: {
    commits: Commit[];
    edits: Edits;
    onEditDate: (sha: string, iso: string) => void;
    disabled: boolean;
}) {
    const [selectedShas, setSelectedShas] = useState<Set<string>>(new Set());
    const [focusedSha, setFocusedSha] = useState<string | null>(commits[0]?.sha ?? null);
    const [zoneChoice, setZoneChoice] = useState('+05:30');

    const iso = (commit: Commit) => edits[commit.sha]?.authorDate ?? commit.commit.author.date;

    // Timeline time bounds
    const walls = commits.map((c) => wallMsOf(iso(c)));
    let axisMin = Math.min(...walls);
    let axisMax = Math.max(...walls);
    if (axisMin === axisMax) {
        axisMin -= 12 * 60 * 60_000;
        axisMax += 12 * 60 * 60_000;
    } else {
        const pad = (axisMax - axisMin) * 0.06;
        axisMin -= pad;
        axisMax += pad;
    }
    const spanMs = Math.max(1, axisMax - axisMin);
    const fractionOf = (wall: number) => Math.max(0.02, Math.min(0.98, (wall - axisMin) / spanMs));

    const offHoursCommits = useMemo(() => {
        return commits.filter((c) => {
            const h = hourOf(iso(c));
            return h >= 1 && h <= 5;
        });
    }, [commits, edits]);

    const changedCommits = useMemo(() => {
        return commits.filter((c) => edits[c.sha]?.authorDate !== undefined);
    }, [commits, edits]);

    const activeSelected = selectedShas.size > 0
        ? commits.filter((c) => selectedShas.has(c.sha))
        : commits;

    const focusedCommit = commits.find((c) => c.sha === focusedSha) ?? commits[0] ?? null;
    const focusedIso = focusedCommit ? iso(focusedCommit) : '';
    const focusedOrigIso = focusedCommit ? focusedCommit.commit.author.date : '';
    const isFocusedModified = focusedCommit ? edits[focusedCommit.sha]?.authorDate !== undefined : false;
    const focusedTimeOfDay = focusedCommit ? timeOfDayLabel(hourOf(focusedIso)) : null;

    function toggleSelect(sha: string) {
        setFocusedSha(sha);
        setSelectedShas((prev) => {
            const next = new Set(prev);
            if (next.has(sha)) next.delete(sha);
            else next.add(sha);
            return next;
        });
    }

    function selectAll() {
        setSelectedShas(new Set(commits.map((c) => c.sha)));
    }

    function selectNightCommits() {
        setSelectedShas(new Set(offHoursCommits.map((c) => c.sha)));
        if (offHoursCommits[0]) setFocusedSha(offHoursCommits[0].sha);
    }

    function clearSelection() {
        setSelectedShas(new Set());
    }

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

    function normalizeWorkingHours() {
        if (disabled) return;
        for (const c of activeSelected) {
            const currentIso = iso(c);
            const h = hourOf(currentIso);
            if (h >= 1 && h <= 5) {
                const deltaMin = (10 - h) * 60 + 30;
                onEditDate(c.sha, shiftIso(currentIso, deltaMin));
            }
        }
    }

    function setFocusedDateTime(value: string) {
        if (!focusedCommit || disabled) return;
        const next = fromPickerValue(value, offsetOf(focusedIso));
        if (next) onEditDate(focusedCommit.sha, next);
    }

    function resetFocused() {
        if (!focusedCommit || disabled) return;
        onEditDate(focusedCommit.sha, focusedCommit.commit.author.date);
    }

    function resetAll() {
        if (disabled) return;
        for (const c of commits) {
            onEditDate(c.sha, c.commit.author.date);
        }
    }

    if (!commits.length) {
        return (
            <div className="p-8 text-center text-xs text-ink-faint dark:text-on-dark-faint border border-dashed border-hairline dark:border-hairline-dark rounded-lg">
                No commits to display on timeline.
            </div>
        );
    }

    const axisTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({
        frac: f,
        label: new Date(axisMin + f * spanMs).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
        }),
    }));

    const nudgeBtn = 'px-2.5 py-1.5 rounded-md text-xs font-mono bg-canvas-soft dark:bg-primary-deep border border-hairline dark:border-hairline-dark hover:bg-hairline/60 dark:hover:bg-hairline-strong text-ink dark:text-on-primary transition-colors cursor-pointer';

    return (
        <div className={`flex flex-col gap-4 ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
            {/* Header & Stats Strip */}
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline dark:border-hairline-dark pb-3">
                <div className="flex items-baseline gap-3">
                    <h2 className="section-eyebrow text-ink-mute dark:text-on-dark-mute">
                        Timeline & Date Changer
                    </h2>
                    {changedCommits.length > 0 && (
                        <span className="text-xs font-mono font-medium text-amber-600 dark:text-amber-400">
                            {changedCommits.length} staged {changedCommits.length === 1 ? 'date' : 'dates'}
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-2 text-xs">
                    {offHoursCommits.length > 0 && (
                        <button
                            type="button"
                            onClick={selectNightCommits}
                            className="px-2 py-0.5 rounded font-mono text-[11px] bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-colors cursor-pointer"
                        >
                            {offHoursCommits.length} late-night (1–5 AM)
                        </button>
                    )}
                    <span className="text-ink-faint dark:text-on-dark-faint text-[11px]">
                        {selectedShas.size > 0 ? `${selectedShas.size} selected` : 'All commits targeted'}
                    </span>
                    {selectedShas.size > 0 ? (
                        <button
                            type="button"
                            onClick={clearSelection}
                            className="text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary underline text-[11px] cursor-pointer"
                        >
                            clear
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={selectAll}
                            className="text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary underline text-[11px] cursor-pointer"
                        >
                            select all
                        </button>
                    )}
                </div>
            </div>

            {/* Interactive Timeline Track */}
            <div className="flex flex-col gap-1.5">
                <div className="relative w-full h-24 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas-soft/80 dark:bg-primary-deep/80 select-none overflow-hidden p-2">
                    <div className="absolute inset-0 pointer-events-none">
                        {axisTicks.map((t) => (
                            <div
                                key={t.frac}
                                className="absolute top-0 bottom-0 w-px bg-hairline/60 dark:bg-hairline-dark/60"
                                style={{ left: `${t.frac * 100}%` }}
                            />
                        ))}
                    </div>

                    <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 h-0.5 bg-hairline dark:bg-hairline-strong pointer-events-none" />

                    {commits.map((commit) => {
                        const current = iso(commit);
                        const wall = wallMsOf(current);
                        const left = `${fractionOf(wall) * 100}%`;
                        const changed = edits[commit.sha]?.authorDate !== undefined;
                        const isSelected = selectedShas.has(commit.sha);
                        const isFocused = focusedSha === commit.sha;
                        const h = hourOf(current);
                        const isNight = h >= 1 && h <= 5;
                        const short = commit.sha.slice(0, 7);

                        return (
                            <button
                                key={commit.sha}
                                type="button"
                                onClick={() => toggleSelect(commit.sha)}
                                title={`${short} · ${new Date(current).toLocaleString()} (${h}:00)`}
                                className="group absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center z-10 cursor-pointer p-1 focus:outline-none"
                                style={{ left }}
                            >
                                <span
                                    className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-mono transition-transform group-hover:scale-125 ${
                                        isFocused
                                            ? 'ring-2 ring-teal-mid dark:ring-teal-bright ring-offset-2 ring-offset-canvas dark:ring-offset-primary'
                                            : ''
                                    } ${
                                        changed
                                            ? 'bg-amber-500 text-white font-bold'
                                            : isNight
                                            ? 'bg-rose-500/80 text-white'
                                            : isSelected
                                            ? 'bg-primary dark:bg-on-primary text-canvas dark:text-primary font-bold'
                                            : 'bg-canvas dark:bg-primary-raised border-2 border-hairline-strong dark:border-hairline-dark'
                                    }`}
                                />
                                <span
                                    className={`mt-1 font-mono text-[9px] whitespace-nowrap ${
                                        isFocused
                                            ? 'font-bold text-ink dark:text-on-primary'
                                            : changed
                                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                            : isNight
                                            ? 'text-rose-500'
                                            : 'text-ink-faint dark:text-on-dark-faint'
                                    }`}
                                >
                                    {short}
                                </span>
                            </button>
                        );
                    })}
                </div>

                <div className="relative h-4 w-full">
                    {axisTicks.map((t) => (
                        <span
                            key={t.frac}
                            className="absolute -translate-x-1/2 font-mono text-[10px] tabular-nums text-ink-faint dark:text-on-dark-faint"
                            style={{ left: `${t.frac * 100}%` }}
                        >
                            {t.label}
                        </span>
                    ))}
                </div>
            </div>

            {/* Edit dates: one panel, one job */}
            <div className="flex flex-col gap-3 p-4 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel">
                <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-ink-mute dark:text-on-dark-mute">
                        Edit dates
                    </span>
                    <span className="text-[11px] font-mono text-ink-faint dark:text-on-dark-faint">
                        {selectedShas.size ? `${selectedShas.size} commits` : `all ${commits.length}`}
                    </span>
                </div>

                {focusedCommit && (
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 font-mono text-xs">
                        <span className="truncate text-ink dark:text-on-dark-mute">
                            {focusedCommit.sha.slice(0, 7)} · {focusedCommit.commit.message.split('\n')[0]}
                        </span>
                        <span className={focusedTimeOfDay?.isOffHours ? 'text-rose-500' : 'text-ink-faint dark:text-on-dark-faint'}>
                            {focusedTimeOfDay?.label}
                            {isFocusedModified && (
                                <>
                                    {' '}· was {focusedOrigIso}{' '}
                                    <button type="button" onClick={resetFocused} className="underline cursor-pointer hover:text-ink dark:hover:text-on-primary" title="Revert this commit's date">
                                        revert
                                    </button>
                                </>
                            )}
                        </span>
                    </div>
                )}

                <div className="flex flex-wrap items-end gap-3">
                    <label className="flex flex-col gap-1">
                        <span className="text-[11px] text-ink-mute dark:text-on-dark-mute">Date &amp; time (this commit)</span>
                        <input
                            type="datetime-local"
                            value={focusedIso ? toPickerValue(focusedIso) : ''}
                            onChange={(e) => setFocusedDateTime(e.target.value)}
                            disabled={!focusedCommit}
                            className="h-9 rounded-md border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel px-2.5 text-sm font-mono text-ink dark:text-on-primary focus-visible:border-teal-mid dark:focus-visible:border-teal-bright focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-mid dark:focus-visible:ring-teal-bright"
                        />
                    </label>

                    <label className="flex flex-col gap-1">
                        <span className="text-[11px] text-ink-mute dark:text-on-dark-mute">Timezone ({selectedShas.size ? 'selection' : 'all'})</span>
                        <select
                            value={zoneChoice}
                            onChange={(e) => {
                                setZoneChoice(e.target.value);
                                applyTimezone(e.target.value);
                            }}
                            className="h-9 rounded-md border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel px-2.5 text-sm text-ink dark:text-on-primary cursor-pointer focus-visible:border-teal-mid dark:focus-visible:border-teal-bright focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-mid dark:focus-visible:ring-teal-bright"
                        >
                            {TIMEZONE_PRESETS.map((p) => (
                                <option key={p.offset} value={p.offset}>
                                    {p.label} ({p.offset})
                                </option>
                            ))}
                        </select>
                    </label>

                    <span className="text-[11px] text-ink-faint dark:text-on-dark-faint pb-2">
                        fixes an empty contribution graph caused by UTC
                    </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-hairline dark:border-hairline-dark">
                    <span className="text-[11px] text-ink-mute dark:text-on-dark-mute mr-1">Nudge ({selectedShas.size ? 'selection' : 'all'}):</span>
                    <button type="button" onClick={() => shiftTime(-24 * 60)} className={nudgeBtn} title="1 day earlier">−1d</button>
                    <button type="button" onClick={() => shiftTime(-60)} className={nudgeBtn} title="1 hour earlier">−1h</button>
                    <button type="button" onClick={() => shiftTime(60)} className={nudgeBtn} title="1 hour later">+1h</button>
                    <button type="button" onClick={() => shiftTime(24 * 60)} className={nudgeBtn} title="1 day later">+1d</button>

                    <Button variant="outline" size="sm" onClick={normalizeWorkingHours} className="h-7 text-xs ml-2">
                        Fix late-night commits
                    </Button>

                    {changedCommits.length > 0 && (
                        <button
                            type="button"
                            onClick={resetAll}
                            className="ml-auto text-xs text-rose-500 hover:text-rose-600 underline cursor-pointer"
                        >
                            Revert all
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
