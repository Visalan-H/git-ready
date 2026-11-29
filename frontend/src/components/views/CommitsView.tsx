import type { Commit, Edits } from '../../lib/github';
import { BulkToolbar } from '../BulkToolbar';
import { CommitList } from '../CommitList';

export interface CommitsViewProps {
    /** The commits to show, already narrowed by the sidebar filter. */
    commits: Commit[];
    /** The whole branch. Squash targets depend on real neighbours. */
    history: Commit[];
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
    onSquash: (sha: string, squash: boolean) => void;
}

export function CommitsView({
    commits,
    history,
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

    if (commits.length === 0) {
        return <p className="py-10 text-center text-sm text-mute">Nothing here.</p>;
    }

    return (
        <div className="flex flex-col gap-2 min-w-0">
            <div className="flex h-5 items-center justify-end gap-3">
                <button
                    type="button"
                    onClick={() => onSelectShas(allSelected ? new Set() : new Set(commits.map((c) => c.sha)))}
                    className="text-xs text-faint hover:text-text cursor-pointer"
                >
                    {allSelected ? 'Clear' : 'Select all'}
                </button>
                <span className="text-xs tabular-nums text-faint">
                    {commits.length} {commits.length === 1 ? 'commit' : 'commits'}
                </span>
            </div>

            {selectedShas.size > 0 && (
                <BulkToolbar
                    commits={history}
                    edits={edits}
                    onEditDate={onEditDate}
                    onEditAuthor={onEditAuthor}
                    disabled={disabled}
                    selectedShas={selectedShas}
                    onSelectShas={onSelectShas}
                />
            )}

            <CommitList
                commits={commits}
                history={history}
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
