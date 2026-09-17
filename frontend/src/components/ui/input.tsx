import * as React from 'react';
import { cn } from '../../lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
    isMono?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
    ({ className, isMono, type = 'text', ...props }, ref) => {
        return (
            <input
                ref={ref}
                type={type}
                className={cn(
                    // text-input: rounded.sm (6px) per DESIGN.md
                    'h-9 w-full rounded-md border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel px-3 py-1 text-sm text-ink dark:text-on-primary placeholder:text-ink-faint dark:placeholder:text-on-dark-faint transition-colors focus-visible:border-teal-mid dark:focus-visible:border-teal-bright focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-mid dark:focus-visible:ring-teal-bright disabled:cursor-not-allowed disabled:opacity-50',
                    isMono && 'font-mono text-xs',
                    className,
                )}
                {...props}
            />
        );
    },
);
Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
    isMono?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
    ({ className, isMono, ...props }, ref) => {
        return (
            <textarea
                ref={ref}
                className={cn(
                    'w-full rounded-md border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel px-3 py-2 text-sm text-ink dark:text-on-primary placeholder:text-ink-faint dark:placeholder:text-on-dark-faint transition-colors focus-visible:border-teal-mid dark:focus-visible:border-teal-bright focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-mid dark:focus-visible:ring-teal-bright disabled:cursor-not-allowed disabled:opacity-50 resize-y',
                    isMono && 'font-mono text-xs leading-relaxed',
                    className,
                )}
                {...props}
            />
        );
    },
);
Textarea.displayName = 'Textarea';
