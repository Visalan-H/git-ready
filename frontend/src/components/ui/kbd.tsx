import * as React from 'react';
import { cn } from '../../lib/utils';

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {
    children: React.ReactNode;
}

export function Kbd({ className, children, ...props }: KbdProps) {
    return (
        <kbd
            className={cn(
                'inline-flex items-center justify-center min-w-[20px] h-5 px-1.5',
                'font-mono text-[11px] font-semibold text-ink-mute dark:text-on-dark-mute',
                'bg-canvas-soft dark:bg-primary-deep',
                'border border-hairline dark:border-hairline-dark rounded-xs',
                'shadow-[0_1px_0_1px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_0_1px_rgba(255,255,255,0.04)]',
                'select-none',
                className,
            )}
            {...props}
        >
            {children}
        </kbd>
    );
}
