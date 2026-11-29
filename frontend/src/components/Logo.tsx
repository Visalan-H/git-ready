import { useId } from 'react';

export function Logo({ className, labelClassName }: { className?: string; labelClassName?: string }) {
    const cut = `gr-cut-${useId().replace(/:/g, '')}`;
    return (
        <span className={`inline-flex items-center gap-2 text-[15px] text-text ${className ?? ''}`}>
            <svg width="22" height="22" viewBox="0 0 64 64" fill="none" aria-hidden="true" className="shrink-0 -translate-y-[0.5px]">
                <defs>
                    <mask id={cut} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
                        <rect width="64" height="64" fill="#fff" />
                        <g stroke="#000" strokeWidth="3" strokeLinecap="butt" strokeLinejoin="round" fill="none">
                            <path d="M0 20H16C25 20 26 32 36 32M0 44H16C25 44 26 32 36 32M0 32H40" />
                            <circle cx="46.5" cy="32" r="5.5" />
                        </g>
                    </mask>
                </defs>
                <circle cx="32" cy="32" r="29" fill="currentColor" mask={`url(#${cut})`} />
            </svg>
            <span className={`font-brand font-semibold tracking-[-0.035em] ${labelClassName ?? ''}`}>GitReady</span>
        </span>
    );
}
