import * as React from 'react';
import { cn } from '../../lib/utils';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
    interactive?: boolean;
}

export function Card({ className, interactive, ...props }: CardProps) {
    return (
        <div
            className={cn(
                // card-feature-light: rounded.lg (12px), canvas background, hairline border
                'rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary p-4 text-ink dark:text-on-primary shadow-[0_1px_3px_rgba(0,0,0,0.03)] dark:shadow-none',
                interactive &&
                    'cursor-pointer transition-all duration-150 hover:border-ink-faint/60 dark:hover:border-on-dark-faint/60 hover:bg-canvas-soft/50 dark:hover:bg-primary-deep/60',
                className,
            )}
            {...props}
        />
    );
}
