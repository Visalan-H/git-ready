import type { Finding } from '../lib/github';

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
            <section className="flex flex-col gap-2">
                <div className="flex h-5 items-center justify-between">
                    <h2 className="section-eyebrow text-mute">What we found</h2>
                </div>

                <div className="p-3.5 rounded-lg border border-line bg-surface">
                    <p className="text-xs font-medium text-fg">Clean history</p>
                    <p className="mt-1 text-xs text-mute leading-relaxed">
                        Nothing to fix in the last {window} commits.
                    </p>
                </div>
            </section>
        );
    }

    // Severity 1 is the worst, so ascending puts the highest-impact finding first.
    const ordered = [...findings].sort((a, b) => a.severity - b.severity || b.count - a.count);
    const total = findings.reduce((sum, f) => sum + f.count, 0);

    return (
        <section className="flex flex-col gap-2">
            <div className="flex h-5 items-center justify-between">
                <div className="flex items-center gap-2">
                    <h2 className="section-eyebrow text-mute">What we found</h2>
                    <span className="text-xs text-faint">
                        {total} {total === 1 ? 'issue' : 'issues'}
                    </span>
                </div>

                {selected && (
                    <button
                        type="button"
                        onClick={() => onSelect(null)}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-mono text-mute hover:text-fg"
                    >
                        <span>[clear filter]</span>
                    </button>
                )}
            </div>

            <ul className="overflow-hidden rounded-lg border border-line divide-y divide-line">
                {ordered.map((finding) => {
                    const active = selected === finding.id;
                    return (
                        <li key={finding.id}>
                            <button
                                type="button"
                                onClick={() => onSelect(active ? null : finding.id)}
                                aria-pressed={active}
                                className={`group flex w-full cursor-pointer flex-col gap-2 p-3.5 text-left transition-colors ${
                                    active
                                        ? 'bg-surface-2/80'
                                        : 'bg-surface hover:bg-surface-2/50'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-3 w-full">
                                    <h3 className="text-xs font-semibold text-fg">
                                        {finding.title}
                                    </h3>
                                    <span className="shrink-0 font-mono text-xs text-mute">
                                        {finding.count}
                                        <span className={`ml-1 transition-transform inline-block ${active ? 'text-accent-text font-bold' : 'group-hover:translate-x-0.5'}`}>
                                            →
                                        </span>
                                    </span>
                                </div>

                                {active && (
                                    <p className="text-xs leading-relaxed text-mute">
                                        {finding.detail}
                                    </p>
                                )}
                            </button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
