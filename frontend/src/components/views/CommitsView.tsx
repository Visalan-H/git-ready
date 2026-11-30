import { useState } from 'react';
import type { Commit, Edits } from '../../lib/github';
import { useExpand } from '../../hooks/useExpand';
import { BulkToolbar } from '../BulkToolbar';
import { CommitList } from '../CommitList';
import { Kbd } from '../ui/kbd';
import type { Problem } from '../../lib/queue';

export interface CommitsViewProps {
    commits: Commit[];
    /** The whole branch. Squash targets depend on real neighbours. */
    history: Commit[];
    problems?: Problem[];
    edits: Edits;
    /** True while a job moves the branch. Editing stays locked. */
    disabled: boolean;
    fullName: string;
    selectedShas: Set<string>;
    onToggleSelect: (sha: string) => void;
    onSelectShas: (shas: Set<string>) => void;
    onEdit: (sha: string, message: string) => void;
    onEditDate: (sha: string, iso: string) => void;
    onEditAuthor: (sha: string, name: string, email: string) => void;
    onSquash: (sha: string, squash: boolean, notes: { sha: string; message: string }[]) => void;
}

export function CommitsView({
    commits,
    history,
    problems,
    edits,
    disabled,
    fullName,
    selectedShas,
    onToggleSelect,
    onSelectShas,
    onEdit,
    onEditDate,
    onEditAuthor,
    onSquash,
}: CommitsViewProps) {
    const allSelected = commits.length > 0 && commits.every((c) => selectedShas.has(c.sha));

    // The bar slides closed after the last commit is deselected, so keep the last non-empty selection to draw it with.
    const [heldShas, setHeldShas] = useState(selectedShas);
    if (selectedShas.size > 0 && heldShas !== selectedShas) setHeldShas(selectedShas);
    const bar = useExpand(selectedShas.size > 0);

    if (commits.length === 0) {
        return <p className="py-10 text-center text-sm text-mute">Nothing here.</p>;
    }

    return (
        <div className="flex min-w-0 flex-col gap-2 pb-10">
            <div className="flex min-h-5 items-center justify-end gap-3 xl:justify-between">
                <div className="hidden items-center gap-3 text-xs text-faint xl:pointer-fine:flex" aria-hidden>
                    <span className="flex items-center gap-1"><Kbd>J</Kbd><Kbd>K</Kbd> move</span>
                    <span className="flex items-center gap-1"><Kbd>↵</Kbd> edit</span>
                    <span className="flex items-center gap-1"><Kbd>S</Kbd> squash</span>
                    <span className="flex items-center gap-1"><Kbd>X</Kbd> select</span>
                    <span className="flex items-center gap-1"><Kbd>Esc</Kbd> close</span>
                </div>
                <div className="flex items-center gap-3">
                {!allSelected && (
                    <button
                        type="button"
                        onClick={() => onSelectShas(new Set(commits.map((c) => c.sha)))}
                        className="relative text-xs text-faint hover:text-text cursor-pointer after:absolute after:-inset-1 after:content-[''] pointer-coarse:min-h-11"
                    >
                        Select all
                    </button>
                )}
                <span className="text-xs tabular-nums text-faint">
                    {commits.length} {commits.length === 1 ? 'commit' : 'commits'}
                </span>
                </div>
            </div>

            <div className={`transition-[margin] duration-[260ms] ease-[var(--ease-out)] ${bar.show ? '' : '-mb-2'}`}>
                {bar.mounted && (
                    <div className="expand" data-open={bar.show} inert={selectedShas.size === 0}>
                        <div className="-m-1 p-1">
                        <BulkToolbar
                            commits={history}
                            edits={edits}
                            onEditDate={onEditDate}
                            onEditAuthor={onEditAuthor}
                            disabled={disabled}
                            selectedShas={heldShas}
                            onSelectShas={onSelectShas}
                        />
                        </div>
                    </div>
                )}
            </div>

            <CommitList
                commits={commits}
                history={history}
                problems={problems}
                edits={edits}
                onEdit={onEdit}
                onEditDate={onEditDate}
                onEditAuthor={onEditAuthor}
                onSquash={onSquash}
                disabled={disabled}
                fullName={fullName}
                selectedShas={selectedShas}
                onToggleSelect={onToggleSelect}
            />
        </div>
    );
}
