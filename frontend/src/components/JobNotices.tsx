import type { Downloads } from '../lib/github';
import { describeJob, type JobEvent, type StaleContributors } from '../lib/jobs';
import { buttonClasses } from './ui/button-classes';
import { InfoTip } from './ui/info-tip';

export function ContributorsNotice({
    stale,
    branch,
    fullName,
    onDismiss,
}: {
    stale: StaleContributors;
    branch: string | null;
    fullName: string;
    onDismiss: () => void;
}) {
    const mono = 'font-mono font-semibold';

    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-warn/40 bg-warn-soft px-4 py-2.5 text-[13px] text-text">
            <span className="min-w-0">
                {stale.kind === 'stuck' ? (
                    <>
                        Rename <span className={mono}>{stale.branch}</span> back to <span className={mono}>{branch}</span>{' '}
                        on GitHub.
                    </>
                ) : (
                    'GitHub still lists the AI co-authors.'
                )}
            </span>
            <InfoTip label="Why the contributors list is stale">
                {stale.kind === 'stuck' ? (
                    <>
                        The push went through. To rebuild the contributors list, GitReady renamed{' '}
                        <span className={`${mono} text-text`}>{branch}</span> to{' '}
                        <span className={`${mono} text-text`}>{stale.branch}</span>, but GitHub refused to rename it
                        back. That rename also finishes clearing the list.
                    </>
                ) : (
                    <>
                        {stale.kind === 'download'
                            ? 'Once you push this history, GitHub will still show the AI co-authors, because it caches the contributors list.'
                            : 'The AI co-authors are gone from your commits, but GitHub caches the contributors list.'}{' '}
                        {stale.kind === 'forbidden' &&
                            'GitReady could not rename the branch for you, because that takes admin rights on the repo. '}
                        The list only rebuilds when the default branch is renamed. Rename{' '}
                        <span className={`${mono} text-text`}>{branch}</span> to anything else, then rename it straight
                        back.
                    </>
                )}
            </InfoTip>
            <a
                href={`https://github.com/${fullName}/branches`}
                target="_blank"
                rel="noreferrer"
                className="ml-auto text-[13px] font-medium text-acc-txt underline underline-offset-[3px]"
            >
                Open branches ↗
            </a>
            <button
                type="button"
                onClick={onDismiss}
                className="cursor-pointer text-faint hover:text-text"
                aria-label="Dismiss"
            >
                ✕
            </button>
        </div>
    );
}

export function JobNotices({
    event,
    downloads,
    stale,
    branch,
    fullName,
    running,
    onDismissEvent,
    onDismissStale,
}: {
    event: JobEvent | null;
    downloads: Downloads | null;
    stale: StaleContributors | null;
    branch: string | null;
    fullName: string;
    running: boolean;
    onDismissEvent: () => void;
    onDismissStale: () => void;
}) {
    const pushing = event?.type === 'progress';

    return (
        <>
            {event && (
                <div
                    className={`flex items-center gap-3 rounded-lg border px-4 py-2.5 text-[13px] ${
                        event.type === 'failed'
                            ? 'border-bad/40 bg-bad-soft text-bad'
                            : 'border-line bg-panel2 text-text'
                    }`}
                >
                    <span className="font-medium">{describeJob(event)}</span>
                    {!pushing && (
                        <button
                            type="button"
                            onClick={onDismissEvent}
                            className="ml-auto cursor-pointer text-faint hover:text-text"
                            aria-label="Dismiss"
                        >
                            ✕
                        </button>
                    )}
                </div>
            )}

            {stale && !running && (
                <ContributorsNotice stale={stale} branch={branch} fullName={fullName} onDismiss={onDismissStale} />
            )}

            {downloads && !running && (
                <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-acc-line bg-acc-soft p-4 text-xs sm:flex-row sm:items-center">
                    <div>
                        <p className="font-semibold text-text">Rewritten history ready for download</p>
                        <p className="text-mute">GitHub was untouched. You can test and push this bundle locally.</p>
                    </div>

                    {/* The files live on the worker's origin, where a browser ignores the
                        download attribute. A new tab keeps the attempt from navigating
                        this page, which would fire the unsaved-edits prompt. */}
                    <div className="flex shrink-0 items-center gap-2">
                        <a
                            href={downloads.zip}
                            target="_blank"
                            rel="noopener"
                            className={buttonClasses({ variant: 'secondary', size: 'sm', className: 'gap-1 text-xs' })}
                        >
                            Download .zip
                        </a>
                        <a
                            href={downloads.bundle}
                            target="_blank"
                            rel="noopener"
                            className={buttonClasses({ variant: 'secondary', size: 'sm', className: 'gap-1 text-xs' })}
                        >
                            .bundle
                        </a>
                    </div>
                </div>
            )}
        </>
    );
}
