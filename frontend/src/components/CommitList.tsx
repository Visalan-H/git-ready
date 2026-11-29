import { useEffect, useRef, useState } from 'react';
import {
    apiError,
    fetchCommitPatch,
    suggestMessage,
    type Commit,
    type Edits,
} from '../lib/github';
import { effectiveAuthor, knownIdentities } from '../lib/authors';
import { keyAction, moveIndex } from '../lib/commitKeys';
import { rowOf, type RowTag } from '../lib/commitRows';
import type { Problem } from '../lib/queue';
import { useLatest } from '../hooks/useLatest';
import {
    childrenOf,
    foldNotes,
    runMembers,
    squashBlock,
    subject,
    survivorMap,
    type SquashBlock,
} from '../lib/messages';
import { EditCard, type DiffState, type Suggesting } from './commits/EditCard';

const SQUASH_BLOCKED: Record<SquashBlock, string> = {
    tip: 'The newest commit has nothing newer to fold into',
    merge: 'A merge commit cannot be squashed',
    fork: 'Two branches start from this commit, so it cannot fold into one of them',
};

const TAG_TONE: Record<RowTag['tone'], string> = {
    bad: 'bg-bad-soft text-bad',
    warn: 'bg-warn-soft text-warn',
    ai: 'bg-ai/10 text-ai',
    acc: 'bg-acc-soft text-acc-txt',
};

const NODE: Record<string, string> = {
    fix: 'h-3 w-3 border-2 border-bad bg-bg',
    done: 'h-3 w-3 border-2 border-acc bg-acc',
    clean: 'h-2 w-2 bg-faint',
};

const isTextField = (el: EventTarget | null) =>
    el instanceof HTMLElement &&
    (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export function CommitList({
    commits,
    history = commits,
    problems = [],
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
    problems?: Problem[];
    edits: Edits;
    onEdit: (sha: string, message: string) => void;
    onEditDate: (sha: string, iso: string) => void;
    onEditAuthor: (sha: string, name: string, email: string) => void;
    onSquash?: (sha: string, squash: boolean, notes: { sha: string; message: string }[]) => void;
    disabled: boolean;
    fullName: string;
    selectedShas: Set<string>;
    onToggleSelect: (sha: string) => void;
}) {
    const [openSha, setOpenSha] = useState<string | null>(null);
    const [suggesting, setSuggesting] = useState<Record<string, Suggesting>>({});
    const [diffs, setDiffs] = useState<Record<string, DiffState>>({});
    const [openDiffs, setOpenDiffs] = useState<Record<string, boolean>>({});
    const [copiedSha, setCopiedSha] = useState<string | null>(null);
    const [focusSha, setFocusSha] = useState<string | null>(null);
    const rowButtons = useRef(new Map<string, HTMLButtonElement>());

    const survivors = survivorMap(history, edits);
    const children = childrenOf(history);
    const identities = knownIdentities(history, edits);

    function copySha(sha: string) {
        navigator.clipboard.writeText(sha);
        setCopiedSha(sha);
        setTimeout(() => setCopiedSha(null), 1500);
    }

    // Each commit folded into a survivor leaves a "- subject" line in the survivor's
    // message. Toggling squash can move several commits between survivors (unsquashing
    // one splits its run in two), so diff the before and after survivor maps and move
    // exactly the lines of the commits that changed hands.
    function toggleSquash(sha: string, squash: boolean) {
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

        const noteEdits: { sha: string; message: string }[] = [];
        for (const [survivorSha, { add, remove }] of notes) {
            const survivor = history.find((c) => c.sha === survivorSha);
            if (!survivor) continue;

            const original = survivor.commit.message;
            const next = foldNotes(edits[survivorSha]?.message ?? original, add, remove);
            // Removing the last note should land back on the untouched message, so the
            // survivor stops counting as edited.
            noteEdits.push({ sha: survivorSha, message: next === original.trimEnd() ? original : next });
        }

        // One call, so the squash and its note lines undo as a single step.
        onSquash(sha, squash, noteEdits);
    }

    function squashState(commit: Commit) {
        const squashed = edits[commit.sha]?.squash === true;
        const block = squashBlock(commit, children);
        // A commit already squashed stays clickable, so it can always be undone.
        const off = disabled || (block !== null && !squashed);
        return { squashed, block, off };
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

    // The answer always lands as an offer. The card draws it as ghost text while the
    // typed subject still leads into it, so it never overwrites what someone typed.
    async function suggest(sha: string) {
        if (disabled) return;
        setSuggesting((prev) => ({ ...prev, [sha]: 'loading' }));
        try {
            const suggestion = await suggestMessage(fullName, sha);
            setSuggesting((prev) => ({ ...prev, [sha]: { offer: suggestion.message } }));
        } catch (err) {
            setSuggesting((prev) => ({ ...prev, [sha]: { error: apiError(err) } }));
        }
    }

    function accept(sha: string) {
        const state = suggesting[sha];
        if (!state || state === 'loading' || !('offer' in state)) return;
        onEdit(sha, state.offer);
        clearSuggesting(sha);
    }

    function focusRow(sha: string) {
        const el = rowButtons.current.get(sha);
        el?.focus();
        el?.scrollIntoView({ block: 'nearest' });
    }

    function open(sha: string, row: { vague: boolean }) {
        setOpenSha(sha);
        setFocusSha(sha);
        if (row.vague && suggesting[sha] === undefined && !disabled) void suggest(sha);
    }

    function close(sha: string) {
        setOpenSha(null);
        requestAnimationFrame(() => focusRow(sha));
    }

    const live = useLatest({ commits, openSha, focusSha });
    const handlers = useLatest({ open, close, toggleSquash, focusRow, onToggleSelect, squashState, rowOf: (c: Commit) => rowOf(c, problems, edits), disabled });

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.defaultPrevented) return;
            const target = e.target as HTMLElement | null;
            const { commits: list, openSha: opened, focusSha: focused } = live.current;
            const h = handlers.current;

            // Pickers and the modal keep their own keys.
            if (target?.closest('[role="dialog"], [data-radix-popper-content-wrapper]')) return;
            const action = keyAction({
                key: e.key,
                typing: isTextField(e.target),
                hasRows: list.length > 0,
                ctrl: e.ctrlKey,
                meta: e.metaKey,
                alt: e.altKey,
            });
            if (!action) return;

            const index = list.findIndex((c) => c.sha === focused);
            const current = index >= 0 ? list[index] : undefined;

            if (action === 'next' || action === 'prev') {
                e.preventDefault();
                const next = list[moveIndex(index, action === 'next' ? 1 : -1, list.length)];
                if (next) h.focusRow(next.sha);
            } else if (action === 'toggle') {
                // A focused button already turns Enter into a click.
                if (target?.closest('button, a, summary')) return;
                if (!current) return;
                e.preventDefault();
                if (opened === current.sha) h.close(current.sha);
                else h.open(current.sha, h.rowOf(current));
            } else if (action === 'close') {
                if (opened) {
                    e.preventDefault();
                    h.close(opened);
                }
            } else if (current) {
                e.preventDefault();
                if (action === 'select' && !h.disabled) h.onToggleSelect(current.sha);
                if (action === 'squash') {
                    const sq = h.squashState(current);
                    if (!sq.off) h.toggleSquash(current.sha, !sq.squashed);
                }
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [live, handlers]);

    return (
        <ul className="relative flex flex-col gap-0.5">
            <span aria-hidden className="absolute bottom-6 left-[43px] top-6 w-0.5 bg-line" />
            {commits.map((commit) => {
                const edit = edits[commit.sha];
                const original = commit.commit.message;
                const value = edit?.message ?? original;
                const changed = edit?.message !== undefined && subject(value) !== subject(original);
                const { squashed, block, off: squashOff } = squashState(commit);
                const row = rowOf(commit, problems, edits);
                const isOpen = openSha === commit.sha;
                const isSelected = selectedShas.has(commit.sha);
                const survivorSha = survivors.get(commit.sha);
                const runSize = squashed ? 0 : runMembers(history, survivors, commit.sha).length;
                const short = commit.sha.slice(0, 7);
                const author = effectiveAuthor(commit, edits);

                const tags: RowTag[] = [...row.tags];
                if (squashed && survivorSha) tags.unshift({ tone: 'acc', label: `folds into ↑ ${survivorSha.slice(0, 7)}` });
                if (runSize > 0) tags.push({ tone: 'acc', label: `folds ${runSize + 1} commits` });

                return (
                    <li
                        key={commit.sha}
                        className={`group relative grid grid-cols-[22px_28px_minmax(0,1fr)] items-center gap-x-2 rounded-[10px] py-1 pr-3 sm:grid-cols-[22px_28px_minmax(0,1fr)_auto] ${
                            isOpen
                                ? 'my-1 items-start bg-panel py-3.5 shadow-float ring-1 ring-acc-line'
                                : 'hover:bg-panel2/60'
                        } ${squashed && !isOpen ? 'opacity-60' : ''}`}
                    >
                        <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={disabled}
                            onChange={() => onToggleSelect(commit.sha)}
                            aria-label={`Select ${short} for bulk edit`}
                            title="Select for bulk edit (X)"
                            className={`h-3.5 w-3.5 cursor-pointer justify-self-center rounded border-line2 accent-acc focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 ${
                                isSelected ? 'sm:opacity-100' : ''
                            } ${isOpen ? 'mt-3' : ''}`}
                        />
                        <span
                            aria-hidden
                            className={`relative z-10 flex items-center justify-center justify-self-center rounded-full ${NODE[row.state]} ${
                                isOpen ? 'mt-3 !border-acc shadow-[0_0_0_4px_var(--acc-soft)]' : ''
                            } ${isSelected ? 'ring-2 ring-acc ring-offset-2 ring-offset-bg' : ''}`}
                        />

                        {isOpen ? (
                            <div className="min-w-0">
                                <EditCard
                                    commit={commit}
                                    edits={edits}
                                    identities={identities}
                                    disabled={disabled}
                                    squashed={squashed}
                                    squashLabel={
                                        squashed ? 'Undo squash' : block === 'merge' ? 'Merge' : 'Squash ↑'
                                    }
                                    squashReason={block && !squashed ? SQUASH_BLOCKED[block] : undefined}
                                    squashOff={squashOff}
                                    survivorSha={survivorSha}
                                    suggestion={suggesting[commit.sha]}
                                    diff={diffs[commit.sha]}
                                    diffOpen={!!openDiffs[commit.sha]}
                                    onMessage={(message) => onEdit(commit.sha, message)}
                                    onSuggest={() => suggest(commit.sha)}
                                    onAccept={() => accept(commit.sha)}
                                    onDismiss={() => clearSuggesting(commit.sha)}
                                    onEditDate={(iso) => onEditDate(commit.sha, iso)}
                                    onEditAuthor={(name, email) => onEditAuthor(commit.sha, name, email)}
                                    onToggleDiff={() => toggleDiff(commit.sha)}
                                    onSquash={() => toggleSquash(commit.sha, !squashed)}
                                    onClose={() => close(commit.sha)}
                                />
                            </div>
                        ) : (
                            <button
                                type="button"
                                ref={(el) => {
                                    if (el) rowButtons.current.set(commit.sha, el);
                                    else rowButtons.current.delete(commit.sha);
                                }}
                                onClick={() => open(commit.sha, row)}
                                onFocus={() => setFocusSha(commit.sha)}
                                aria-expanded={false}
                                aria-label={`Edit ${short}: ${subject(value)}`}
                                title={`${author.name}, press Enter to edit`}
                                className="flex min-h-10 min-w-0 cursor-pointer flex-col items-start justify-center gap-0.5 rounded-md text-left"
                            >
                                {changed && (
                                    <span className="max-w-full truncate font-mono text-xs text-bad line-through">
                                        {subject(original)}
                                    </span>
                                )}
                                <span
                                    className={`max-w-full truncate font-mono text-sm ${
                                        row.state === 'clean' ? 'text-mute' : 'text-text'
                                    } ${squashed ? 'line-through decoration-faint' : ''}`}
                                >
                                    {subject(value)}
                                </span>
                            </button>
                        )}

                        <div
                            className={`col-start-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pl-0 text-xs text-faint sm:col-start-4 sm:justify-end ${
                                isOpen ? 'mt-3' : ''
                            }`}
                        >
                            {!isOpen &&
                                tags.map((tag) => (
                                    <span
                                        key={tag.label}
                                        className={`max-w-[16rem] truncate rounded-full px-2 py-0.5 text-[11.5px] ${TAG_TONE[tag.tone]}`}
                                    >
                                        {tag.label}
                                    </span>
                                ))}
                            <button
                                type="button"
                                onClick={() => copySha(commit.sha)}
                                title="Copy full SHA"
                                aria-label={`Copy full SHA ${short}`}
                                className="cursor-pointer rounded px-1 font-mono text-xs text-faint hover:text-text"
                            >
                                {copiedSha === commit.sha ? (
                                    <span className="font-sans text-acc-txt">copied</span>
                                ) : (
                                    short
                                )}
                            </button>
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}
