import * as React from 'react';
import { cn } from '../../lib/utils';

const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ModalProps {
    open: boolean;
    onClose: () => void;
    title?: React.ReactNode;
    description?: React.ReactNode;
    children: React.ReactNode;
    className?: string;
    maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl';
}

export function Modal({
    open,
    onClose,
    title,
    description,
    children,
    className,
    maxWidth = 'md',
}: ModalProps) {
    const dialogRef = React.useRef<HTMLDivElement>(null);
    const titleId = React.useId();
    const descriptionId = React.useId();

    // Move focus into the dialog on open and hand it back to whatever had it on close,
    // so keyboard and screen reader users stay where they were.
    React.useEffect(() => {
        if (!open) return;
        const previous = document.activeElement as HTMLElement | null;
        const dialog = dialogRef.current;
        (dialog?.querySelector<HTMLElement>(FOCUSABLE) ?? dialog)?.focus();
        return () => previous?.focus();
    }, [open]);

    // Keep Tab inside the dialog. aria-modal tells assistive tech the page behind is
    // inert, but the browser still tabs into it.
    function trapTab(e: React.KeyboardEvent) {
        if (e.key !== 'Tab') return;
        const dialog = dialogRef.current;
        const items = [...(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
        if (!items.length) return e.preventDefault();

        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;

        if (e.shiftKey && (active === first || active === dialog)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && active === last) {
            e.preventDefault();
            first.focus();
        }
    }

    React.useEffect(() => {
        if (!open) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [open, onClose]);

    if (!open) return null;

    const maxWidths = {
        sm: 'max-w-sm',
        md: 'max-w-md',
        lg: 'max-w-lg',
        xl: 'max-w-xl',
        '2xl': 'max-w-2xl',
        '4xl': 'max-w-4xl',
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
            onClick={onClose}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={title ? titleId : undefined}
                aria-describedby={description ? descriptionId : undefined}
                tabIndex={-1}
                onKeyDown={trapTab}
                onClick={(e) => e.stopPropagation()}
                className={cn(
                    // modal dialogs use rounded.xl (16px) per DESIGN.md's shape scale
                    'w-full rounded-xl border border-hairline dark:border-hairline-dark focus:outline-none',
                    'bg-canvas dark:bg-primary text-ink dark:text-on-primary',
                    'shadow-2xl shadow-black/20 dark:shadow-black/60',
                    'p-6 flex flex-col gap-4 max-h-[85vh] overflow-y-auto animate-in zoom-in-95 duration-150',
                    maxWidths[maxWidth],
                    className,
                )}
            >
                {(title || description) && (
                    <div className="flex items-start justify-between border-b border-hairline dark:border-hairline-dark/80 pb-3">
                        <div>
                            {title && (
                                <h2 id={titleId} className="text-heading-lg tracking-tight">
                                    {title}
                                </h2>
                            )}
                            {description && (
                                <p id={descriptionId} className="text-xs text-ink-mute dark:text-on-dark-mute mt-0.5">
                                    {description}
                                </p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="text-ink-faint hover:text-ink dark:hover:text-on-primary rounded-md p-1 hover:bg-canvas-soft dark:hover:bg-primary-deep transition-colors"
                            aria-label="Close dialog"
                        >
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    </div>
                )}
                <div>{children}</div>
            </div>
        </div>
    );
}
