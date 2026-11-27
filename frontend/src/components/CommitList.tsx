import { useState } from 'react';
import {
    apiError,
    fetchCommitPatch,
    suggestMessage,
    type Commit,
    type Edits,
    type Patch,
} from '../lib/github';
import { fromPickerValue, offsetOf, toPickerValue } from '../lib/dates';
import { effectiveAuthor, knownIdentities } from '../lib/authors';
import { AuthorPicker } from './AuthorPicker';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { AutoTextarea, Input } from './ui/input';
import { DateTimePicker } from './ui/date-time-picker';
import { useLatest } from '../hooks/useLatest';
import {
    body,
    childrenOf,
    foldNotes,
    LONG_BODY,
    runMembers,
    squashBlock,
    subject,
    survivorMap,
    withSubject,
    type SquashBlock,
} from '../lib/messages';

// Diffs and suggestions keep separate state: sharing one slot let a suggestion wipe a
// loaded diff, and labelled a failed diff as a failed suggestion.
type Suggesting = 'loading' | { error: string } | { offer: string };
type DiffState = 'loading' | { error: string } | { patch: Patch };

const SQUASH_BLOCKED: Record<SquashBlock, string> = {
    tip: 'The newest commit has nothing newer to fold into',
    merge: 'A merge commit cannot be squashed',
    fork: 'Two branches start from this commit, so it cannot fold into one of them',
};

export function CommitList({
    commits,
    history = commits,
    edits,
    onEdit,
    onEditDate,
    onEditAuthor,
    onSquash = () => {},
    disabled,
    fullName,
    selectedShas,
    onToggleSelect,
}: {
    commits: Commit[];
    // The whole branch. `commits` may be a filtered slice, but squash targets
    // depend on real neighbours, so fold math always runs on the full history.
    history?: Commit[];
    edits: Edits;
    onEdit: (sha: string, message: string) => void;
    onEditDate: (sha: string, iso: string) => void;
    onEditAuthor: (sha: string, name: string, email: string) => void;
    onSquash?: (sha: string, squash: boolean) => void;
    disabled: boolean;
    fullName: string;
    selectedShas: Set<string>;
    onToggleSelect: (sha: string) => void;
}) {
    const [suggesting, setSuggesting] = useState<Record<string, Suggesting>>({});
    const [diffs, setDiffs] = useState<Record<string, DiffState>>({});
    const [copiedSha, setCopiedSha] = useState<string | null>(null);
    const [openDiffs, setOpenDiffs] = useState<Record<string, boolean>>({});
    // Rows the user expanded or collapsed by hand. A row absent here follows its default.
    const [openBodies, setOpenBodies] = useState<Record<string, boolean>>({});
    const latestEdits = useLatest(edits);

    function copySha(sha: string) {
        navigator.clipboard.writeText(sha);
        setCopiedSha(sha);
        setTimeout(() => setCopiedSha(null), 1500);
    }

    const survivors = survivorMap(history, edits);
    const children = childrenOf(history);
    const identities = knownIdentities(history, edits);

    // Each commit folded into a survivor leaves a "- subject" line in the survivor's
    // message. Toggling squash can move several commits between survivors (unsquashing
    // one splits its run in two), so diff the before and after survivor maps and move
    // exactly the lines of the commits that changed hands.
    function toggleSquash(sha: string, squash: boolean) {
        onSquash(sha, squash);

        const before = survivors;
        const after = survivorMap(history, { ...edits, [sha]: { ...edits[sha], squash } });
        const notes = new Map<string, { add: string[]; remove: string[] }>();
        const notesFor = (survivorSha: string) => {
            if (!notes.has(survivorSha)) notes.set(survivorSha, { add: [], remove: [] });
            return notes.get(survivorSha)!;
        };

        for (const commit of history) {
            const from = before.get(commit.sha);
            const to = after.get(commit.sha);
            if (from === to) continue;

            const line = `- ${subject(edits[commit.sha]?.message ?? commit.commit.message)}`;
            if (from && from !== commit.sha) notesFor(from).remove.push(line);
            if (to && to !== commit.sha) notesFor(to).add.push(line);
        }

        for (const [survivorSha, { add, remove }] of notes) {
            const survivor = history.find((c) => c.sha === survivorSha);
            if (!survivor) continue;

            const original = survivor.commit.message;
            const next = foldNotes(edits[survivorSha]?.message ?? original, add, remove);
            // Removing the last note should land back on the untouched message, so the
            // survivor stops counting as edited.
            onEdit(survivorSha, next === original.trimEnd() ? original : next);
        }
    }

    async function toggleDiff(sha: string) {
        const isOpen = !!openDiffs[sha];
        setOpenDiffs((prev) => ({ ...prev, [sha]: !isOpen }));

        const current = diffs[sha];
        if (isOpen || current === 'loading' || (current && 'patch' in current)) return;

        setDiffs((prev) => ({ ...prev, [sha]: 'loading' }));
        try {
            const patch = await fetchCommitPatch(fullName, sha);
            setDiffs((prev) => ({ ...prev, [sha]: { patch } }));
        } catch (err) {
            setDiffs((prev) => ({ ...prev, [sha]: { error: apiError(err) } }));
        }
    }

    function clearSuggesting(sha: string) {
        setSuggesting((prev) => {
            const next = { ...prev };
            delete next[sha];
            return next;
        });
    }

    async function suggest(sha: string) {
        if (disabled) return;
        const before = edits[sha]?.message;
        setSuggesting((prev) => ({ ...prev, [sha]: 'loading' }));

        try {
            const suggestion = await suggestMessage(fullName, sha);
            // The textarea stays editable while the suggestion loads. If the user typed in
            // the meantime, offer the suggestion instead of overwriting their text.
            if (latestEdits.current[sha]?.message !== before) {
                setSuggesting((prev) => ({ ...prev, [sha]: { offer: suggestion.message } }));
                return;
            }
            onEdit(sha, suggestion.message);
            clearSuggesting(sha);
        } catch (err) {
            setSuggesting((prev) => ({ ...prev, [sha]: { error: apiError(err) } }));
        }
    }

    return (
        <ul className="flex flex-col gap-2">
            {commits.map((commit) => {
                const edit = edits[commit.sha];
                const original = commit.commit.message;
                const value = edit?.message ?? original;
                const changed = edit?.message !== undefined;
                const squashed = edit?.squash === true;
                const block = squashBlock(commit, children);
                // A commit already squashed stays clickable, so it can always be undone.
                const squashOff = disabled || (block !== null && !squashed);
                const survivorSha = survivors.get(commit.sha);
                const hasRun = !squashed && runMembers(history, survivors, commit.sha).length > 0;
                const runSize = runMembers(history, survivors, commit.sha).length;
                const state = suggesting[commit.sha];
                const diff = diffs[commit.sha];
                const diffOpen = !!openDiffs[commit.sha];
                const currentDate = edit?.authorDate ?? commit.commit.author.date;
                const dateChanged = edit?.authorDate !== undefined;
                const isSelected = selectedShas.has(commit.sha);
                const author = effectiveAuthor(commit, edits);
                const authorChanged = edit?.authorName !== undefined || edit?.authorEmail !== undefined;
                const bodyText = body(value);
                const bodyLines = bodyText ? bodyText.split('\n').length : 0;
                // Only a long original body folds away. Judging by the original keeps a
                // short message from snapping shut while someone types into it.
                const originalBody = body(original);
                const foldable = originalBody !== '' && originalBody.split('\n').length > LONG_BODY;
                // A changed body opens on its own, so an edit nobody has read, like a
                // suggestion or squash notes, never goes out unseen.
                const bodyOpen = !foldable || (openBodies[commit.sha] ?? bodyText !== originalBody);

                return (
                    <li key={commit.sha}>
                        <div
                            className={`flex flex-col gap-2 rounded-lg border p-3.5 transition-all ${
                                squashed
                                    ? 'border-hairline/60 bg-canvas-soft/40 dark:border-hairline-dark/40 dark:bg-primary-deep/20 opacity-70'
                                    : changed
                                    ? 'border-amber-400/50 bg-amber-400/[0.02] dark:border-amber-500/30'
                                    : 'border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel'
                            }`}
                        >
                            {/* Metadata Header Row. One line on desktop. On phones the
                                identity and diff/squash share the top line, and the date
                                and status pills drop to a second one. */}
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                                <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-none">
                                    {/* Bulk-selection checkbox, separate from squash */}
                                    <input
                                        type="checkbox"
                                        checked={isSelected}
                                        disabled={disabled}
                                        onChange={() => onToggleSelect(commit.sha)}
                                        title="Select for bulk edit"
                                        className="h-3.5 w-3.5 shrink-0 rounded border-hairline-strong accent-teal-mid dark:accent-teal-bright cursor-pointer"
                                    />

                                    {/* Commit SHA with copy action */}
                                    <button
                                        type="button"
                                        onClick={() => copySha(commit.sha)}
                                        className="inline-flex shrink-0 items-center gap-1 font-mono text-xs font-bold text-ink-mute dark:text-on-dark-mute hover:text-ink dark:hover:text-on-primary px-1.5 py-0.5 rounded hover:bg-canvas-soft dark:hover:bg-primary-raised transition-colors cursor-pointer"
                                        title="Copy full SHA"
                                    >
                                        <span>{commit.sha.slice(0, 7)}</span>
                                        {copiedSha === commit.sha && (
                                            <span className="text-[10px] text-teal-mid dark:text-teal-bright font-sans">
                                                copied
                                            </span>
                                        )}
                                    </button>

                                    <span className="text-hairline-strong">·</span>

                                    {/* Author, editable in place. A squashed commit takes its
                                        survivor's author, so its own can't be set. */}
                                    <AuthorPicker
                                        identities={identities}
                                        current={author}
                                        disabled={disabled || squashed}
                                        onPick={(who) => onEditAuthor(commit.sha, who.name, who.email)}
                                        onRevert={
                                            authorChanged
                                                ? () =>
                                                      onEditAuthor(
                                                          commit.sha,
                                                          commit.commit.author.name,
                                                          commit.commit.author.email,
                                                      )
                                                : undefined
                                        }
                                        revertLabel={`Revert to ${commit.commit.author.name}`}
                                        trigger={
                                            <button
                                                type="button"
                                                disabled={disabled || squashed}
                                                title={
                                                    squashed
                                                        ? 'Folds into the commit above and takes its author'
                                                        : authorChanged
                                                          ? `${author.name} <${author.email}>, was ${commit.commit.author.name} <${commit.commit.author.email}>`
                                                          : `${author.name} <${author.email}>`
                                                }
                                                aria-label={`Author for ${commit.sha.slice(0, 7)}`}
                                                className={`inline-flex items-center min-w-0 sm:max-w-xs h-6 rounded border px-1.5 font-medium cursor-pointer disabled:cursor-not-allowed ${
                                                    authorChanged
                                                        ? 'border-amber-400/70 text-amber-700 dark:text-amber-400'
                                                        : 'border-transparent text-ink dark:text-on-dark-mute hover:border-hairline dark:hover:border-hairline-dark'
                                                }`}
                                            >
                                                <span className="truncate">{author.name}</span>
                                            </button>
                                        }
                                    />
                                </div>

                                <div className="order-last sm:order-none basis-full sm:basis-auto flex flex-wrap items-center gap-2 min-w-0">

                                    {/* Date, editable in place */}
                                    <DateTimePicker
                                        value={toPickerValue(currentDate)}
                                        disabled={disabled}
                                        onChange={(next) => {
                                            const iso = fromPickerValue(next, offsetOf(currentDate));
                                            if (iso) onEditDate(commit.sha, iso);
                                        }}
                                        aria-label={`Author date for ${commit.sha.slice(0, 7)}`}
                                        className={
                                            dateChanged
                                                ? 'border-amber-400/70 text-amber-700 dark:text-amber-400'
                                                : 'border-transparent text-ink-faint dark:text-on-dark-faint hover:border-hairline dark:hover:border-hairline-dark'
                                        }
                                    />
                                    {dateChanged && (
                                        <button
                                            type="button"
                                            onClick={() => onEditDate(commit.sha, commit.commit.author.date)}
                                            className="text-[10px] text-ink-faint hover:text-ink dark:text-on-dark-faint dark:hover:text-on-primary underline cursor-pointer"
                                            title="Revert this commit's date"
                                        >
                                            revert date
                                        </button>
                                    )}

                                    {/* Status pills */}
                                    {changed && !squashed && (
                                        <Badge variant="warning" className="text-[10px] font-mono">
                                            edited
                                        </Badge>
                                    )}
                                    {squashed && survivorSha && (
                                        <Badge variant="secondary" className="text-[10px] font-mono">
                                            ↳ folds into ↑ {survivorSha.slice(0, 7)}
                                        </Badge>
                                    )}
                                    {hasRun && (
                                        <Badge variant="success" className="text-[10px] font-mono">
                                            folds {runSize + 1} commits
                                        </Badge>
                                    )}
                                </div>

                                {/* Right: Diff preview toggle and Squash checkbox */}
                                <div className="flex items-center gap-3 shrink-0 ml-auto">
                                    <button
                                        type="button"
                                        onClick={() => toggleDiff(commit.sha)}
                                        className="inline-flex items-center gap-1 text-[11px] font-mono text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary transition-colors cursor-pointer"
                                    >
                                        <span>diff {diffOpen ? '▴' : '▾'}</span>
                                    </button>

                                    <label
                                        title={block && !squashed ? SQUASH_BLOCKED[block] : undefined}
                                        className={`inline-flex items-center gap-1.5 text-[11px] select-none ${
                                            squashOff
                                                ? 'text-ink-faint/60 dark:text-on-dark-faint/60 cursor-not-allowed'
                                                : 'text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary cursor-pointer'
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={squashed}
                                            disabled={squashOff}
                                            onChange={(e) => toggleSquash(commit.sha, e.target.checked)}
                                            className="h-3.5 w-3.5 rounded border-hairline-strong accent-teal-mid dark:accent-teal-bright"
                                        />
                                        <span>{block === 'merge' ? 'merge' : 'squash'}</span>
                                    </label>
                                </div>
                            </div>

                            {/* Commit Message Editor */}
                            {!squashed && (
                                <div className="flex items-start gap-2">
                                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                                        {/* Collapsed rows edit the subject alone; the body opens
                                            on demand and grows to fit, so nothing scrolls. */}
                                        {bodyOpen ? (
                                            <AutoTextarea
                                                value={value}
                                                disabled={disabled}
                                                onChange={(e) => onEdit(commit.sha, e.target.value)}
                                                aria-label={`Message for ${commit.sha.slice(0, 7)}`}
                                                className={`font-mono text-xs leading-normal ${
                                                    changed
                                                        ? 'border-amber-400/70 bg-amber-400/[0.05]'
                                                        : 'border-transparent bg-canvas-soft/50 hover:bg-canvas-soft dark:bg-primary-deep/40 dark:hover:bg-primary-deep/70'
                                                }`}
                                            />
                                        ) : (
                                            <Input
                                                value={subject(value)}
                                                disabled={disabled}
                                                onChange={(e) => onEdit(commit.sha, withSubject(value, e.target.value))}
                                                aria-label={`Subject for ${commit.sha.slice(0, 7)}`}
                                                className={`h-8 font-mono text-xs ${
                                                    changed
                                                        ? 'border-amber-400/70 bg-amber-400/[0.05]'
                                                        : 'border-transparent bg-canvas-soft/50 hover:bg-canvas-soft dark:bg-primary-deep/40 dark:hover:bg-primary-deep/70'
                                                }`}
                                            />
                                        )}

                                        {(foldable || subject(value) !== subject(original)) && (
                                            <div className="flex items-center gap-3 px-1 text-[11px] font-mono text-ink-faint dark:text-on-dark-faint">
                                                {foldable && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setOpenBodies((prev) => ({ ...prev, [commit.sha]: !bodyOpen }))}
                                                        aria-expanded={bodyOpen}
                                                        className="shrink-0 whitespace-nowrap hover:text-ink dark:hover:text-on-primary cursor-pointer"
                                                    >
                                                        {bodyOpen
                                                            ? 'collapse ▴'
                                                            : `+${bodyLines} ${bodyLines === 1 ? 'line' : 'lines'} ▾`}
                                                    </button>
                                                )}
                                                {subject(value) !== subject(original) && (
                                                    <span className="truncate select-none">was: {subject(original)}</span>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={disabled || state === 'loading'}
                                        onClick={() => suggest(commit.sha)}
                                        isLoading={state === 'loading'}
                                        className="h-8 shrink-0 text-xs gap-1 cursor-pointer"
                                        title="Suggest conventional commit message from diff"
                                    >
                                        <span>Suggest</span>
                                    </Button>
                                </div>
                            )}

                            {squashed && (
                                <p className="text-xs text-ink-faint dark:text-on-dark-faint font-mono truncate pl-2">
                                    {subject(original)}
                                </p>
                            )}

                            {/* A suggestion that arrived after the user started typing */}
                            {state && state !== 'loading' && 'offer' in state && (
                                <div className="text-xs flex flex-wrap items-center gap-1.5 pl-1 text-ink-mute dark:text-on-dark-mute">
                                    <span>
                                        Suggestion:{' '}
                                        <span className="font-mono text-ink dark:text-on-primary">
                                            {subject(state.offer)}
                                        </span>
                                    </span>
                                    <button
                                        type="button"
                                        disabled={disabled}
                                        onClick={() => {
                                            onEdit(commit.sha, state.offer);
                                            clearSuggesting(commit.sha);
                                        }}
                                        className="underline font-medium hover:text-ink dark:hover:text-on-primary cursor-pointer disabled:opacity-50"
                                    >
                                        Use it
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => clearSuggesting(commit.sha)}
                                        className="underline hover:text-ink dark:hover:text-on-primary cursor-pointer"
                                    >
                                        Dismiss
                                    </button>
                                </div>
                            )}

                            {/* Error state */}
                            {state && state !== 'loading' && 'error' in state && (
                                <div className="text-xs text-rose-500 flex items-center gap-1.5 pl-1">
                                    <span>Failed to generate suggestion: {state.error}</span>
                                    <button
                                        type="button"
                                        onClick={() => suggest(commit.sha)}
                                        className="underline font-medium hover:text-rose-600 cursor-pointer"
                                    >
                                        Retry
                                    </button>
                                </div>
                            )}

                            {/* Diff Dropdown Area */}
                            {diffOpen && (
                                <div className="mt-2 border-t border-hairline dark:border-hairline-dark/60 pt-3">
                                    {diff === 'loading' ? (
                                        <p className="text-xs font-mono text-ink-faint py-2 animate-pulse">
                                            [ loading patch diff... ]
                                        </p>
                                    ) : diff && 'error' in diff ? (
                                        <p className="text-xs text-rose-500">Could not load the diff: {diff.error}</p>
                                    ) : diff && 'patch' in diff ? (
                                        <div className="flex flex-col gap-2">
                                            <div className="flex items-center justify-between text-[11px] font-mono text-ink-mute dark:text-on-dark-mute">
                                                <span>{diff.patch.filenames.length} files modified</span>
                                            </div>
                                            <pre className="p-3 rounded bg-zinc-950 text-zinc-300 font-mono text-[11px] overflow-x-auto max-h-60 leading-relaxed border border-zinc-800">
                                                {diff.patch.patch || 'Binary or empty commit patch.'}
                                            </pre>
                                        </div>
                                    ) : null}
                                </div>
                            )}
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}
