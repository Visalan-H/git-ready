import type { Downloads } from '../lib/github';
import { describeJob, type JobEvent, type StaleContributors } from '../lib/jobs';
import { buttonClasses } from './ui/button-classes';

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
                    className={`p-4 rounded-lg border flex items-center gap-3 text-xs ${
                        event.type === 'failed'
                            ? 'bg-bad-soft border-bad/40 text-bad'
                            : 'bg-panel2 border-line text-text'
                    }`}
                >
                    <span className="font-mono font-bold text-xs">
                        {pushing ? '[working]' : event.type === 'done' || event.type === 'noop' ? '[done]' : '[error]'}
                    </span>
                    <span className="font-medium">{describeJob(event)}</span>
                    {!pushing && (
                        <button
                            type="button"
                            onClick={onDismissEvent}
                            className="ml-auto text-faint hover:text-text cursor-pointer"
                            aria-label="Dismiss"
                        >
                            ✕
                        </button>
                    )}
                </div>
            )}

            {stale && !running && (
                <div className="p-4 rounded-lg border border-warn/40 bg-warn-soft flex flex-col sm:flex-row items-start justify-between gap-3 text-xs">
                    <div className="flex flex-col gap-1">
                        {stale.kind === 'stuck' ? (
                            <>
                                <p className="font-semibold text-bad">Your default branch needs its name back</p>
                                <p className="text-mute leading-relaxed">
                                    The push went through. To rebuild the contributors list, GitReady renamed{' '}
                                    <span className="font-mono font-semibold text-text">{branch}</span> to{' '}
                                    <span className="font-mono font-semibold text-text">{stale.branch}</span>, but GitHub
                                    refused to rename it back. Rename it to{' '}
                                    <span className="font-mono font-semibold text-text">{branch}</span> on GitHub now.
                                    That rename also finishes clearing the list.
                                </p>
                            </>
                        ) : (
                            <>
                                <p className="font-semibold text-text">One more step to clear the contributors list</p>
                                <p className="text-mute leading-relaxed">
                                    {stale.kind === 'download'
                                        ? 'Once you push this history, GitHub will still show the AI co-authors, because it caches the contributors list.'
                                        : 'The AI co-authors are gone from your commits, but GitHub caches the contributors list and still shows them.'}{' '}
                                    {stale.kind === 'forbidden' &&
                                        'GitReady could not rename the branch for you, because renaming the default branch takes admin rights on the repo. '}
                                    The list only rebuilds when the default branch is renamed. Rename{' '}
                                    <span className="font-mono font-semibold text-text">{branch}</span> to anything else,
                                    then rename it straight back.
                                </p>
                            </>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <a
                            href={`https://github.com/${fullName}/branches`}
                            target="_blank"
                            rel="noreferrer"
                            className={buttonClasses({ variant: 'secondary', size: 'sm', className: 'gap-1 text-xs' })}
                        >
                            Open branches on GitHub
                        </a>
                        <button
                            type="button"
                            onClick={onDismissStale}
                            className="text-faint hover:text-text cursor-pointer"
                            aria-label="Dismiss"
                        >
                            ✕
                        </button>
                    </div>
                </div>
            )}

            {downloads && !running && (
                <div className="p-4 rounded-lg border border-acc-line bg-acc-soft flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                    <div>
                        <p className="font-semibold text-text">Rewritten history ready for download</p>
                        <p className="text-mute">GitHub was untouched. You can test and push this bundle locally.</p>
                    </div>

                    {/* The files live on the worker's origin, where a browser ignores the
                        download attribute. A new tab keeps the attempt from navigating
                        this page, which would fire the unsaved-edits prompt. */}
                    <div className="flex items-center gap-2 shrink-0">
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
