import * as React from 'react';
import { cn } from '../../lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
    variant?: 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'destructive' | 'info' | 'purple';
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
    const variants = {
        default: 'bg-primary text-on-primary dark:bg-on-primary dark:text-primary',
        secondary: 'bg-canvas-soft text-ink dark:bg-primary-deep dark:text-on-dark-mute border border-hairline dark:border-hairline-dark',
        outline: 'border border-hairline dark:border-hairline-dark text-ink dark:text-on-dark-mute',
        success: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20',
        warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20',
        destructive: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20',
        info: 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20',
        purple: 'bg-violet-soft/20 text-primary dark:text-violet-soft border border-violet-soft/30',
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
