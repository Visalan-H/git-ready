import { cn } from '../../lib/utils';

export type Variant = 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'accent';
export type Size = 'sm' | 'md' | 'lg' | 'icon';

const variants: Record<Variant, string> = {
    default: 'bg-accent text-on-accent hover:brightness-110 shadow-[inset_0_1px_0_rgb(255_255_255/0.22)]',
    secondary: 'bg-surface text-fg border border-line hover:bg-surface-2 hover:border-line-strong',
    outline: 'border border-line-strong bg-transparent text-fg hover:bg-surface-2',
    ghost: 'bg-transparent text-mute hover:bg-surface-2 hover:text-fg',
    destructive: 'bg-danger-solid text-on-danger hover:brightness-110',
    accent: 'bg-accent-soft text-accent-text border border-accent-line hover:bg-accent/25',
};

const sizes: Record<Size, string> = {
    sm: 'h-8 px-3 text-xs rounded-md gap-1.5',
    md: 'h-9 px-3.5 text-sm rounded-lg gap-2',
    lg: 'h-11 px-5 text-[15px] rounded-lg gap-2',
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

