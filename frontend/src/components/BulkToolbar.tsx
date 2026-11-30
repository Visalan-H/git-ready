import type { Commit, Edits } from '../lib/github';
import { applyZone, parseOffset, shiftIso } from '../lib/dates';
import { effectiveAuthor, knownIdentities, sameIdentity } from '../lib/authors';
import { AuthorPicker } from './AuthorPicker';

const TIMEZONE_PRESETS = [
    { label: 'IST', offset: '+05:30' },
    { label: 'UTC', offset: '+00:00' },
    { label: 'EST', offset: '-05:00' },
    { label: 'PST', offset: '-08:00' },
    { label: 'CET', offset: '+01:00' },
];

// Acts only on `selectedShas`. With nothing selected the buttons stay off.
export function BulkToolbar({
    commits,
    edits,
    onEditDate,
    onEditAuthor,
    disabled,
    selectedShas,
    onSelectShas,
}: {
    commits: Commit[];
    edits: Edits;
    onEditDate: (sha: string, iso: string) => void;
    onEditAuthor: (sha: string, name: string, email: string) => void;
    disabled: boolean;
    selectedShas: Set<string>;
    onSelectShas: (shas: Set<string>) => void;
}) {
    const iso = (commit: Commit) => edits[commit.sha]?.authorDate ?? commit.commit.author.date;

    const changedDates = commits.filter((c) => edits[c.sha]?.authorDate !== undefined);
    const changedAuthors = commits.filter(
        (c) => edits[c.sha]?.authorName !== undefined || edits[c.sha]?.authorEmail !== undefined,
    );

    // Squashed commits take their survivor's author, so author edits skip them.
    const activeSelected = commits.filter((c) => selectedShas.has(c.sha));
    const none = activeSelected.length === 0;
    const authorTargets = activeSelected.filter((c) => !edits[c.sha]?.squash);

    // One shared author shows as the current pick; a mix shows as "mixed."
    const selectedAuthors = authorTargets.map((c) => effectiveAuthor(c, edits));
    const shared = selectedAuthors.length > 0 && selectedAuthors.every((a) => sameIdentity(a, selectedAuthors[0]))
        ? selectedAuthors[0]
        : undefined;

    function applyTimezone(offsetStr: string) {
        const parsed = parseOffset(offsetStr);
        if (disabled || none || parsed === null) return;
        for (const c of activeSelected) {
            onEditDate(c.sha, applyZone(iso(c), parsed));
        }
    }

    function shiftTime(minutes: number) {
        if (disabled || none) return;
        for (const c of activeSelected) {
            onEditDate(c.sha, shiftIso(iso(c), minutes));
        }
    }

    function setAuthor(name: string, email: string) {
        if (disabled || none) return;
        for (const c of authorTargets) {
            // A commit already written as this identity keeps its own spelling, which
            // also drops any author edit staged on it earlier.
            const original = c.commit.author;
            if (sameIdentity(original, { name, email })) onEditAuthor(c.sha, original.name, original.email);
            else onEditAuthor(c.sha, name, email);
        }
    }

    function revertDates() {
        if (disabled) return;
        for (const c of commits) {
            onEditDate(c.sha, c.commit.author.date);
        }
    }

    function revertAuthors() {
        if (disabled) return;
        for (const c of changedAuthors) {
            onEditAuthor(c.sha, c.commit.author.name, c.commit.author.email);
        }
    }

    const nudgeBtn = 'h-[30px] rounded-[7px] border border-line2 bg-panel2 px-2.5 font-mono text-xs text-mute transition-colors hover:text-text cursor-pointer disabled:opacity-40 disabled:pointer-events-none disabled:cursor-not-allowed';
    const rowLabel = 'w-full sm:w-14 shrink-0 text-[11px] text-mute';

    return (
        <div className={`flex flex-col gap-3 rounded-[10px] border border-acc-line bg-panel p-3.5 shadow-float ${disabled ? 'opacity-60 pointer-events-none' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 text-xs">
                    <span className="font-semibold text-text">
                        Bulk edit
                    </span>
                    <span className="rounded-full bg-acc-soft px-2 py-0.5 text-[11.5px] text-acc-txt">
                        {none ? 'none selected' : `${activeSelected.length} selected`}
                    </span>
                    {none && <span className="text-[11px] text-faint">Select commits first</span>}
                </div>

                {!none && (
                    <button
                        type="button"
                        onClick={() => onSelectShas(new Set())}
                        className="relative text-mute hover:text-text underline text-[11px] cursor-pointer before:absolute before:-inset-x-2 before:-inset-y-1.5 before:content-[''] pointer-coarse:before:-inset-y-3"
                    >
                        Clear selection
                    </button>
                )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
                <span className={rowLabel}>Date</span>
                {/* Always shows the placeholder, so picking any zone is a change and
                    applies, including the same zone twice in a row. */}
                <select
                    value=""
                    onChange={(e) => applyTimezone(e.target.value)}
                    aria-label="Timezone"
                    disabled={disabled || none}
                    className="mr-2 h-[30px] rounded-[7px] border border-line2 bg-panel2 px-2 text-xs text-text cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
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
                {/* Grouped so the nudges wrap together on narrow screens. */}
                <div className="flex items-center gap-1.5">
                    <button type="button" disabled={disabled || none} onClick={() => shiftTime(-24 * 60)} className={nudgeBtn} title="1 day earlier" aria-label="Move 1 day earlier">−1d</button>
                    <button type="button" disabled={disabled || none} onClick={() => shiftTime(-60)} className={nudgeBtn} title="1 hour earlier" aria-label="Move 1 hour earlier">−1h</button>
                    <button type="button" disabled={disabled || none} onClick={() => shiftTime(60)} className={nudgeBtn} title="1 hour later" aria-label="Move 1 hour later">+1h</button>
                    <button type="button" disabled={disabled || none} onClick={() => shiftTime(24 * 60)} className={nudgeBtn} title="1 day later" aria-label="Move 1 day later">+1d</button>
                </div>

                {changedDates.length > 0 && (
                    <button
                        type="button"
                        onClick={revertDates}
                        className="ml-auto text-xs text-bad hover:text-bad underline cursor-pointer"
                    >
                        Revert {changedDates.length} {changedDates.length === 1 ? 'date' : 'dates'}
                    </button>
                )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
                <span className={rowLabel}>Author</span>
                <AuthorPicker
                    identities={knownIdentities(commits, edits)}
                    current={shared}
                    disabled={disabled || authorTargets.length === 0}
                    onPick={(who) => setAuthor(who.name, who.email)}
                    trigger={
                        <button
                            type="button"
                            disabled={disabled || authorTargets.length === 0}
                            className="inline-flex h-[30px] items-center gap-1.5 rounded-[7px] border border-line2 bg-panel2 px-2.5 text-xs text-text cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                            <span className="font-medium truncate max-w-[200px]">
                                {shared ? shared.name : 'Mixed authors'}
                            </span>
                            <span className="text-faint">▾</span>
                        </button>
                    }
                />
                {authorTargets.length < activeSelected.length && (
                    <span className="text-[11px] text-faint">
                        skips {activeSelected.length - authorTargets.length} squashed
                    </span>
                )}

                {changedAuthors.length > 0 && (
                    <button
                        type="button"
                        onClick={revertAuthors}
                        className="ml-auto text-xs text-bad hover:text-bad underline cursor-pointer"
                    >
                        Revert {changedAuthors.length} {changedAuthors.length === 1 ? 'author' : 'authors'}
                    </button>
                )}
            </div>
        </div>
    );
}
