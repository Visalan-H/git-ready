import * as React from 'react';
import { cn } from '../../lib/utils';

const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EXIT_MS = 150;

// The last few elements that had focus, so a dialog can hand focus back to its opener.
const recentFocus: HTMLElement[] = [];
if (typeof document !== 'undefined') {
    document.addEventListener(
        'focusin',
        (e) => {
            const el = e.target;
            if (!(el instanceof HTMLElement) || el === document.body) return;
            recentFocus.push(el);
            if (recentFocus.length > 8) recentFocus.shift();
        },
        true,
    );
}

function tabStops(root: HTMLElement | null): HTMLElement[] {
    return Array.from(root?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
        // A roving tab list leaves its other tabs at tabIndex -1, so they are not stops.
        (el) => el.tabIndex >= 0 && !el.closest('[inert]') &&(el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0),
    );
}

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

    // Stay mounted for the exit animation after open turns false.
    const [mounted, setMounted] = React.useState(open);
    if (open && !mounted) setMounted(true);
    React.useEffect(() => {
        if (open || !mounted) return;
        const id = window.setTimeout(() => setMounted(false), EXIT_MS);
        return () => window.clearTimeout(id);
    }, [open, mounted]);

    // Move focus into the dialog on open and hand it back to whatever had it on close,
    // so keyboard and screen reader users stay where they were. A caller picks the
    // starting element with data-autofocus; otherwise it is the first control that is
    // not the close button.
    React.useEffect(() => {
        if (!open) return;
        const dialog = dialogRef.current;
        const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const target =
            dialog?.querySelector<HTMLElement>('[data-autofocus]') ??
            Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).find(
                (el) => !el.hasAttribute('data-modal-close'),
            ) ??
            dialog;
        target?.focus();
        return () => {
            // The opener may be gone, such as a menu item in a closed menu, so fall back
            // to the latest element outside the dialog that still exists.
            if (opener && opener !== document.body && opener.isConnected && !dialog?.contains(opener) && !opener.hasAttribute('disabled')) {
                opener.focus();
                return;
            }
            const back = [...recentFocus]
                .reverse()
                .find((el) => el.isConnected && !dialog?.contains(el) && !el.hasAttribute('disabled'));
            back?.focus();
        };
    }, [open]);

    // Freeze the page behind the dialog, and pad for the scrollbar that disappears.
    React.useEffect(() => {
        if (!open) return;
        const { overflow, paddingRight } = document.body.style;
        const gap = window.innerWidth - document.documentElement.clientWidth;
        document.body.style.overflow = 'hidden';
        if (gap > 0) {
            document.body.style.paddingRight = `${(parseFloat(getComputedStyle(document.body).paddingRight) || 0) + gap}px`;
        }
        return () => {
            document.body.style.overflow = overflow;
            document.body.style.paddingRight = paddingRight;
        };
    }, [open]);

    // Keep Tab inside the dialog. aria-modal tells assistive tech the page behind is
    // inert, but the browser still tabs into it.
    function trapTab(e: React.KeyboardEvent) {
        if (e.key !== 'Tab') return;
        const dialog = dialogRef.current;
        const items = tabStops(dialog);
        if (!items.length) return e.preventDefault();

        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement as HTMLElement | null;
        const before = (el: HTMLElement) => !!active && !!(active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
        const after = (el: HTMLElement) => !!active && !!(active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING);

        // Focus on something that is not in the list, such as a scrollable area, still wraps at the ends.
        const atStart = active === first || active === dialog || (!items.includes(active as HTMLElement) && !after(first));
        const atEnd = active === last || (!items.includes(active as HTMLElement) && !before(last));

        if (e.shiftKey && atStart) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && atEnd) {
            e.preventDefault();
            first.focus();
        }
    }

    React.useEffect(() => {
        if (!open) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            // An open popover takes the key first. A closing one, such as the account menu
            // that opened this dialog, still swallows Escape for a moment, so run before it.
            if (document.querySelector('[data-radix-popper-content-wrapper] [data-state="open"]')) return;
            onClose();
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [open, onClose]);

    if (!mounted) return null;
    const closing = !open;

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
            className={cn(
                'fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-scrim backdrop-blur-sm',
                closing ? 'motion-fade-out pointer-events-none' : 'motion-fade',
            )}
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
                    'w-full rounded-xl border border-line focus:outline-none',
                    'bg-panel text-text',
                    'shadow-float',
                    'p-6 flex flex-col gap-4 max-h-[85vh] overflow-y-auto',
                    closing ? 'motion-dialog-out' : 'motion-dialog',
                    maxWidths[maxWidth],
                    className,
                )}
            >
                {(title || description) && (
                    <div className="flex items-start justify-between border-b border-line pb-3">
                        <div>
                            {title && (
                                <h2 id={titleId} className="text-heading-lg tracking-tight">
                                    {title}
                                </h2>
                            )}
                            {description && (
                                <p id={descriptionId} className="text-xs text-mute mt-0.5">
                                    {description}
                                </p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            data-modal-close
                            className="-mr-1.5 -mt-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-faint hover:text-text hover:bg-panel2 transition-colors"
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
