import type { Finding } from '../lib/github';

/**
 * What the audit found, worst first.
 *
 * Selecting a card filters the commit list below it to that finding's commits, which
 * is the whole point of ranking them: the user works one problem at a time instead of
 * scrolling 50 commits deciding what to care about.
 */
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
            <p className="text-gray-600">
                Nothing to fix in the last {window} commits. That log reads fine.
            </p>
        );
    }

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between">
                <h2 className="font-medium text-gray-900">
                    {findings.length === 1 ? '1 finding' : `${findings.length} findings`} in the
                    last {window} commits
                </h2>

                {selected && (
                    <button
                        type="button"
                        onClick={() => onSelect(null)}
                        className="text-sm text-gray-500 underline"
                    >
                        Show all commits
                    </button>
                )}
            </div>

            <ul className="flex flex-col gap-2">
                {findings.map((finding) => {
                    const active = selected === finding.id;

                    return (
                        <li key={finding.id}>
                            <button
                                type="button"
                                onClick={() => onSelect(active ? null : finding.id)}
                                aria-pressed={active}
                                className={`w-full text-left px-4 py-3 rounded border ${
                                    active
                                        ? 'border-gray-900 bg-gray-50'
                                        : 'border-gray-200 hover:bg-gray-50'
                                }`}
                            >
                                <p className="text-gray-900">{finding.title}</p>
                                <p className="text-sm text-gray-600 mt-1">{finding.detail}</p>
                                <p className="text-sm text-gray-400 mt-1">
                                    {active
                                        ? 'Showing these commits'
                                        : `Show the ${finding.count} affected`}
                                </p>
                            </button>
                        </li>
                    );
                })}
            </ul>

            <p className="text-sm text-gray-400">
                Off-hours and timezone checks need a clone, so they are not in this list yet.
            </p>
        </div>
    );
}
