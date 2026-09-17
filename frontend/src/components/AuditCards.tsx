import type { Finding } from '../lib/github';

function severityLabel(severity: number) {
    if (severity >= 3) return 'High';
    if (severity >= 2) return 'Medium';
    return 'Low';
}

export function AuditCards({
    findings,
    window,
    selected,
    onSelect,
}: {
    findings: Finding[];
    window: number;
    selected: string | null;
    onSelect: (id: string | null) => void;
}) {
    if (!findings.length) {
        return (
            <div className="flex items-center gap-3 rounded-md border border-teal-mid/30 bg-teal-mid/[0.04] p-4 dark:border-teal-bright/20">
                <span className="text-teal-mid dark:text-teal-bright font-mono font-bold text-sm">✓</span>
                <div>
                    <p className="text-sm font-semibold text-ink dark:text-on-primary">Clean history</p>
                    <p className="text-xs text-ink-mute dark:text-on-dark-mute">
                        Nothing to fix in the last {window} commits. This log is ready for review.
                    </p>
                </div>
            </div>
        );
    }

    // Worst first — order is the primary encoding channel.
    const ordered = [...findings].sort((a, b) => b.severity - a.severity || b.count - a.count);
    const total = findings.reduce((sum, f) => sum + f.count, 0);

    return (
        <section className="flex flex-col">
            <div className="flex items-baseline justify-between pb-2">
                <div className="flex items-baseline gap-2">
                    <h2 className="section-eyebrow text-ink-mute dark:text-on-dark-mute">Audit findings</h2>
                    <span className="text-xs text-ink-faint dark:text-on-dark-faint">
                        {total} across last {window} commits
                    </span>
                </div>

                {selected && (
                    <button
                        type="button"
                        onClick={() => onSelect(null)}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-mono text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary"
                    >
                        <span>[clear filter]</span>
                    </button>
                )}
            </div>

            {/* A list, not a grid of cards: findings read top-to-bottom, worst first. */}
            <ul className="overflow-hidden rounded-md border border-hairline dark:border-hairline-dark divide-y divide-hairline dark:divide-hairline-dark">
                {ordered.map((finding) => {
                    const active = selected === finding.id;
                    return (
                        <li key={finding.id}>
                            <button
                                type="button"
                                onClick={() => onSelect(active ? null : finding.id)}
                                aria-pressed={active}
                                className={`group flex w-full cursor-pointer items-center gap-3.5 px-3.5 py-3 text-left transition-colors ${
                                    active
                                        ? 'bg-teal-bright/[0.07] dark:bg-teal-bright/[0.08]'
                                        : 'bg-canvas hover:bg-canvas-soft dark:bg-primary-panel dark:hover:bg-primary-raised/50'
                                }`}
                            >
                                <span className="min-w-0 flex-1">
                                    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                        <span className="text-sm font-semibold text-ink dark:text-on-primary">
                                            {finding.title}
                                        </span>
                                        <span className="shrink-0 text-[11px] uppercase tracking-wide text-ink-faint dark:text-on-dark-faint">
                                            {severityLabel(finding.severity)}
                                        </span>
                                    </span>
                                    <span className="mt-0.5 line-clamp-2 block text-xs text-ink-mute dark:text-on-dark-mute">
                                        {finding.detail}
                                    </span>
                                </span>

                                <span className="flex shrink-0 items-center gap-3">
                                    <span className="text-right">
                                        <span className="block font-mono text-sm font-semibold tabular-nums text-ink dark:text-on-primary">
                                            {finding.count}
                                        </span>
                                        <span className="block text-[10px] text-ink-faint dark:text-on-dark-faint">
                                            {finding.count === 1 ? 'commit' : 'commits'}
                                        </span>
                                    </span>
                                    <span
                                        className={`font-mono text-xs transition-transform ${
                                            active
                                                ? 'text-teal-mid dark:text-teal-bright font-bold'
                                                : 'text-ink-faint/50 group-hover:text-ink-mute'
                                        }`}
                                    >
                                        →
                                    </span>
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
