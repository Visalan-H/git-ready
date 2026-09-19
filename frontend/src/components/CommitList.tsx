import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import {
    apiError,
    fetchCommitPatch,
    suggestMessage,
    type Commit,
    type Edits,
    type Patch,
} from '../lib/github';
import { fromPickerValue, offsetOf, toPickerValue } from '../lib/dates';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Textarea } from './ui/input';
import { DateTimePicker } from './ui/date-time-picker';

function subject(message: string) {
    return message.split('\n')[0];
}

function survivorMap(commits: Commit[], edits: Edits): Map<string, string> {
    const survivors = new Map<string, string>();
    let current: string | null = null;

    for (const commit of commits) {
        if (edits[commit.sha]?.squash) {
            if (current) survivors.set(commit.sha, current);
        } else {
            current = commit.sha;
            survivors.set(commit.sha, commit.sha);
        }
    }

    return survivors;
}

function runMembers(commits: Commit[], survivors: Map<string, string>, survivorSha: string) {
    return commits.filter((c) => c.sha !== survivorSha && survivors.get(c.sha) === survivorSha);
}

type Pending = 'loading' | { error: string } | { patch: Patch | 'unavailable'; source: 'diff' | 'filenames' };

export interface CommitListHandle {
    focusMessage: (sha: string) => void;
    suggest: (sha: string) => void;
}

export const CommitList = forwardRef<
    CommitListHandle,
    {
        commits: Commit[];
        edits: Edits;
        onEdit: (sha: string, message: string) => void;
        onEditDate: (sha: string, iso: string) => void;
        onSquash?: (sha: string, squash: boolean) => void;
        disabled: boolean;
        fullName: string;
        focusedSha?: string | null;
        selectedShas: Set<string>;
        onToggleSelect: (sha: string) => void;
    }
>(function CommitList(
    {
        commits,
        edits,
        onEdit,
        onEditDate,
        onSquash = () => {},
        disabled,
        fullName,
        focusedSha = null,
        selectedShas,
        onToggleSelect,
    },
    ref,
) {
    const [pending, setPending] = useState<Record<string, Pending>>({});
    const [copiedSha, setCopiedSha] = useState<string | null>(null);
    const [openDiffs, setOpenDiffs] = useState<Record<string, boolean>>({});
    const textareas = useRef<Record<string, HTMLTextAreaElement | null>>({});

    useImperativeHandle(ref, () => ({
        focusMessage: (sha) => {
            const el = textareas.current[sha];
            if (el) {
                el.focus();
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        },
        suggest,
    }));

    function copySha(sha: string) {
        navigator.clipboard.writeText(sha);
        setCopiedSha(sha);
        setTimeout(() => setCopiedSha(null), 1500);
    }

    const survivors = survivorMap(commits, edits);

    function toggleSquash(sha: string, squash: boolean) {
        onSquash(sha, squash);

        if (!squash) return;

        const nextEdits: Edits = { ...edits, [sha]: { ...edits[sha], squash: true } };
        const nextSurvivors = survivorMap(commits, nextEdits);
        const survivorSha = nextSurvivors.get(sha);
        if (!survivorSha) return;

        const foldMembers = runMembers(commits, nextSurvivors, survivorSha);
        if (foldMembers.length === 0) return;

        const survivor = commits.find((c) => c.sha === survivorSha);
        if (!survivor) return;

        const base = edits[survivorSha]?.message ?? survivor.commit.message;
        const appended = foldMembers
            .map((c) => `- ${subject(edits[c.sha]?.message ?? c.commit.message)}`)
            .join('\n');

        if (!base.includes(appended)) {
            onEdit(survivorSha, `${base}\n\n${appended}`);
        }
    }

    async function toggleDiff(sha: string) {
        const isOpen = !!openDiffs[sha];
        setOpenDiffs((prev) => ({ ...prev, [sha]: !isOpen }));

        if (isOpen || pending[sha]) return;

        setPending((prev) => ({ ...prev, [sha]: 'loading' }));
        try {
            const patch = await fetchCommitPatch(fullName, sha);
            setPending((prev) => ({
                ...prev,
                [sha]: { patch, source: 'diff' },
            }));
        } catch (err) {
            setPending((prev) => ({
                ...prev,
                [sha]: { error: apiError(err) },
            }));
        }
    }

    async function suggest(sha: string) {
        if (disabled) return;
        setPending((prev) => ({ ...prev, [sha]: 'loading' }));

        try {
            const suggestion = await suggestMessage(fullName, sha);
            onEdit(sha, suggestion.message);
            setPending((prev) => {
                const next = { ...prev };
                delete next[sha];
                return next;
            });
        } catch (err) {
            setPending((prev) => ({
                ...prev,
                [sha]: { error: apiError(err) },
            }));
        }
    }



    return (
        <ul className="flex flex-col gap-2">
            {commits.map((commit, index) => {
                const edit = edits[commit.sha];
                const original = commit.commit.message;
                const value = edit?.message ?? original;
                const changed = edit?.message !== undefined;
                const squashed = edit?.squash === true;
                const isNewest = index === 0;
                const isMerge = commit.parents && commit.parents.length > 1;
                const survivorSha = survivors.get(commit.sha);
                const hasRun = !squashed && runMembers(commits, survivors, commit.sha).length > 0;
                const runSize = runMembers(commits, survivors, commit.sha).length;
                const state = pending[commit.sha];
                const isFocused = focusedSha === commit.sha;
                const diffOpen = !!openDiffs[commit.sha];
                const currentDate = edit?.authorDate ?? commit.commit.author.date;
                const dateChanged = edit?.authorDate !== undefined;
                const isSelected = selectedShas.has(commit.sha);

                return (
                    <li key={commit.sha}>
                        <div
                            className={`flex flex-col gap-2 rounded-lg border p-3.5 transition-all ${
                                squashed
                                    ? 'border-hairline/60 bg-canvas-soft/40 dark:border-hairline-dark/40 dark:bg-primary-deep/20 opacity-70'
                                    : changed
                                    ? 'border-amber-400/50 bg-amber-400/[0.02] dark:border-amber-500/30'
                                    : 'border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel'
                            } ${isFocused ? 'ring-1 ring-teal-mid dark:ring-teal-bright' : ''}`}
                        >
                            {/* Metadata Header Row */}
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 flex-wrap min-w-0">
                                    {/* Bulk-selection checkbox, separate from squash */}
                                    <input
                                        type="checkbox"
                                        checked={isSelected}
                                        disabled={disabled}
                                        onChange={() => onToggleSelect(commit.sha)}
                                        title="Select for bulk date edit"
                                        className="h-3.5 w-3.5 rounded border-hairline-strong accent-teal-mid dark:accent-teal-bright cursor-pointer"
                                    />

                                    {/* Commit SHA with copy action */}
                                    <button
                                        type="button"
                                        onClick={() => copySha(commit.sha)}
                                        className="inline-flex items-center gap-1 font-mono text-xs font-bold text-ink-mute dark:text-on-dark-mute hover:text-ink dark:hover:text-on-primary px-1.5 py-0.5 rounded hover:bg-canvas-soft dark:hover:bg-primary-raised transition-colors cursor-pointer"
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

                                    {/* Author name */}
                                    <span className="text-ink dark:text-on-dark-mute font-medium truncate max-w-[130px] sm:max-w-xs">
                                        {commit.commit.author.name}
                                    </span>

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
                                        className={`inline-flex items-center gap-1.5 text-[11px] select-none ${
                                            disabled || isNewest || isMerge
                                                ? 'text-ink-faint/60 dark:text-on-dark-faint/60 cursor-not-allowed'
                                                : 'text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary cursor-pointer'
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={squashed}
                                            disabled={disabled || isNewest || isMerge}
                                            onChange={(e) => toggleSquash(commit.sha, e.target.checked)}
                                            className="h-3.5 w-3.5 rounded border-hairline-strong accent-teal-mid dark:accent-teal-bright"
                                        />
                                        <span>{isMerge ? "can't squash merge" : 'squash into above'}</span>
                                    </label>
                                </div>
                            </div>

                            {/* Commit Message Editor */}
                            {!squashed && (
                                <div className="flex items-start gap-2">
                                    <div className="flex-1 relative">
                                        <Textarea
                                            ref={(el) => {
                                                textareas.current[commit.sha] = el;
                                            }}
                                            value={value}
                                            rows={value.includes('\n') ? 3 : 1}
                                            disabled={disabled}
                                            onChange={(e) => onEdit(commit.sha, e.target.value)}
                                            aria-label={`Message for ${commit.sha.slice(0, 7)}`}
                                            className={`font-mono text-xs leading-normal ${
                                                changed
                                                    ? 'border-amber-400/70 bg-amber-400/[0.05]'
                                                    : 'border-transparent bg-canvas-soft/50 hover:bg-canvas-soft dark:bg-primary-deep/40 dark:hover:bg-primary-deep/70'
                                            }`}
                                        />
                                        {changed && (
                                            <span className="absolute right-2 bottom-2 text-[10px] font-mono text-ink-faint dark:text-on-dark-faint select-none">
                                                was: {subject(original)}
                                            </span>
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

                            {/* Error state */}
                            {state && typeof state === 'object' && 'error' in state && (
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
                                    {state === 'loading' ? (
                                        <p className="text-xs font-mono text-ink-faint py-2 animate-pulse">
                                            [ loading patch diff... ]
                                        </p>
                                    ) : state && typeof state === 'object' && 'patch' in state ? (
                                        state.patch === 'unavailable' ? (
                                            <p className="text-xs text-ink-faint">Diff preview unavailable.</p>
                                        ) : (
                                            <div className="flex flex-col gap-2">
                                                <div className="flex items-center justify-between text-[11px] font-mono text-ink-mute dark:text-on-dark-mute">
                                                    <span>{state.patch.filenames?.length ?? 0} files modified</span>
                                                </div>
                                                <pre className="p-3 rounded bg-zinc-950 text-zinc-300 font-mono text-[11px] overflow-x-auto max-h-60 leading-relaxed border border-zinc-800">
                                                    {state.patch.patch || 'Binary or empty commit patch.'}
                                                </pre>
                                            </div>
                                        )
                                    ) : null}
                                </div>
                            )}
                        </div>
                    </li>
                );
            })}
        </ul>
    );
});
