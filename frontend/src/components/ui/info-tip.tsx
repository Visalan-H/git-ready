import * as React from 'react';
import { cn } from '../../lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

export function InfoTip({
    children,
    label = 'More info',
    className,
}: {
    children: React.ReactNode;
    label?: string;
    className?: string;
}) {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={label}
                    className={cn(
                        'relative inline-flex h-5 w-5 shrink-0 after:absolute after:-inset-1.5 pointer-coarse:after:-inset-3.5 after:content-[""] items-center justify-center rounded-full border border-line2 text-[10px] font-semibold leading-none text-faint hover:text-text hover:border-faint cursor-pointer',
                        className,
                    )}
                >
                    ?
                </button>
            </PopoverTrigger>
            <PopoverContent align="center" className="max-w-xs text-xs leading-relaxed text-mute">
                {children}
            </PopoverContent>
        </Popover>
    );
}
