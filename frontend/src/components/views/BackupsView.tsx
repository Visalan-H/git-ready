import type { Repo } from '../../lib/github';
import type { JobEvent } from '../../lib/jobs';
import { RestorePanel } from '../RestorePanel';

export interface BackupsViewProps {
    repo: Repo;
    /** Bump to reload the list after a push cut a new backup. */
    refreshKey: number;
    /** True while a push is moving the branch, so a restore would race it. */
    disabled: boolean;
    stagedCount: number;
    onRunningChange: (running: boolean) => void;
    onRestored: (done: JobEvent) => void;
}

export function BackupsView(props: BackupsViewProps) {
    return <RestorePanel {...props} />;
}
