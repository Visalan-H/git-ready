import * as React from 'react';
import { HOLD_MS, holdProgress, holdShown } from '../../lib/hold';
import { cn } from '../../lib/utils';
import { buttonClasses, type Size, type Variant } from './button-classes';

export interface HoldButtonProps {
    label: string;
    hint?: string;
    onConfirm: () => void;
    variant?: Variant;
    size?: Size;
    disabled?: boolean;
    durationMs?: number;
    className?: string;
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
}: HoldButtonProps) {
    const [progress, setProgress] = React.useState(0);
    const startRef = React.useRef<number | null>(null);
    const frameRef = React.useRef<number>(0);
    const onConfirmRef = React.useRef(onConfirm);
    const hintId = React.useId();

    React.useEffect(() => {
        onConfirmRef.current = onConfirm;
    });

    const cancel = React.useCallback(() => {
        startRef.current = null;
        cancelAnimationFrame(frameRef.current);
        setProgress(0);
    }, []);

    const start = React.useCallback(() => {
        if (startRef.current !== null) return;
        startRef.current = performance.now();
        const tick = (now: number) => {
            if (startRef.current === null) return;
            const p = holdProgress(now - startRef.current, durationMs);
            setProgress(p);
            if (p >= 1) {
                startRef.current = null;
                onConfirmRef.current();
                return;
            }
            frameRef.current = requestAnimationFrame(tick);
        };
        frameRef.current = requestAnimationFrame(tick);
    }, [durationMs]);

    React.useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

    const shown = holdShown(progress, prefersReducedMotion());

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
                onPointerUp={cancel}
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
                    if (e.key === ' ' || e.key === 'Enter') cancel();
                }}
                onBlur={cancel}
                className={buttonClasses({
                    variant,
                    size,
                    className: cn('relative overflow-hidden touch-none', className),
                })}
            >
                <span
                    aria-hidden="true"
                    className="hold-fill absolute inset-y-0 left-0 bg-white/25 origin-left"
                    style={{ width: `${shown * 100}%` }}
                />
                <span className="relative">{label}</span>
            </button>
            <span id={hintId} className="sr-only">
                {hint}
            </span>
        </>
    );
}
