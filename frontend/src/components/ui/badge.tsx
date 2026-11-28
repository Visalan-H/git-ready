import * as React from 'react';
import { cn } from '../../lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
    variant?: 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'destructive' | 'info' | 'purple';
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
    const variants = {
        default: 'bg-accent text-on-accent',
        secondary: 'bg-surface-2 text-mute border border-line',
        outline: 'border border-line text-mute',
        success: 'bg-accent-soft text-accent-text border border-accent-line',
        warning: 'bg-warn/10 text-warn border border-warn/25',
        destructive: 'bg-danger/10 text-danger border border-danger/25',
        info: 'bg-accent-soft text-accent-text border border-accent-line',
        purple: 'bg-accent-soft text-accent-text border border-accent-line',
    };

    return (
        <div
            className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tracking-tight whitespace-nowrap select-none',
                variants[variant],
                className,
            )}
            {...props}
        />
    );
}
