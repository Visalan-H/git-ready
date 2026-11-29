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
                'rounded-lg border border-line bg-panel p-4 text-text ',
                interactive &&
                    'cursor-pointer transition-all duration-150 hover:border-faint/60 hover:bg-panel2/50',
                className,
            )}
            {...props}
        />
    );
}
