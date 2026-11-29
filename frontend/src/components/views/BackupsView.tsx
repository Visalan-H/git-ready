import type { Repo } from '../../lib/github';
import type { JobEvent } from '../../lib/jobs';
import { RestorePanel } from '../RestorePanel';

export interface BackupsViewProps {
    repo: Repo;
    /** The branch the live history belongs to. */
    branch?: string;
    /** Bump to reload the list after a push cut a new backup. */
    refreshKey: number;
    /** True while a push is moving the branch, so a restore would race it. */
    disabled: boolean;
    stagedCount: number;
    /** Newest-first shas of the live branch. */
    historyShas: string[];
    /** Set to a backup ref to open its restore card, for example from "Undo push". */
    openRef?: string | null;
    onRunningChange: (running: boolean) => void;
    onRestored: (done: JobEvent) => void;
    onCountChange: (count: number | null) => void;
}

export function BackupsView(props: BackupsViewProps) {
    return <RestorePanel {...props} />;
}
