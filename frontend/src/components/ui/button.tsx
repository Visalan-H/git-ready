import * as React from 'react';
import { cn } from '../../lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'accent';
    size?: 'sm' | 'md' | 'lg' | 'icon';
    isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant = 'default', size = 'md', isLoading, disabled, children, ...props }, ref) => {
        const variants = {
            // button-primary-dark: the dominant rounded-rectangle CTA
            default:
                'bg-primary text-on-primary hover:bg-primary-deep dark:bg-on-primary dark:text-primary dark:hover:brightness-90 shadow-sm',
            secondary:
                'bg-canvas-soft text-ink hover:bg-hairline/40 dark:bg-primary dark:text-on-primary dark:hover:bg-primary-deep border border-hairline dark:border-hairline-dark',
            // button-secondary-outline
            outline:
                'border border-hairline-dark/60 dark:border-hairline-dark bg-transparent text-ink dark:text-on-dark-mute hover:bg-canvas-soft dark:hover:bg-primary',
            ghost:
                'bg-transparent text-ink-mute dark:text-on-dark-mute hover:bg-canvas-soft dark:hover:bg-primary/60 hover:text-ink dark:hover:text-on-primary',
            destructive:
                'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600/90 dark:hover:bg-rose-600 shadow-sm',
            // The one hue accent: teal, the brand's signature. Reserved for the primary
            // action in a view (Quick Fixes, the main CTA).
            accent:
                'bg-teal-mid text-white hover:bg-teal-deep dark:bg-teal-bright dark:text-teal-deep dark:hover:brightness-110 shadow-sm',
        };

        const sizes = {
            sm: 'h-8 px-2.5 text-xs rounded-md gap-1.5',
            md: 'h-9 px-3.5 text-sm rounded-md gap-2',
            lg: 'h-10 px-4 text-sm text-button rounded-md gap-2',
            icon: 'h-8 w-8 rounded-md p-0 flex items-center justify-center',
        };

        return (
            <button
                ref={ref}
                disabled={disabled || isLoading}
                className={cn(
                    'inline-flex items-center justify-center text-button-cap whitespace-nowrap select-none',
                    'transition-all duration-150 active:scale-[0.98]',
                    'disabled:opacity-50 disabled:pointer-events-none disabled:active:scale-100 cursor-pointer disabled:cursor-not-allowed',
                    sizes[size],
                    variants[variant],
                    className,
                )}
                {...props}
            >
                {isLoading ? (
                    <>
                        <svg
                            className="animate-spin -ml-0.5 h-3.5 w-3.5 text-current"
                            xmlns="http://www.w3.org/2000/svg"
                            fill="none"
                            viewBox="0 0 24 24"
                        >
                            <circle
                                className="opacity-25"
                                cx="12"
                                cy="12"
                                r="10"
                                stroke="currentColor"
                                strokeWidth="4"
                            />
                            <path
                                className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                            />
                        </svg>
                        <span>{children}</span>
                    </>
                ) : (
                    children
                )}
            </button>
        );
    },
);
Button.displayName = 'Button';
