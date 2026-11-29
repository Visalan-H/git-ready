import * as React from 'react';
import { cn } from '../../lib/utils';
import { Kbd } from './kbd';

const EXIT_MS = 160;

export interface ToastProps {
    message: string;
    actionLabel?: string;
    onAction?: () => void;
    actionHint?: string;
    onDismiss: () => void;
    durationMs?: number;
    /** Positions the toast's full-width track, for example `bottom-24 md:left-[232px]`. */
    className?: string;
}

export function Toast({
    message,
    actionLabel,
    onAction,
    actionHint,
    onDismiss,
    durationMs = 6000,
    className,
}: ToastProps) {
    const dismissRef = React.useRef(onDismiss);
    React.useEffect(() => {
        dismissRef.current = onDismiss;
    });

    const [leaving, setLeaving] = React.useState(false);
    const [paused, setPaused] = React.useState(false);

    // Plays the exit, then hands control back to the owner.
    const dismiss = React.useCallback(() => setLeaving(true), []);

    React.useEffect(() => {
        if (!leaving) return;
        const id = window.setTimeout(() => dismissRef.current(), EXIT_MS);
        return () => window.clearTimeout(id);
    }, [leaving]);

    const [shownMessage, setShownMessage] = React.useState(message);
    if (shownMessage !== message) {
        setShownMessage(message);
        setLeaving(false);
    }

    React.useEffect(() => {
        if (paused || leaving) return;
        const id = window.setTimeout(dismiss, durationMs);
        return () => window.clearTimeout(id);
    }, [message, durationMs, paused, leaving, dismiss]);

    return (
        <div className={cn('pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4', className)}>
            <div
                role="status"
                aria-live="polite"
                onMouseEnter={() => setPaused(true)}
                onMouseLeave={() => setPaused(false)}
                onFocus={() => setPaused(true)}
                onBlur={() => setPaused(false)}
                className={cn(
                    'pointer-events-auto flex items-center gap-3 rounded-xl border border-line2 bg-panel px-4 py-2 text-sm text-text shadow-float',
                    leaving ? 'motion-sink-out' : 'motion-rise',
                )}
            >
                <span>{message}</span>
                {actionLabel && onAction && (
                    <button
                        type="button"
                        onClick={() => {
                            onAction();
                            onDismiss();
                        }}
                        className="-my-1 flex min-h-8 items-center gap-2 rounded-md px-1.5 font-medium text-acc-txt hover:underline cursor-pointer"
                    >
                        {actionLabel}
                        {actionHint && <Kbd>{actionHint}</Kbd>}
                    </button>
                )}
            </div>
        </div>
    );
}
