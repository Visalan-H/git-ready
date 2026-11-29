import type { Commit, Edits } from '../../lib/github';
import { Button } from '../ui/button';
import { ReviewPane } from '../ReviewPane';

export interface ReviewViewProps {
    commits: Commit[];
    edits: Edits;
    branch: string | null;
    /** Verified badges the push will cost. */
    losingVerified: number;
    /** The push renames the default branch and back to refresh GitHub's contributors list. */
    refreshesContributors: boolean;
    /** A job is running, or suggestions are still landing. */
    busy: boolean;
    onPush: () => void;
    onDownload: () => void;
    onBack: () => void;
}

// Placeholder body until the review ticket designs it.
export function ReviewView({
    commits,
    edits,
    branch,
    losingVerified,
    refreshesContributors,
    busy,
    onPush,
    onDownload,
    onBack,
}: ReviewViewProps) {
    const count = Object.keys(edits).length;

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
                <h2 className="font-serif text-2xl text-text">Before and after</h2>
                <p className="text-sm text-mute">
                    {count} {count === 1 ? 'commit changes' : 'commits change'}. Your files stay the same.
                </p>
            </div>

            <ReviewPane commits={commits} edits={edits} />

            <div className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-4 text-xs text-mute">
                <p className="text-sm font-medium text-text">
                    Push to <span className="font-mono">{branch}</span>
                </p>
                <p>A backup is saved first. You can undo with one click.</p>
                {losingVerified > 0 && (
                    <p className="text-warn">
                        {losingVerified} Verified {losingVerified === 1 ? 'badge' : 'badges'} will be lost.
                    </p>
                )}
                {refreshesContributors && <p>The contributors list refreshes after the push.</p>}
                <div className="flex flex-wrap items-center gap-2 pt-2">
                    <Button variant="ghost" size="sm" onClick={onBack}>
                        Back
                    </Button>
                    <Button variant="secondary" size="sm" disabled={busy || count === 0} onClick={onDownload}>
                        Download instead
                    </Button>
                    <Button variant="danger" size="sm" disabled={busy || count === 0} onClick={onPush}>
                        Rewrite and force-push
                    </Button>
                </div>
            </div>
        </div>
    );
}
