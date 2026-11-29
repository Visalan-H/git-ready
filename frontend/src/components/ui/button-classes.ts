import { cn } from '../../lib/utils';

export type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type Size = 'sm' | 'md' | 'icon';

const variants: Record<Variant, string> = {
    primary: 'bg-acc text-acc-ink hover:brightness-110 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]',
    secondary: 'bg-panel text-text border border-line2 hover:bg-panel2',
    ghost: 'bg-transparent text-mute hover:bg-panel2 hover:text-text',
    danger: 'bg-bad-soft text-bad border border-bad/40 hover:bg-bad/20',
};

const sizes: Record<Size, string> = {
    sm: 'h-[30px] px-2.5 text-[12.5px] rounded-[7px] gap-1.5',
    md: 'h-[38px] px-4 text-sm rounded-lg gap-2',
    icon: 'h-[30px] w-[30px] rounded-[7px] p-0',
};

/**
 * Button styling on its own, for elements that must not be a <button>. A download
 * link styled this way stays one focusable <a> instead of a button nested in a link.
 */
export function buttonClasses({
    variant = 'primary',
    size = 'md',
    className,
}: { variant?: Variant; size?: Size; className?: string } = {}) {
    return cn(
        'inline-flex items-center justify-center font-medium whitespace-nowrap select-none',
        'active:scale-[0.98] cursor-pointer',
        'disabled:opacity-50 disabled:pointer-events-none disabled:active:scale-100 disabled:cursor-not-allowed',
        sizes[size],
        variants[variant],
        className,
    );
}
