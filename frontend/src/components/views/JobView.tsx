import type { Downloads } from '../../lib/github';
import type { JobEvent, StaleContributors } from '../../lib/jobs';
import { Button } from '../ui/button';
import { JobNotices } from '../JobNotices';

export interface JobViewProps {
    /** Null once the user dismissed the result. */
    event: JobEvent | null;
    downloads: Downloads | null;
    stale: StaleContributors | null;
    branch: string | null;
    fullName: string;
    running: boolean;
    onDismissEvent: () => void;
    onDismissStale: () => void;
    onBack: () => void;
}

// Placeholder body until the job ticket designs the step list.
export function JobView({ onBack, running, ...notices }: JobViewProps) {
    return (
        <div className="flex flex-col gap-4">
            <h2 className="font-serif text-2xl text-text">{running ? 'Working on it' : 'Job result'}</h2>
            <JobNotices running={running} {...notices} />
            {!running && (
                <div>
                    <Button variant="secondary" size="sm" onClick={onBack}>
                        Back to commits
                    </Button>
                </div>
            )}
        </div>
    );
}
