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
                    <h2 className="section-eyebrow text-ink-mute dark:text-on-dark-mute">What we found</h2>
                </div>

                <div className="p-3.5 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel">
                    <p className="text-xs font-medium text-ink dark:text-on-primary">Clean history</p>
                    <p className="mt-1 text-xs text-ink-mute dark:text-zinc-300 leading-relaxed">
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
                    <h2 className="section-eyebrow text-ink-mute dark:text-on-dark-mute">What we found</h2>
                    <span className="text-xs text-ink-faint dark:text-on-dark-faint">
                        {total} {total === 1 ? 'issue' : 'issues'}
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

            <ul className="overflow-hidden rounded-lg border border-hairline dark:border-hairline-dark divide-y divide-hairline dark:divide-hairline-dark">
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
                                        ? 'bg-canvas-soft/80 dark:bg-primary-raised'
                                        : 'bg-canvas hover:bg-canvas-soft/50 dark:bg-primary-panel dark:hover:bg-primary-raised/40'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-3 w-full">
                                    <h3 className="text-xs font-semibold text-ink dark:text-on-primary">
                                        {finding.title}
                                    </h3>
                                    <span className="shrink-0 font-mono text-xs text-ink-mute dark:text-on-dark-mute">
                                        {finding.count}
                                        <span className={`ml-1 transition-transform inline-block ${active ? 'text-teal-600 dark:text-teal-400 font-bold' : 'group-hover:translate-x-0.5'}`}>
                                            →
                                        </span>
                                    </span>
                                </div>

                                {active && (
                                    <p className="text-xs leading-relaxed text-ink-mute dark:text-zinc-300">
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
