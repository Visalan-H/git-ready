import type { Commit, Downloads, Edits } from '../../lib/github';
import { describeJob, type JobEvent, type StaleContributors } from '../../lib/jobs';
import { jobSteps, type JobKind, type Step, type Timeline } from '../../lib/steps';
import { useNow } from '../../hooks/useJobTimeline';
import { cn } from '../../lib/utils';
import { ContributorsNotice } from '../JobNotices';
import { ReviewPane } from '../ReviewPane';
import { Button } from '../ui/button';
import { buttonClasses } from '../ui/button-classes';
import { HoldButton } from '../ui/hold-button';

/** What the job was started with, kept after the edits are cleared. */
export interface JobInfo {
    kind: JobKind;
    refreshes: boolean;
    commits: Commit[];
    edits: Edits;
    /** The backup an undo restores. */
    backupRef?: string;
}

export interface JobViewProps {
    /** Null once the user dismissed the result. */
    event: JobEvent | null;
    downloads: Downloads | null;
    stale: StaleContributors | null;
    branch: string | null;
    fullName: string;
    running: boolean;
    job: JobInfo | null;
    timeline: Timeline;
    onDismissEvent: () => void;
    onDismissStale: () => void;
    onBack: () => void;
    onRetry: () => void;
    /** Restores the backup the finished push made. */
    onUndoPush: () => void;
}

const TITLES: Record<JobKind, { running: string; done: string; failed: string }> = {
    push: { running: 'Pushing to', done: 'Pushed', failed: 'Push failed' },
    download: { running: 'Preparing the download', done: 'Download ready', failed: 'Download failed' },
    restore: { running: 'Restoring', done: 'Restored', failed: 'Restore failed' },
};

function StepRow({ step }: { step: Step }) {
    const { state } = step;
    const time =
        step.seconds === undefined ? '' : state === 'done' && step.seconds === 0 ? '<1s' : `${step.seconds}s`;

    return (
        <li
            className={cn(
                'relative grid h-12 grid-cols-[28px_1fr_auto] items-center text-sm',
                'before:absolute before:left-[11px] before:top-[30px] before:h-9 before:w-0.5 before:bg-line2 last:before:hidden',
                state === 'done' && 'before:bg-acc',
                state === 'pending' && 'text-faint',
                state === 'failed' && 'text-bad',
            )}
        >
            <span
                aria-hidden="true"
                className={cn(
                    'relative z-10 grid h-6 w-6 place-items-center rounded-full border-2 border-line2 bg-panel text-xs text-faint',
                    state === 'done' && 'border-acc bg-acc text-acc-ink',
                    state === 'active' && 'border-acc shadow-[0_0_0_5px_var(--acc-soft)]',
                    state === 'failed' && 'border-bad text-bad',
                )}
            >
                {state === 'done' && '✓'}
                {state === 'failed' && '!'}
                {state === 'active' && <span className="h-2 w-2 animate-pulse rounded-full bg-acc" />}
            </span>
            <span>
                {step.label}
                <span className="sr-only">
                    {state === 'done' ? ', done' : state === 'active' ? ', in progress' : state === 'failed' ? ', failed' : ''}
                </span>
            </span>
            <span className="text-xs tabular-nums text-faint">{time}</span>
        </li>
    );
}

export function JobView({
    event,
    downloads,
    stale,
    branch,
    fullName,
    running,
    job,
    timeline,
    onDismissStale,
    onBack,
    onRetry,
    onUndoPush,
}: JobViewProps) {
    const now = useNow(running);
    const kind = job?.kind ?? 'push';
    const edited = job ? Object.keys(job.edits).length : 0;
    const steps = jobSteps({ kind, refreshes: job?.refreshes ?? false, commits: edited, event, timeline, now });
    const titles = TITLES[kind];

    const finished = event?.type === 'done';
    const failed = event?.type === 'failed' || event?.type === 'lease-rejected';
    const title = running || !event
        ? `${titles.running}${kind === 'push' ? ` ${branch}` : kind === 'restore' ? ` ${branch}` : ''}`
        : finished
          ? titles.done
          : failed
            ? titles.failed
            : 'Nothing to push';
    const backupRef = event?.type === 'done' && kind === 'push' ? event.backupRef : undefined;
    const showTable = job && kind !== 'restore' && edited > 0;

    return (
        <div className="flex flex-col gap-4">
            <div className={cn('grid gap-6', showTable && 'lg:grid-cols-[minmax(0,1fr)_340px]')}>
                {showTable && (
                    <div className={cn('flex min-w-0 flex-col gap-1.5', running && 'opacity-45')}>
                        <h1 className="font-serif text-[28px] leading-tight text-text">Before and after</h1>
                        <p className="text-sm text-mute">
                            {edited} {edited === 1 ? 'commit changes' : 'commits change'}. Your files stay the same.
                        </p>
                        <ReviewPane commits={job.commits} edits={job.edits} className="mt-4" />
                    </div>
                )}

                <section
                    aria-live="polite"
                    className={cn(
                        'flex flex-col gap-4 rounded-xl border border-line bg-panel p-6 lg:self-start',
                        !showTable && 'max-w-md',
                    )}
                >
                    <h2 className="font-serif text-2xl text-text">{title}</h2>

                    {steps.length > 0 && (
                        <ol className="flex flex-col" aria-label="Progress">
                            {steps.map((step) => (
                                <StepRow key={step.key} step={step} />
                            ))}
                        </ol>
                    )}

                    {(failed || event?.type === 'noop') && event && (
                        <p
                            className={cn(
                                'rounded-lg px-3 py-2 text-[13px]',
                                failed ? 'bg-bad-soft text-bad' : 'bg-panel2 text-text',
                            )}
                        >
                            {describeJob(event)}
                        </p>
                    )}

                    {running && <p className="text-[12.5px] text-faint">Safe to leave this page</p>}

                    {finished && kind === 'push' && (
                        <div className="flex flex-col gap-2">
                            <a
                                href={`https://github.com/${fullName}/commits/${branch}`}
                                target="_blank"
                                rel="noreferrer"
                                className={buttonClasses({ variant: 'primary', className: 'h-[46px] w-full' })}
                            >
                                View on GitHub ↗
                            </a>
                            {backupRef && (
                                <>
                                    <HoldButton
                                        label="⟲ Undo push"
                                        hint="Hold for one second to restore the backup this push made."
                                        variant="secondary"
                                        onConfirm={onUndoPush}
                                        className="h-[46px] w-full [&_.hold-fill]:bg-text/10"
                                    />
                                    <p className="text-center text-[12.5px] text-faint">Hold for 1 second to undo</p>
                                </>
                            )}
                        </div>
                    )}

                    {finished && kind === 'download' && downloads && (
                        <div className="flex flex-col gap-2">
                            {/* The files live on the worker's origin, where a browser ignores the
                                download attribute. A new tab keeps the attempt from navigating
                                this page, which would fire the unsaved-edits prompt. */}
                            <a
                                href={downloads.zip}
                                target="_blank"
                                rel="noopener"
                                className={buttonClasses({ variant: 'primary', className: 'h-[46px] w-full' })}
                            >
                                Download .zip
                            </a>
                            <a
                                href={downloads.bundle}
                                target="_blank"
                                rel="noopener"
                                className={buttonClasses({ variant: 'secondary', className: 'h-[46px] w-full' })}
                            >
                                Download .bundle
                            </a>
                            <p className="text-center text-[12.5px] text-faint">GitHub was left untouched.</p>
                        </div>
                    )}

                    {!running && (
                        <div className="flex items-center gap-2">
                            {event?.type === 'failed' && (
                                <Button variant="primary" size="sm" onClick={onRetry}>
                                    Retry
                                </Button>
                            )}
                            <Button variant="ghost" size="sm" onClick={onBack}>
                                {failed ? 'Back' : 'Back to commits'}
                            </Button>
                        </div>
                    )}
                </section>
            </div>

            {stale && !running && (
                <ContributorsNotice stale={stale} branch={branch} fullName={fullName} onDismiss={onDismissStale} />
            )}
        </div>
    );
}
