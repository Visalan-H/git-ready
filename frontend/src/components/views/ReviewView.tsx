import { ArrowLeft, Check, RefreshCw, TriangleAlert, Undo2, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Commit, Edits } from '../../lib/github';
import { cn } from '../../lib/utils';
import { ReviewPane } from '../ReviewPane';
import { Button } from '../ui/button';
import { HoldButton } from '../ui/hold-button';
import { InfoTip } from '../ui/info-tip';

export interface ReviewViewProps {
    commits: Commit[];
    edits: Edits;
    branch: string | null;
    /** Verified badges the push will cost. */
    losingVerified: number;
    /** The push changes authors on the default branch, so a contributors refresh is possible. */
    canRefreshContributors: boolean;
    /** The user chose to rename the default branch and back to refresh GitHub's contributors list. */
    refreshesContributors: boolean;
    onRefreshChange: (value: boolean) => void;
    /** A job is running, or suggestions are still landing. */
    busy: boolean;
    /** The repo is public, so the backup the push cuts is readable by anyone. */
    publicRepo?: boolean;
    onPush: () => void;
    onDownload: () => void;
    onBack: () => void;
}

function Fact({
    icon: Icon,
    warn,
    tipLabel,
    tip,
    children,
}: {
    icon: LucideIcon;
    warn?: boolean;
    tipLabel: string;
    tip: ReactNode;
    children: ReactNode;
}) {
    return (
        <li
            className={cn(
                'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] text-text',
                warn && 'bg-warn-soft',
            )}
        >
            <span
                aria-hidden="true"
                className={cn(
                    'grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px]',
                    warn ? 'bg-warn-soft text-warn' : 'bg-acc-soft text-acc-txt',
                )}
            >
                <Icon size={14} strokeWidth={2} />
            </span>
            <span className="min-w-0">{children}</span>
            <InfoTip className="ml-auto h-5 w-5" label={tipLabel}>
                {tip}
            </InfoTip>
        </li>
    );
}

function BranchDiagram({ branch }: { branch: string | null }) {
    return (
        <div className="rounded-[10px] border border-line bg-panel2 p-4">
            <svg
                width="100%"
                viewBox="0 0 326 74"
                fill="none"
                role="img"
                aria-label={`The old tip of ${branch} is kept as a backup. A new line becomes ${branch}.`}
                className="block font-mono"
            >
                <path d="M14 22 H150" className="stroke-faint" strokeWidth="2" />
                <path d="M150 22 C 180 22, 180 52, 210 52 H312" className="stroke-acc" strokeWidth="2" />
                <path d="M150 22 H312" className="stroke-faint" strokeWidth="2" strokeDasharray="3 4" />
                <circle cx="14" cy="22" r="5" className="fill-faint" />
                <circle cx="82" cy="22" r="5" className="fill-faint" />
                <circle cx="150" cy="22" r="5" className="fill-faint" />
                <circle cx="312" cy="22" r="6" className="fill-panel2 stroke-faint" strokeWidth="2" />
                <circle cx="312" cy="52" r="6" className="fill-acc" />
                <text x="232" y="16" fontSize="11" className="fill-faint">
                    backup
                </text>
                <text x="232" y="70" fontSize="11" className="fill-acc-txt">
                    new {branch}
                </text>
            </svg>
        </div>
    );
}

export function ReviewView({
    commits,
    edits,
    branch,
    losingVerified,
    canRefreshContributors,
    refreshesContributors,
    onRefreshChange,
    busy,
    publicRepo = false,
    onPush,
    onDownload,
    onBack,
}: ReviewViewProps) {
    const count = Object.keys(edits).length;
    const none = busy || count === 0;

    return (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-1.5">
                <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2.5 mb-1 min-h-8 w-fit">
                    <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
                    Back to commits
                </Button>
                <h1 className="font-serif text-[28px] leading-tight text-text">Before and after</h1>
                <p className="text-sm text-mute">
                    {count} {count === 1 ? 'commit changes' : 'commits change'}. Your files stay the same.
                </p>
                <ReviewPane commits={commits} edits={edits} className="mt-4" />
            </div>

            <aside className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-6 lg:self-start">
                <h2 className="font-serif text-2xl text-text">
                    Push to <span className="font-mono text-xl">{branch}</span>
                </h2>

                <BranchDiagram branch={branch} />

                <ul className="flex flex-col gap-0.5">
                    <Fact icon={Check} tipLabel="About the backup" tip="GitReady saves your current history as a backup before it rewrites anything.">
                        Backup saved first
                    </Fact>
                    <Fact icon={Undo2} tipLabel="About undoing a push" tip="Backups tab, then Restore. The branch goes back to the backup, and the history it replaces is saved as a new backup.">
                        Undo with one click
                    </Fact>
                    {losingVerified > 0 && (
                        <Fact
                            icon={TriangleAlert}
                            warn
                            tipLabel="About lost Verified badges"
                            tip="A rewritten commit is a new commit, and GitHub only shows Verified for commits signed with a key. Commits from the oldest edit up to the tip lose their badge."
                        >
                            {losingVerified} {losingVerified === 1 ? 'commit loses its' : 'commits lose their'} Verified badge
                        </Fact>
                    )}
                    {refreshesContributors && (
                        <Fact
                            icon={RefreshCw}
                            tipLabel="About the contributors list"
                            tip="GitHub caches the contributors list and only rebuilds it when the default branch is renamed. After the push, GitReady renames it and back so it matches the new authors."
                        >
                            Contributors list refreshes
                        </Fact>
                    )}
                </ul>

                {canRefreshContributors && (
                    <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-text">
                        <input
                            type="checkbox"
                            checked={refreshesContributors}
                            disabled={busy}
                            onChange={(e) => onRefreshChange(e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[var(--acc)]"
                        />
                        <span className="min-w-0">
                            Refresh GitHub's contributors list
                            <span className="mt-0.5 block text-[12.5px] text-mute">
                                GitReady renames <span className="font-mono">{branch}</span> and back. For about 20
                                seconds the branch will not exist, so pushes, CI and deploys in that window can fail.
                            </span>
                        </span>
                    </label>
                )}

                <HoldButton
                    label="Hold to push"
                    confirmTitle="Push the new history?"
                    confirmText="GitReady saves the current history as a backup, then force-pushes the rewrite."
                    hint="Hold the button, or hold Space or Enter, for one second to rewrite history and force-push it."
                    variant="danger"
                    disabled={none}
                    onConfirm={onPush}
                    className="mt-2 h-[52px] w-full rounded-[10px] border-0 bg-danger text-[15px] text-white hover:bg-danger hover:brightness-110"
                />
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12.5px] text-mute">
                    <span>Hold 1 second, or hold Space or Enter.</span>
                    <button
                        type="button"
                        disabled={none}
                        onClick={onDownload}
                        className="cursor-pointer text-mute underline decoration-line2 underline-offset-[3px] hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        Download instead
                    </button>
                </div>
                {publicRepo && (
                    <p className="text-[12.5px] text-mute">
                        A backup of the old history is saved on GitHub and stays public until you delete it.
                    </p>
                )}
            </aside>
        </div>
    );
}
