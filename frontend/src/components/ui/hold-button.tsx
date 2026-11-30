import * as React from 'react';
import { HOLD_MS, holdProgress, holdShown } from '../../lib/hold';
import { useLatest } from '../../hooks/useLatest';
import { cn } from '../../lib/utils';
import { buttonClasses, type Size, type Variant } from './button-classes';
import { Button } from './button';
import { Modal } from './modal';

// A press shorter than this counts as a tap and opens the confirm dialog.
const TAP_MS = 300;

export interface HoldButtonProps {
    label: string;
    hint?: string;
    onConfirm: () => void;
    variant?: Variant;
    size?: Size;
    disabled?: boolean;
    durationMs?: number;
    className?: string;
    /** Heading of the confirm dialog that replaces holding. */
    confirmTitle?: string;
    /** Body of the confirm dialog. */
    confirmText?: string;
}

function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function HoldButton({
    label,
    hint = 'Hold to confirm',
    onConfirm,
    variant = 'primary',
    size = 'md',
    disabled,
    durationMs = HOLD_MS,
    className,
    confirmTitle = 'Are you sure?',
    confirmText = 'This does the same as holding the button.',
}: HoldButtonProps) {
    const [asking, setAsking] = React.useState(false);
    const [progress, setProgress] = React.useState(0);
    const startRef = React.useRef<number | null>(null);
    const keyedRef = React.useRef(false);
    const frameRef = React.useRef<number>(0);
    const onConfirmRef = React.useRef(onConfirm);
    const nudgeTimer = React.useRef(0);
    const [nudge, setNudge] = React.useState(false);
    const hintId = React.useId();
    const disabledRef = useLatest(disabled);

    // Close the dialog if the button turns off while it is open.
    if (disabled && asking) setAsking(false);

    React.useEffect(() => {
        onConfirmRef.current = onConfirm;
    });

    const cancel = React.useCallback(() => {
        if (startRef.current !== null) {
            setNudge(true);
            window.clearTimeout(nudgeTimer.current);
            nudgeTimer.current = window.setTimeout(() => setNudge(false), 1500);
        }
        startRef.current = null;
        cancelAnimationFrame(frameRef.current);
        setProgress(0);
    }, []);

    // A tap, or a click from voice control or a switch, asks in a dialog instead.
    const release = React.useCallback(() => {
        const began = startRef.current;
        if (began !== null && performance.now() - began < TAP_MS) {
            startRef.current = null;
            cancelAnimationFrame(frameRef.current);
            setProgress(0);
            if (!disabledRef.current) setAsking(true);
            return;
        }
        cancel();
    }, [cancel, disabledRef]);

    const start = React.useCallback(() => {
        if (startRef.current !== null) return;
        startRef.current = performance.now();
        const tick = (now: number) => {
            if (startRef.current === null) return;
            const p = holdProgress(now - startRef.current, durationMs);
            setProgress(p);
            if (p >= 1) {
                startRef.current = null;
                window.clearTimeout(nudgeTimer.current);
                setNudge(false);
                if (!disabledRef.current) onConfirmRef.current();
                return;
            }
            frameRef.current = requestAnimationFrame(tick);
        };
        frameRef.current = requestAnimationFrame(tick);
    }, [durationMs, disabledRef]);

    // A hold in progress when the button turns off must not finish.
    React.useEffect(() => {
        if (!disabled) return;
        startRef.current = null;
        cancelAnimationFrame(frameRef.current);
    }, [disabled]);

    React.useEffect(
        () => () => {
            cancelAnimationFrame(frameRef.current);
            window.clearTimeout(nudgeTimer.current);
        },
        [],
    );

    const shown = disabled ? 0 : holdShown(progress, prefersReducedMotion());

    return (
        <>
            <button
                type="button"
                disabled={disabled}
                aria-describedby={hintId}
                onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    start();
                }}
                onPointerUp={release}
                onPointerLeave={cancel}
                onPointerCancel={cancel}
                onContextMenu={(e) => e.preventDefault()}
                onKeyDown={(e) => {
                    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                        e.preventDefault();
                        start();
                    }
                }}
                onKeyUp={(e) => {
                    if (e.key !== ' ' && e.key !== 'Enter') return;
                    // Space clicks on key up, after release() already handled this press.
                    keyedRef.current = true;
                    window.setTimeout(() => (keyedRef.current = false));
                    release();
                }}
                onBlur={cancel}
                onClick={(e) => {
                    // A click with no pointer or key press behind it comes from voice control or a switch.
                    if (e.detail === 0 && !keyedRef.current && startRef.current === null && !disabled) setAsking(true);
                }}
                className={buttonClasses({
                    variant,
                    size,
                    className: cn('relative overflow-hidden touch-none select-none [-webkit-touch-callout:none]', className),
                })}
            >
                <span
                    aria-hidden="true"
                    className="hold-fill absolute inset-y-0 left-0 bg-white/25 origin-left"
                    style={{ width: `${shown * 100}%` }}
                />
                <span className="relative">{nudge ? 'Keep holding' : label}</span>
            </button>
            <span id={hintId} className="sr-only">
                {hint.replace(/\.$/, '')}. Or press once to confirm in a dialog.
            </span>
            <Modal open={asking} onClose={() => setAsking(false)} title={confirmTitle} maxWidth="sm">
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-mute">{confirmText}</p>
                    <div className="flex items-center justify-end gap-2">
                        <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>
                            Cancel
                        </Button>
                        <Button
                            variant={variant === 'danger' ? 'danger' : 'primary'}
                            size="sm"
                            onClick={() => {
                                setAsking(false);
                                if (!disabledRef.current) onConfirmRef.current();
                            }}
                        >
                            Confirm
                        </Button>
                    </div>
                </div>
            </Modal>
        </>
    );
}
