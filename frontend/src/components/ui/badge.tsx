import * as React from 'react';
import { cn } from '../../lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
    variant?: 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'destructive' | 'info' | 'purple';
}

const variants = {
    default: 'bg-text text-bg',
    secondary: 'bg-panel2 text-mute border border-line',
    outline: 'border border-line2 text-mute',
    success: 'bg-acc-soft text-acc-txt border border-acc-line',
    warning: 'bg-warn-soft text-warn border border-warn/30',
    destructive: 'bg-bad-soft text-bad border border-bad/30',
    info: 'bg-ai/10 text-ai border border-ai/30',
    purple: 'bg-ai/10 text-ai border border-ai/30',
};

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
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
