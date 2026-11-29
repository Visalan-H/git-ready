import { Button } from '../ui/button';

export function Dock({
    count,
    disabled,
    onDownload,
    onReview,
}: {
    count: number;
    disabled: boolean;
    onDownload: () => void;
    onReview: () => void;
}) {
    return (
        <div className="fixed inset-x-0 bottom-6 z-40 flex justify-center px-4 animate-in slide-in-from-bottom-4 duration-200">
            <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-line2 bg-panel px-4 py-2 text-text shadow-float md:w-auto md:justify-start md:gap-5">
                <span className="whitespace-nowrap text-sm font-medium tabular-nums">
                    {count} {count === 1 ? 'change' : 'changes'} ready
                </span>
                <div className="flex items-center gap-2">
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
}
