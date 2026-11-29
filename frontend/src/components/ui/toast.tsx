import * as React from 'react';
import { cn } from '../../lib/utils';
import { Kbd } from './kbd';

export interface ToastProps {
    message: string;
    actionLabel?: string;
    onAction?: () => void;
    actionHint?: string;
    onDismiss: () => void;
    durationMs?: number;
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

    React.useEffect(() => {
        const id = window.setTimeout(() => dismissRef.current(), durationMs);
        return () => window.clearTimeout(id);
    }, [message, durationMs]);

    return (
        <div
            role="status"
            aria-live="polite"
            className={cn(
                'fixed bottom-6 left-4 z-50 flex items-center gap-3 rounded-xl border border-line2 bg-panel px-4 py-2.5 text-sm text-text shadow-float animate-in fade-in slide-in-from-bottom-2 duration-200',
                className,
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
                    className="flex items-center gap-2 font-medium text-acc-txt hover:underline cursor-pointer"
                >
                    {actionLabel}
                    {actionHint && <Kbd>{actionHint}</Kbd>}
                </button>
            )}
        </div>
    );
}
