import { useEffect, useState } from 'react';
import { ArrowLeft, Check, ExternalLink, Undo2, X } from 'lucide-react';
import type { Commit, Downloads, Edits } from '../../lib/github';
import { describeJob, type JobEvent, type StaleContributors } from '../../lib/jobs';
import { jobSteps, type JobKind, type Step, type Timeline } from '../../lib/steps';
import { useNow } from '../../hooks/useJobTimeline';
import { cn } from '../../lib/utils';
import { ContributorsNotice, DownloadLinks } from '../JobNotices';
import { isDemo } from '../../lib/demo';
import { ReviewPane } from '../ReviewPane';
import { Button } from '../ui/button';
import { buttonClasses } from '../ui/button-classes';

/** What the job was started with, kept after the edits are cleared. */
export interface JobInfo {
    kind: JobKind;
    refreshes: boolean;
    commits: Commit[];
    edits: Edits;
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
    /** Reloads the commit history. The action for a job whose outcome is unknown. */
    onReload: () => void;
    /** Restores the backup the finished push made. */
    onUndoPush: () => void;
}

// A download link without a reported expiry is assumed to live this long.
const FALLBACK_LIFETIME_MS = 10 * 60 * 1000;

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
                'relative grid h-12 grid-cols-[32px_1fr_auto] items-center text-sm',
                'before:absolute before:left-[11px] before:top-[30px] before:h-9 before:w-0.5 before:bg-line2 last:before:hidden',
                state === 'done' && 'before:bg-acc',
                state === 'pending' && 'text-faint',
                state === 'failed' && 'text-bad',
            )}
        >
            <span
                aria-hidden="true"
                className={cn(
                    'relative z-10 grid h-6 w-6 place-items-center rounded-full border-2 border-line2 bg-panel text-faint',
                    state === 'done' && 'border-acc bg-acc text-acc-ink',
                    state === 'active' && 'border-acc shadow-[0_0_0_5px_var(--acc-soft)]',
                    state === 'failed' && 'border-bad text-bad',
                )}
            >
                {state === 'done' && <Check size={14} strokeWidth={3} />}
                {state === 'failed' && <X size={14} strokeWidth={3} />}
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

// A contributors refresh renames the default branch away and back, and GitHub keeps
// redirecting the branch URL to the temporary name for a while. The bare commits page
// always shows the default branch, so it skips that redirect.
function commitsUrl(fullName: string, branch: string | null, event: JobEvent | null): string {
    const renamed = event?.type === 'done' && event.contributors !== undefined;
    if (renamed || !branch) return `https://github.com/${fullName}/commits`;
    return `https://github.com/${fullName}/commits/${branch.split('/').map(encodeURIComponent).join('/')}`;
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
    onReload,
    onUndoPush,
}: JobViewProps) {
    const now = useNow(running);
    const kind = job?.kind ?? 'push';
    const edited = job ? Object.keys(job.edits).length : 0;
    // The demo packages nothing, so its last step must not claim a download.
    const steps = jobSteps({ kind, refreshes: job?.refreshes ?? false, commits: edited, event, timeline, now }).filter(
        (step) => !(isDemo && kind === 'download' && step.key === 'package'),
    );
    const titles = TITLES[kind];

    const finished = event?.type === 'done';
    const lost = event?.type === 'lost';
    const failed = event?.type === 'failed' || event?.type === 'lease-rejected' || lost;
    const title = running || !event
        ? `${titles.running}${kind === 'push' ? ` ${branch}` : kind === 'restore' ? ` ${branch}` : ''}`
        : finished
          ? titles.done
          : lost
            ? 'Lost track of this job'
            : failed
              ? titles.failed
              : 'Nothing to push';
    const backupRef = event?.type === 'done' && kind === 'push' ? event.backupRef : undefined;
    const showTable = job && kind !== 'restore' && edited > 0;

    // The links die on the worker after a while, so the buttons must not outlive them.
    const linksLive = finished && kind === 'download' && !!downloads;
    const expiresAt = event?.type === 'done' ? event.expiresAt : undefined;
    const [expired, setExpired] = useState(false);
    useEffect(() => {
        if (!linksLive) return;
        const at = expiresAt ?? Date.now() + FALLBACK_LIFETIME_MS;
        const id = setTimeout(() => setExpired(true), Math.max(0, at - Date.now()));
        return () => {
            clearTimeout(id);
            setExpired(false);
        };
    }, [linksLive, expiresAt]);

    // A new screen starts at its heading, so keyboard and screen reader users keep their place.
    useEffect(() => {
        document.getElementById('job-title')?.focus({ preventScroll: true });
    }, []);

    return (
        <div className="flex flex-col gap-4">
            <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-6', showTable && 'lg:grid-cols-[minmax(0,1fr)_340px]')}>
                {showTable && (
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={onBack}
                            disabled={running}
                            aria-hidden={running || undefined}
                            tabIndex={running ? -1 : undefined}
                            className={cn('-ml-2.5 mb-1 min-h-8 w-fit', running && 'invisible')}
                        >
                            <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
                            Back to commits
                        </Button>
                        <h1 className="font-serif text-[28px] leading-tight text-text">Before and after</h1>
                        <p className="text-sm text-mute">
                            {edited} {edited === 1 ? 'commit changes' : 'commits change'}. Your files stay the same.
                        </p>
                        <ReviewPane
                            commits={job.commits}
                            edits={job.edits}
                            className={cn('mt-4 transition-opacity duration-200', running && 'opacity-45')}
                        />
                    </div>
                )}

                <section
                    aria-live="polite"
                    className={cn(
                        'flex flex-col gap-4 rounded-xl border border-line bg-panel p-6 lg:self-start',
                        !showTable && 'max-w-md',
                    )}
                >
                    <h2 id="job-title" tabIndex={-1} className="font-serif text-2xl text-text outline-none">
                        <span key={title} className="motion-fade">
                            {title}
                        </span>
                    </h2>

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

                    {running && <p className="text-[13px] text-mute">Safe to leave this page. The job keeps running.</p>}

                    {finished && kind === 'push' && (
                        <div className="flex flex-col gap-2">
                            {isDemo ? (
                                <>
                                    <Button variant="primary" className="h-[46px] w-full" disabled>
                                        View on GitHub
                                        <ExternalLink size={14} strokeWidth={2} aria-hidden="true" />
                                    </Button>
                                    <p className="text-center text-[13px] text-mute">Not in the demo</p>
                                </>
                            ) : (
                                <a
                                    href={commitsUrl(fullName, branch, event)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className={buttonClasses({ variant: 'primary', className: 'h-[46px] w-full gap-2' })}
                                >
                                    View on GitHub
                                    <ExternalLink size={14} strokeWidth={2} aria-hidden="true" />
                                </a>
                            )}
                            {backupRef && (
                                <>
                                    <Button variant="secondary" className="h-[46px] w-full" onClick={onUndoPush}>
                                        <Undo2 size={14} strokeWidth={2} aria-hidden="true" />
                                        Undo push
                                    </Button>
                                    <p className="text-center text-[13px] text-mute">Hold to confirm on the next screen</p>
                                </>
                            )}
                        </div>
                    )}

                    {finished && kind === 'download' && !downloads && isDemo && (
                        <p className="text-[13px] text-mute">Downloads are off in the demo.</p>
                    )}

                    {linksLive && !expired && (
                        <div className="flex flex-col gap-2">
                            <DownloadLinks downloads={downloads} stacked />
                            <p className="text-center text-[13px] text-mute">GitHub was left untouched.</p>
                        </div>
                    )}

                    {linksLive && expired && (
                        <div className="flex flex-col gap-2">
                            <p className="text-[13px] text-mute">These downloads expired. Run the download again.</p>
                            <Button variant="secondary" className="h-[46px] w-full" onClick={onRetry}>
                                Download again
                            </Button>
                        </div>
                    )}

                    {!running && (showTable ? event?.type === 'failed' || lost : true) && (
                        <div className="flex items-center gap-2">
                            {event?.type === 'failed' && (
                                <Button variant="primary" size="sm" onClick={onRetry}>
                                    Retry
                                </Button>
                            )}
                            {lost && (
                                <Button variant="primary" size="sm" onClick={onReload}>
                                    Reload history
                                </Button>
                            )}
                            {!showTable && (
                                <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2.5 min-h-8">
                                    <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
                                    Back to commits
                                </Button>
                            )}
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
