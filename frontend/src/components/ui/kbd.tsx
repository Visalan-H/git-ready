import * as React from 'react';
import { cn } from '../../lib/utils';

export function Kbd({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
    return (
        <kbd
            className={cn(
                'inline-flex items-center rounded-[5px] border border-line2 bg-panel2 px-1.5 py-px font-mono text-[11px] font-medium text-mute',
                className,
            )}
            {...props}
        />
    );
}
