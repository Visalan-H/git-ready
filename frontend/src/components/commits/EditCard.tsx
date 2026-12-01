import { useEffect, useRef, useState } from 'react';
import type { Commit, Edits, Patch } from '../../lib/github';
import { fromPickerValue, localOffsetAt, localOffsetForValue, toPickerValue, zoneLabel } from '../../lib/dates';
import { effectiveAuthor, type Identity } from '../../lib/authors';
import { ghostFor } from '../../lib/commitKeys';
import { body, hasSubject, LONG_BODY, subject, withSubject } from '../../lib/messages';
import { AuthorPicker } from '../AuthorPicker';
import { Button } from '../ui/button';
import { AutoTextarea } from '../ui/input';
import { DateTimePicker } from '../ui/date-time-picker';
import { Kbd } from '../ui/kbd';

export type Suggesting = 'loading' | { error: string } | { offer: string };
export type DiffState = 'loading' | { error: string } | { patch: Patch };

const pillSize = 'h-[30px] pointer-coarse:h-10';
const pill = `inline-flex ${pillSize} items-center gap-1.5 rounded-[7px] border border-line2 bg-panel2 px-2.5 font-sans text-xs text-mute transition-colors hover:text-text cursor-pointer disabled:cursor-not-allowed disabled:opacity-60`;

export function EditCard({
    commit,
    edits,
    identities,
    disabled,
    squashed,
    squashReason,
    squashLabel,
    squashOff,
    survivorSha,
    suggestion,
    diff,
    diffOpen,
    onMessage,
    onSuggest,
    onAccept,
    onDismiss,
    onEditDate,
    onEditAuthor,
    onToggleDiff,
    onSquash,
    onClose,
}: {
    commit: Commit;
    edits: Edits;
    identities: Array<Identity & { count: number }>;
    disabled: boolean;
    squashed: boolean;
    squashReason?: string;
    squashLabel: string;
    squashOff: boolean;
    survivorSha?: string;
    suggestion?: Suggesting;
    diff?: DiffState;
    diffOpen: boolean;
    onMessage: (message: string) => void;
    onSuggest: () => void;
    onAccept: () => void;
    onDismiss: () => void;
    onEditDate: (iso: string) => void;
    onEditAuthor: (name: string, email: string) => void;
    onToggleDiff: () => void;
    onSquash: () => void;
    onClose: () => void;
}) {
    const edit = edits[commit.sha];
    const original = commit.commit.message;
    // A cleared subject stays blank on screen but stages nothing, so the commit keeps its message.
    const [blank, setBlank] = useState<string | null>(null);
    const value = blank ?? edit?.message ?? original;
    const change = (next: string) => {
        setBlank(hasSubject(next) ? null : next);
        onMessage(hasSubject(next) ? next : original);
    };
    const short = commit.sha.slice(0, 7);
    const author = effectiveAuthor(commit, edits);
    const authorChanged = edit?.authorName !== undefined || edit?.authorEmail !== undefined;
    const currentDate = edit?.authorDate ?? commit.commit.author.date;
    const dateChanged = edit?.authorDate !== undefined;
    const subjectChanged = subject(value) !== subject(original);

    const originalBody = body(original);
    const bodyText = body(value);
    const bodyLines = bodyText ? bodyText.split('\n').length : 0;
    const foldable = originalBody.split('\n').length > LONG_BODY && originalBody !== '';
    const [bodyOpen, setBodyOpen] = useState(!foldable || bodyText !== originalBody);
    // Once typing starts in the textarea it stays, or clearing the body swaps it for the
    // one-line input mid-keystroke and drops focus.
    const [typedInFull, setTypedInFull] = useState(false);
    const showFull = bodyOpen && (value.includes('\n') || typedInFull);

    const offer = suggestion && typeof suggestion === 'object' && 'offer' in suggestion ? suggestion.offer : undefined;
    const failed = suggestion && typeof suggestion === 'object' && 'error' in suggestion ? suggestion.error : undefined;
    const ghost = showFull ? null : ghostFor(subject(value), offer, original);

    const inputRef = useRef<HTMLInputElement>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    // A message with a body opens as a textarea, which has no ref of its own here.
    // The subject opens selected, so typing replaces it and an arrow key keeps it.
    useEffect(() => {
        const field = inputRef.current ?? rootRef.current?.querySelector('textarea');
        if (!field) return;
        field.focus({ preventScroll: true });
        field.setSelectionRange(0, subject(field.value).length);
        field.scrollLeft = 0;
        field.scrollTop = 0;
    }, []);

    function onKeyDown(e: React.KeyboardEvent) {
        if (e.key === 'Escape' && !e.defaultPrevented) {
            const popup = (e.target as HTMLElement).closest('[role="dialog"]');
            if (popup) return;
            e.preventDefault();
            e.stopPropagation();
            onClose();
        }
    }

    function onFieldKey(e: React.KeyboardEvent) {
        if (e.key === 'Tab' && !e.shiftKey && ghost) {
            e.preventDefault();
            onAccept();
        }
    }

    const fieldClass =
        'font-mono text-[14px] leading-normal border-acc-line bg-input text-text focus-within:ring-2 focus-within:ring-acc';

    return (
        <div ref={rootRef} className="flex min-w-0 flex-col gap-2.5" onKeyDown={onKeyDown}>
            {squashed ? (
                <p className="flex h-[42px] items-center">
                    <span className="truncate font-mono text-[14px] text-mute">{subject(original)}</span>
                </p>
            ) : (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1">
                        {showFull ? (
                            <AutoTextarea
                                value={value}
                                disabled={disabled}
                                onChange={(e) => {
                                    setTypedInFull(true);
                                    change(e.target.value);
                                }}
                                onBlur={() => setBlank(null)}
                                aria-label={`Message for ${short}`}
                                className={`rounded-lg px-3 ${fieldClass}`}
                            />
                        ) : (
                            <div
                                className={`flex h-[42px] items-center gap-3 rounded-lg border px-3 ${fieldClass}`}
                            >
                                <span className="relative block min-w-0 flex-1 font-mono">
                                    <input
                                        ref={inputRef}
                                        value={subject(value)}
                                        disabled={disabled}
                                        onChange={(e) => change(withSubject(value, e.target.value))}
                                        onBlur={() => setBlank(null)}
                                        onKeyDown={onFieldKey}
                                        aria-label={`Subject for ${short}`}
                                        spellCheck={false}
                                        style={{ outline: 'none' }}
                                        className="relative z-10 block w-full bg-transparent p-0 font-mono text-[14px] text-text outline-none disabled:cursor-not-allowed disabled:opacity-60"
                                    />
                                    {ghost && (
                                        <span
                                            aria-hidden
                                            className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-faint"
                                        >
                                            {ghost.kind === 'rest' ? (
                                                <>
                                                    <span className="invisible">{subject(value)}</span>
                                                    <span>{ghost.text}</span>
                                                </>
                                            ) : (
                                                <>
                                                    <span className="invisible">{subject(value)}</span>
                                                    <span>{'  →  '}{ghost.text}</span>
                                                </>
                                            )}
                                        </span>
                                    )}
                                </span>
                                {ghost && (
                                    <button
                                        type="button"
                                        onClick={onAccept}
                                        className="-mr-1.5 inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 font-sans text-[11.5px] text-acc-txt hover:text-text pointer-coarse:min-h-9 pointer-coarse:px-2.5"
                                    >
                                        <Kbd className="hidden sm:inline-flex">Tab</Kbd> Accept
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={disabled || suggestion === 'loading'}
                        isLoading={suggestion === 'loading'}
                        onClick={() => {
                            // Focus left on this button while it is disabled lets Tab skip the field.
                            (inputRef.current ?? rootRef.current?.querySelector('textarea'))?.focus({ preventScroll: true });
                            onSuggest();
                        }}
                        title="Suggest a conventional commit message. Sends this commit's diff to Groq."
                        className="h-[42px] w-[6.75rem] shrink-0 self-end sm:self-auto"
                    >
                        {suggestion === 'loading' ? 'Suggesting' : 'Suggest'}
                    </Button>
                </div>
            )}
            {!squashed && <p className="-mt-1 text-[11px] text-faint">Suggest sends this commit's diff to Groq.</p>}

            {offer && !ghost && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-mute">
                    <span>
                        Suggestion: <span className="font-mono text-text">{subject(offer)}</span>
                    </span>
                    <button
                        type="button"
                        disabled={disabled}
                        onClick={onAccept}
                        className="relative cursor-pointer font-medium underline hover:text-text disabled:opacity-50 before:absolute before:-inset-x-2 before:-inset-y-1.5 before:content-[''] pointer-coarse:before:-inset-y-3"
                    >
                        Use it
                    </button>
                    <button type="button" onClick={onDismiss} className="relative cursor-pointer underline hover:text-text before:absolute before:-inset-x-2 before:-inset-y-1.5 before:content-[''] pointer-coarse:before:-inset-y-3">
                        Dismiss
                    </button>
                </div>
            )}
            {failed && (
                <div className="flex items-center gap-1.5 text-xs text-bad">
                    <span>No suggestion: {failed}</span>
                    <button type="button" onClick={onSuggest} className="cursor-pointer font-medium underline">
                        Retry
                    </button>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                {subjectChanged && !squashed && (
                    <span className="motion-fade min-w-0 basis-full truncate font-mono text-[12.5px] text-bad line-through lg:flex-[1_1_12rem] lg:basis-auto">
                        {subject(original)}
                    </span>
                )}

                <AuthorPicker
                    identities={identities}
                    current={author}
                    disabled={disabled || squashed}
                    onPick={(who) => onEditAuthor(who.name, who.email)}
                    onRevert={
                        authorChanged
                            ? () => onEditAuthor(commit.commit.author.name, commit.commit.author.email)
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
                            aria-label={`Author for ${short}`}
                            className={`${pill} max-w-[14rem] ${authorChanged ? 'border-warn/40 bg-warn-soft text-warn' : ''}`}
                        >
                            <span
                                aria-hidden
                                className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-acc text-[10px] font-semibold text-acc-ink"
                            >
                                {author.name.slice(0, 1).toUpperCase()}
                            </span>
                            <span className="truncate">{author.name}</span>
                        </button>
                    }
                />

                <DateTimePicker
                    value={toPickerValue(currentDate, localOffsetAt(Date.parse(currentDate)))}
                    zone={zoneLabel(localOffsetAt(Date.parse(currentDate)))}
                    disabled={disabled}
                    onChange={(next) => {
                        // Written in the offset the browser has on that wall time, so the picked day stays the day.
                        const iso = fromPickerValue(next, localOffsetForValue(next) ?? 0);
                        if (iso) onEditDate(iso);
                    }}
                    aria-label={`Author date for ${short}`}
                    className={`${pillSize} gap-1.5 rounded-[7px] px-2.5 font-sans text-xs ${
                        dateChanged
                            ? 'border-warn/40 bg-warn-soft text-warn'
                            : 'border-line2 bg-panel2 text-mute hover:text-text'
                    }`}
                />
                {dateChanged && (
                    <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onEditDate(commit.commit.author.date)}
                        className="inline-flex cursor-pointer items-center text-[11px] text-faint underline hover:text-text disabled:opacity-50 pointer-coarse:min-h-10 pointer-coarse:px-1"
                        title="Revert this commit's date"
                    >
                        revert date
                    </button>
                )}

                <button type="button" onClick={onToggleDiff} aria-expanded={diffOpen} className={pill}>
                    {diff && typeof diff === 'object' && 'patch' in diff
                        ? `${diff.patch.filenames.length} ${diff.patch.filenames.length === 1 ? 'file' : 'files'}`
                        : 'Files'}
                    <span aria-hidden className="text-[10px]">
                        {diffOpen ? '▴' : '▾'}
                    </span>
                </button>

                <button
                    type="button"
                    disabled={squashOff}
                    onClick={onSquash}
                    title={squashReason}
                    aria-label={squashReason ? `${squashLabel}. ${squashReason}` : squashLabel}
                    className={`${pill} ${squashed ? 'border-acc-line bg-acc-soft text-acc-txt' : ''}`}
                >
                    {squashLabel}
                </button>
            </div>

            {squashed && survivorSha && (
                <p className="text-xs text-faint">Folds into {survivorSha.slice(0, 7)}, the commit above.</p>
            )}

            {!squashed && (foldable || bodyText !== '') && (
                <div className="flex items-center gap-3 text-[11px] font-mono text-faint">
                    <button
                        type="button"
                        onClick={() => setBodyOpen((open) => !open)}
                        aria-expanded={bodyOpen}
                        className="cursor-pointer whitespace-nowrap hover:text-text"
                    >
                        {bodyOpen ? 'collapse ▴' : `+${bodyLines} ${bodyLines === 1 ? 'line' : 'lines'} ▾`}
                    </button>
                </div>
            )}

            {diffOpen && (
                <div className="border-t border-line pt-3">
                    {diff === 'loading' || diff === undefined ? (
                        <p className="animate-pulse py-2 font-mono text-xs text-faint">Loading the diff…</p>
                    ) : 'error' in diff ? (
                        <p className="text-xs text-bad">Could not load the diff: {diff.error}</p>
                    ) : (
                        <pre className="max-h-60 overflow-auto rounded border border-line bg-bg p-3 font-mono text-[11px] leading-relaxed text-mute">
                            {diff.patch.patch || 'No text changes in this commit.'}
                        </pre>
                    )}
                </div>
            )}
        </div>
    );
}
