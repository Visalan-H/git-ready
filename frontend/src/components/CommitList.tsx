import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import {
    apiError,
    fetchCommitPatch,
    suggestMessage,
    type Commit,
    type Edit,
    type Edits,
} from '../lib/github';
import { effectiveAuthor, knownIdentities, type Identity } from '../lib/authors';
import { keyAction, moveIndex } from '../lib/commitKeys';
import { rowOf, type RowState, type RowTag } from '../lib/commitRows';
import type { Problem } from '../lib/queue';
import { useLatest } from '../hooks/useLatest';
import { useExpand } from '../hooks/useExpand';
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
    warn: 'bg-warn-soft/60 text-warn/85',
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

interface RowActions {
    open: (sha: string) => void;
    close: () => void;
    focus: (sha: string) => void;
    select: (sha: string) => void;
    squash: (sha: string, squash: boolean) => void;
    suggest: (sha: string) => void;
    accept: (sha: string) => void;
    dismiss: (sha: string) => void;
    toggleDiff: (sha: string) => void;
    edit: (sha: string, message: string) => void;
    editDate: (sha: string, iso: string) => void;
    editAuthor: (sha: string, name: string, email: string) => void;
    register: (sha: string, el: HTMLButtonElement | null) => void;
}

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
    const [focusSha, setFocusSha] = useState<string | null>(null);
    const rowButtons = useRef(new Map<string, HTMLButtonElement>());

    const survivors = survivorMap(history, edits);
    const children = childrenOf(history);
    const identities = knownIdentities(history, edits);

    // A toggle can move several commits between survivors, so diff the survivor maps
    // and move the "- subject" lines of each commit that changed hands.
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
        const bySha = new Map(history.map((c) => [c.sha, c]));
        for (const [survivorSha, { add, remove }] of notes) {
            const survivor = bySha.get(survivorSha);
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

    // Opening a row never asks Groq for anything. Suggestions run only when Suggest is pressed.
    function open(sha: string) {
        setOpenSha(sha);
        setFocusSha(sha);
    }

    function close() {
        setOpenSha(null);
    }

    const live = useLatest({ commits, openSha, focusSha });
    const handlers = useLatest({
        open,
        close,
        toggleSquash,
        focusRow,
        onToggleSelect,
        squashState,
        disabled,
        suggest,
        accept,
        clearSuggesting,
        toggleDiff,
        onEdit,
        onEditDate,
        onEditAuthor,
    });

    // Stable for the life of the list, so a memoized row never re-renders because a
    // callback changed identity. Each call reads the latest handlers.
    const actions = useMemo<RowActions>(
        () => ({
            open: (sha) => handlers.current.open(sha),
            close: () => handlers.current.close(),
            focus: setFocusSha,
            select: (sha) => handlers.current.onToggleSelect(sha),
            squash: (sha, squash) => handlers.current.toggleSquash(sha, squash),
            suggest: (sha) => void handlers.current.suggest(sha),
            accept: (sha) => handlers.current.accept(sha),
            dismiss: (sha) => handlers.current.clearSuggesting(sha),
            toggleDiff: (sha) => void handlers.current.toggleDiff(sha),
            edit: (sha, message) => handlers.current.onEdit(sha, message),
            editDate: (sha, iso) => handlers.current.onEditDate(sha, iso),
            editAuthor: (sha, name, email) => handlers.current.onEditAuthor(sha, name, email),
            register: (sha, el) => {
                if (el) rowButtons.current.set(sha, el);
                else rowButtons.current.delete(sha);
            },
        }),
        [handlers],
    );

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.defaultPrevented) return;
            const target = e.target as HTMLElement | null;
            const { commits: list, openSha: opened, focusSha: focused } = live.current;
            const h = handlers.current;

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
                if (target?.closest('button, a, summary')) return;
                if (!current) return;
                e.preventDefault();
                if (opened === current.sha) h.close();
                else h.open(current.sha);
            } else if (action === 'close') {
                if (opened) {
                    e.preventDefault();
                    h.close();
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
                const { squashed, block, off: squashOff } = squashState(commit);
                const row = rowOf(commit, problems, edits);
                const isOpen = openSha === commit.sha;
                const survivorSha = survivors.get(commit.sha);
                const runSize = squashed ? 0 : runMembers(history, survivors, commit.sha).length;

                const tags: RowTag[] = [...row.tags];
                if (squashed && survivorSha) tags.unshift({ tone: 'acc', label: `folds into ↑ ${survivorSha.slice(0, 7)}` });
                if (runSize > 0) tags.push({ tone: 'acc', label: `folds ${runSize + 1} commits` });

                return (
                    <CommitRow
                        key={commit.sha}
                        commit={commit}
                        edit={edits[commit.sha]}
                        state={row.state}
                        tags={tags}
                        squashed={squashed}
                        block={block}
                        squashOff={squashOff}
                        survivorSha={survivorSha}
                        isOpen={isOpen}
                        isSelected={selectedShas.has(commit.sha)}
                        disabled={disabled}
                        edits={isOpen ? edits : undefined}
                        identities={isOpen ? identities : undefined}
                        suggestion={suggesting[commit.sha]}
                        diff={diffs[commit.sha]}
                        diffOpen={!!openDiffs[commit.sha]}
                        actions={actions}
                    />
                );
            })}
        </ul>
    );
}

interface RowProps {
    commit: Commit;
    edit: Edit | undefined;
    state: RowState;
    tags: RowTag[];
    squashed: boolean;
    block: SquashBlock | null;
    squashOff: boolean;
    survivorSha: string | undefined;
    isOpen: boolean;
    isSelected: boolean;
    disabled: boolean;
    edits: Edits | undefined;
    identities: Array<Identity & { count: number }> | undefined;
    suggestion: Suggesting | undefined;
    diff: DiffState | undefined;
    diffOpen: boolean;
    actions: RowActions;
}

const NO_EDITS: Edits = {};

// Tags are rebuilt on every list render, so compare them by content. Every other prop
// is a primitive or a reference that only changes when its own row changes.
function sameRow(a: RowProps, b: RowProps) {
    for (const key of Object.keys(a) as Array<keyof RowProps>) {
        if (key === 'tags') {
            if (a.tags.length !== b.tags.length) return false;
            if (a.tags.some((t, i) => t.label !== b.tags[i].label || t.tone !== b.tags[i].tone)) return false;
        } else if (a[key] !== b[key]) return false;
    }
    return true;
}

const CommitRow = memo(function CommitRow({
    commit,
    edit,
    state,
    tags,
    squashed,
    block,
    squashOff,
    survivorSha,
    isOpen,
    isSelected,
    disabled,
    edits,
    identities,
    suggestion,
    diff,
    diffOpen,
    actions,
}: RowProps) {
    const sha = commit.sha;
    const short = sha.slice(0, 7);
    const original = commit.commit.message;
    const value = edit?.message ?? original;
    const changed = edit?.message !== undefined && subject(value) !== subject(original);
    const ownEdits = useMemo(() => (edit ? { [sha]: edit } : NO_EDITS), [edit, sha]);
    const author = effectiveAuthor(commit, ownEdits);

    const card = useExpand(isOpen);
    // The list only passes these to the open row, so keep the last pair while the card collapses.
    const [cardData, setCardData] = useState<{ edits: Edits; identities: NonNullable<RowProps['identities']> }>();
    if (edits && identities && (cardData?.edits !== edits || cardData.identities !== identities)) {
        setCardData({ edits, identities });
    }
    const [copied, setCopied] = useState(false);
    const copyTimer = useRef<number | undefined>(undefined);
    useEffect(() => () => clearTimeout(copyTimer.current), []);

    async function copySha() {
        try {
            await navigator.clipboard.writeText(sha);
        } catch {
            return;
        }
        setCopied(true);
        clearTimeout(copyTimer.current);
        copyTimer.current = window.setTimeout(() => setCopied(false), 1500);
    }

    // Alignment follows the card for as long as it is mounted, so the row does not
    // re-centre while the card is still collapsing.
    const pinned = card.mounted;

    // Closing drops focus when the card goes inert, so hand it back to this row.
    const rowRef = useRef<HTMLLIElement>(null);
    const wasOpen = useRef(isOpen);
    useEffect(() => {
        if (wasOpen.current && !isOpen) {
            const active = document.activeElement;
            if (!active || active === document.body || rowRef.current?.contains(active)) {
                const button = rowRef.current?.querySelector<HTMLButtonElement>('button[aria-expanded]');
                button?.focus({ preventScroll: true });
            }
        }
        wasOpen.current = isOpen;
    }, [isOpen]);

    return (
        <li
            ref={rowRef}
            className={`group relative grid grid-cols-[22px_28px_minmax(0,1fr)] gap-x-2 rounded-[10px] pr-3 transition-[padding,margin,background-color,box-shadow,opacity] duration-[260ms] ease-[var(--ease-out)] lg:grid-cols-[22px_28px_minmax(14rem,1fr)_minmax(0,auto)] ${
                pinned ? 'items-start' : 'items-center'
            } ${
                isOpen ? 'my-1 bg-panel py-3.5 shadow-float ring-1 ring-acc-line' : 'py-1 hover:bg-panel2/60'
            } ${squashed && !isOpen ? 'opacity-60' : ''}`}
        >
            <label
                className={`relative -mx-[5px] grid h-8 w-8 cursor-pointer place-items-center justify-self-center transition-[margin,opacity] duration-[260ms] pointer-coarse:-my-1 pointer-coarse:h-11 pointer-coarse:w-11 ${
                    pinned ? 'mt-0.5' : ''
                } ${
                    isSelected || isOpen
                        ? ''
                        : 'pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 group-focus-within:opacity-100'
                }`}
            >
                <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={disabled}
                    onChange={() => actions.select(sha)}
                    aria-label={`Select ${short} for bulk edit`}
                    title="Select for bulk edit (X)"
                    className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
                <span
                    aria-hidden
                    className="pointer-events-none grid h-3.5 w-3.5 place-items-center rounded border border-ctl text-acc-ink transition-colors peer-checked:border-acc peer-checked:bg-acc peer-focus-visible:ring-2 peer-focus-visible:ring-acc peer-disabled:opacity-50"
                >
                    {isSelected && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                </span>
            </label>
            <span
                aria-hidden
                className={`relative z-10 flex items-center justify-center justify-self-center rounded-full transition-[margin] duration-[260ms] ${NODE[state]} ${
                    pinned ? 'mt-3' : ''
                } ${isOpen ? '!border-acc shadow-[0_0_0_4px_var(--acc-soft)]' : ''} ${
                    isSelected ? 'ring-2 ring-acc ring-offset-2 ring-offset-bg' : ''
                }`}
            />

            <div className="min-w-0">
                <div className="expand" data-open={!isOpen} inert={isOpen}>
                    <div className="-mx-1 px-1">
                        <button
                            type="button"
                            ref={(el) => actions.register(sha, el)}
                            onClick={() => actions.open(sha)}
                            onFocus={() => actions.focus(sha)}
                            aria-expanded={isOpen}
                            aria-label={`Edit ${short}: ${subject(value)}${changed ? `. Changed from: ${subject(original)}` : ''}`}
                            title={`${author.name}, press Enter to edit`}
                            className="flex min-h-10 w-full min-w-0 cursor-pointer flex-col items-start justify-center gap-0.5 rounded-md text-left"
                        >
                            {changed && (
                                <span className="motion-fade max-w-full truncate font-mono text-xs text-bad line-through">
                                    {subject(original)}
                                </span>
                            )}
                            <span
                                className={`max-w-full truncate font-mono text-sm ${
                                    state === 'clean' ? 'text-mute' : 'text-text'
                                } ${squashed ? 'line-through decoration-faint' : ''}`}
                            >
                                {subject(value)}
                            </span>
                        </button>
                    </div>
                </div>
                {card.mounted && cardData ? (
                    <div className="expand" data-open={card.show} inert={!isOpen}>
                        <div className="-m-1 p-1">
                            <EditCard
                                commit={commit}
                                edits={cardData.edits}
                                identities={cardData.identities}
                                disabled={disabled}
                                squashed={squashed}
                                squashLabel={squashed ? 'Undo squash' : block === 'merge' ? 'Merge' : 'Squash ↑'}
                                squashReason={block && !squashed ? SQUASH_BLOCKED[block] : undefined}
                                squashOff={squashOff}
                                survivorSha={survivorSha}
                                suggestion={suggestion}
                                diff={diff}
                                diffOpen={diffOpen}
                                onMessage={(message) => actions.edit(sha, message)}
                                onSuggest={() => actions.suggest(sha)}
                                onAccept={() => actions.accept(sha)}
                                onDismiss={() => actions.dismiss(sha)}
                                onEditDate={(iso) => actions.editDate(sha, iso)}
                                onEditAuthor={(name, email) => actions.editAuthor(sha, name, email)}
                                onToggleDiff={() => actions.toggleDiff(sha)}
                                onSquash={() => actions.squash(sha, !squashed)}
                                onClose={() => actions.close()}
                            />
                        </div>
                    </div>
                ) : null}
            </div>

            <div
                className={`col-start-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pl-0 text-xs text-faint lg:col-start-4 lg:flex-nowrap lg:justify-end ${
                    pinned ? 'mt-3' : ''
                }`}
            >
                {!isOpen &&
                    tags.map((tag) => (
                        <span
                            key={tag.label}
                            title={tag.label}
                            className={`motion-fade min-w-0 max-w-[16rem] shrink truncate rounded-full px-2 py-0.5 text-[11.5px] ${TAG_TONE[tag.tone]}`}
                        >
                            {tag.label}
                        </span>
                    ))}
                <button
                    type="button"
                    onClick={copySha}
                    title="Copy full SHA"
                    aria-label={copied ? 'Copied' : `Copy full SHA ${short}`}
                    className="relative shrink-0 cursor-pointer rounded px-1 font-mono text-xs text-faint hover:text-text before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] pointer-coarse:min-h-9 pointer-coarse:px-2 pointer-coarse:before:-inset-y-1"
                >
                    <span className={copied ? 'invisible' : ''}>{short}</span>
                    {copied && <Check aria-hidden className="motion-fade absolute inset-0 m-auto h-3.5 w-3.5 text-acc-txt" />}
                </button>
            </div>
        </li>
    );
}, sameRow);
