export function Logo({ className, labelClassName }: { className?: string; labelClassName?: string }) {
    return (
        <span className={`inline-flex items-center gap-2 text-[15px] font-semibold text-text ${className ?? ''}`}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className="shrink-0">
                <circle cx="5" cy="4.5" r="2.4" className="fill-acc" />
                <circle cx="5" cy="15.5" r="2.4" className="fill-text" />
                <circle cx="15" cy="10" r="2.4" className="fill-text" />
                <path
                    d="M5 7v6M5 8.5c0 1.6 3.6 1.5 7.6 1.5"
                    strokeWidth="1.5"
                    fill="none"
                    className="stroke-text"
                />
            </svg>
            <span className={labelClassName}>GitReady</span>
        </span>
    );
}
