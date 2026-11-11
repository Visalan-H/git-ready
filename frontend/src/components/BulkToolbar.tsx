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

/**
 * Bulk date and author operations for a selected set of commits. Selection and
 * per-commit editing live in the commit list itself; this bar only ever acts on
 * `selectedShas`, or every commit when nothing is selected, so it never needs its own
 * picture of "which one."
 */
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
    const activeSelected = selectedShas.size > 0
        ? commits.filter((c) => selectedShas.has(c.sha))
        : commits;
    const authorTargets = activeSelected.filter((c) => !edits[c.sha]?.squash);

    // One shared author shows as the current pick; a mix shows as "mixed."
    const selectedAuthors = authorTargets.map((c) => effectiveAuthor(c, edits));
    const shared = selectedAuthors.length > 0 && selectedAuthors.every((a) => sameIdentity(a, selectedAuthors[0]))
        ? selectedAuthors[0]
        : undefined;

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

    function setAuthor(name: string, email: string) {
        if (disabled) return;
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

    const nudgeBtn = 'px-2.5 py-1.5 rounded-md text-xs font-mono bg-canvas-soft dark:bg-primary-deep border border-hairline dark:border-hairline-dark hover:bg-hairline/60 dark:hover:bg-hairline-strong text-ink dark:text-on-primary transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none';
    // A label sits above its controls on phones and beside them from sm up.
    const rowLabel = 'w-full sm:w-14 shrink-0 text-[11px] text-ink-mute dark:text-on-dark-mute';

    return (
        <div className={`flex flex-col gap-3 p-3.5 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 text-xs">
                    <span className="font-semibold uppercase tracking-wider text-ink-mute dark:text-on-dark-mute">
                        Bulk edit
                    </span>
                    <span className="text-ink-faint dark:text-on-dark-faint text-[11px]">
                        {selectedShas.size > 0 ? `${selectedShas.size} selected` : `all ${commits.length}`}
                    </span>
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
                <span className={rowLabel}>Date</span>
                {/* Always shows the placeholder, so picking any zone is a change and
                    applies, including the same zone twice in a row. */}
                <select
                    value=""
                    onChange={(e) => applyTimezone(e.target.value)}
                    aria-label="Timezone"
                    className="h-8 mr-2 rounded-md border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel px-2 text-xs text-ink dark:text-on-primary cursor-pointer focus-visible:border-teal-mid dark:focus-visible:border-teal-bright focus-visible:outline-none"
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
                    <button type="button" onClick={() => shiftTime(-24 * 60)} className={nudgeBtn} title="1 day earlier">−1d</button>
                    <button type="button" onClick={() => shiftTime(-60)} className={nudgeBtn} title="1 hour earlier">−1h</button>
                    <button type="button" onClick={() => shiftTime(60)} className={nudgeBtn} title="1 hour later">+1h</button>
                    <button type="button" onClick={() => shiftTime(24 * 60)} className={nudgeBtn} title="1 day later">+1d</button>
                </div>

                {changedDates.length > 0 && (
                    <button
                        type="button"
                        onClick={revertDates}
                        className="ml-auto text-xs text-rose-500 hover:text-rose-600 underline cursor-pointer"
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
                            className="h-8 inline-flex items-center gap-1.5 rounded-md border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel px-2 text-xs text-ink dark:text-on-primary cursor-pointer hover:border-hairline-strong dark:hover:border-on-dark-faint disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <span className="font-medium truncate max-w-[200px]">
                                {shared ? shared.name : 'Mixed authors'}
                            </span>
                            <span className="text-ink-faint dark:text-on-dark-faint">▾</span>
                        </button>
                    }
                />
                {authorTargets.length < activeSelected.length && (
                    <span className="text-[11px] text-ink-faint dark:text-on-dark-faint">
                        skips {activeSelected.length - authorTargets.length} squashed
                    </span>
                )}

                {changedAuthors.length > 0 && (
                    <button
                        type="button"
                        onClick={revertAuthors}
                        className="ml-auto text-xs text-rose-500 hover:text-rose-600 underline cursor-pointer"
                    >
                        Revert {changedAuthors.length} {changedAuthors.length === 1 ? 'author' : 'authors'}
                    </button>
                )}
            </div>
        </div>
    );
}
