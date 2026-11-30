import * as React from 'react';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';

const EXIT_MS = 160;

export const Dock = React.memo(function Dock({
    show,
    count,
    disabled,
    onDownload,
    onReview,
}: {
    show: boolean;
    count: number;
    disabled: boolean;
    onDownload: () => void;
    onReview: () => void;
}) {
    // Keep rendering for the exit animation, and keep the last count: it has
    // dropped to zero by the time an undo hides the dock.
    const [mounted, setMounted] = React.useState(show);
    const [shownCount, setShownCount] = React.useState(count);
    if (show && !mounted) setMounted(true);
    if (show && shownCount !== count) setShownCount(count);

    React.useEffect(() => {
        if (show || !mounted) return;
        const id = window.setTimeout(() => setMounted(false), EXIT_MS);
        return () => window.clearTimeout(id);
    }, [show, mounted]);

    if (!mounted) return null;

    return (
        <div
            className={cn(
                'pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-3 sm:px-4 md:left-[232px]',
                show ? 'motion-rise' : 'motion-sink-out',
            )}
        >
            <div
                className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-xl border border-line2 bg-panel px-3 py-2 text-text shadow-float sm:gap-3 sm:px-4 md:w-auto md:justify-start md:gap-5',
                    show && 'pointer-events-auto',
                )}
            >
                <span role="status" className="whitespace-nowrap text-sm font-medium tabular-nums">
                    {shownCount}<span className="max-[359px]:sr-only"> {shownCount === 1 ? 'change' : 'changes'}</span> ready
                </span>
                <div className="flex items-center gap-1 sm:gap-2">
                    <Button variant="ghost" size="sm" disabled={disabled} onClick={onDownload}>
                        Download
                    </Button>
                    <Button variant="primary" size="sm" disabled={disabled} onClick={onReview}>
                        Review &amp; push →
                    </Button>
                </div>
            </div>
        </div>
    );
});
