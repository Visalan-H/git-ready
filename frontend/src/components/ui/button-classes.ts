import { cn } from '../../lib/utils';

export type Variant = 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'accent';
export type Size = 'sm' | 'md' | 'lg' | 'icon';

const variants: Record<Variant, string> = {
    // button-primary-dark: the dominant rounded-rectangle CTA
    default:
        'bg-primary text-on-primary hover:opacity-80 dark:bg-on-primary dark:text-primary dark:hover:opacity-80 shadow-sm',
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

const sizes: Record<Size, string> = {
    sm: 'h-8 px-2.5 text-xs rounded-md gap-1.5',
    md: 'h-9 px-3.5 text-sm rounded-md gap-2',
    lg: 'h-10 px-4 text-sm text-button rounded-md gap-2',
    icon: 'h-8 w-8 rounded-md p-0 flex items-center justify-center',
};

/**
 * Button styling on its own, for elements that must not be a <button>. A download
 * link styled this way stays one focusable <a> instead of a button nested in a link.
 */
export function buttonClasses({
    variant = 'default',
    size = 'md',
    className,
}: { variant?: Variant; size?: Size; className?: string } = {}) {
    return cn(
        'inline-flex items-center justify-center text-button-cap whitespace-nowrap select-none',
        'transition-all duration-150 active:scale-[0.98]',
        'disabled:opacity-50 disabled:pointer-events-none disabled:active:scale-100 cursor-pointer disabled:cursor-not-allowed',
        sizes[size],
        variants[variant],
        className,
    );
}

