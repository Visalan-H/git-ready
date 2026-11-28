import * as React from 'react';
import { cn } from '../../lib/utils';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
    interactive?: boolean;
}

export function Card({ className, interactive, ...props }: CardProps) {
    return (
        <div
            className={cn(
                'rounded-lg border border-line bg-surface p-4 text-fg shadow-[0_1px_3px_rgba(0,0,0,0.03)]',
                interactive &&
                    'cursor-pointer transition-all duration-150 hover:border-faint/60 hover:bg-surface-2/50',
                className,
            )}
            {...props}
        />
    );
}
