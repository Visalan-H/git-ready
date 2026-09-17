import { useState } from 'react';
import type { Audit, Edits } from '../lib/github';
import { suggestMessage } from '../lib/github';
import { Check } from 'lucide-react';
import { Button } from './ui/button';

function identityKey(name: string, email: string): string {
    return `${name} <${email}>`;
}

function dominantIdentity(commits: Audit['commits']): { name: string; email: string } {
    const counts = new Map<string, number>();
    for (const commit of commits) {
        const key = identityKey(commit.commit.author.name, commit.commit.author.email);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    let best = identityKey(commits[0].commit.author.name, commits[0].commit.author.email);
    let bestCount = 0;
    for (const [key, n] of counts) {
        if (n > bestCount) {
            best = key;
            bestCount = n;
        }
    }

    const at = best.lastIndexOf(' <');
    return { name: best.slice(0, at), email: best.slice(at + 2, -1) };
}

function shasFor(audit: Audit, ...ids: string[]): Set<string> {
    const shas = new Set<string>();
    for (const finding of audit.findings) {
        if (ids.includes(finding.id)) {
            for (const sha of finding.shas) shas.add(sha);
        }
    }
    return shas;
}

export function PortfolioPrep({
    audit,
    edits,
    fullName,
    onEditAuthor,
    onEditMessage,
    disabled,
}: {
    audit: Audit;
    edits: Edits;
    fullName: string;
    onEditAuthor: (sha: string, name: string, email: string) => void;
    onEditMessage: (sha: string, message: string) => void;
    disabled: boolean;
}) {
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    const [completed, setCompleted] = useState(false);

    if (!audit.commits.length) return null;

    const identity = dominantIdentity(audit.commits);
    const authorTargets = audit.commits.filter((commit) => {
        const edit = edits[commit.sha];
        const name = edit?.authorName ?? commit.commit.author.name;
        const email = edit?.authorEmail ?? commit.commit.author.email;
        return name !== identity.name || email !== identity.email;
    });

    const messageShas = shasFor(audit, 'vague-message', 'web-editor-default');
    const messageTargets = audit.commits.filter(
        (commit) => messageShas.has(commit.sha) && edits[commit.sha]?.message === undefined,
    );

    const authorCount = authorTargets.length;
    const messageCount = messageTargets.length;
    const totalToFix = authorCount + messageCount;
    const nothingToDo = totalToFix === 0;
    const hasOtherFindings = audit.findings.length > 0;

    async function run() {
        if (disabled || running || nothingToDo) return;

        setRunning(true);
        setProgress(0);
        setCompleted(false);

        try {
            for (const commit of authorTargets) {
                onEditAuthor(commit.sha, identity.name, identity.email);
            }

            for (const commit of messageTargets) {
                try {
                    const suggestion = await suggestMessage(fullName, commit.sha);
                    onEditMessage(commit.sha, suggestion.message);
                } catch {
                    // Skip failed commit
                }
                setProgress((n) => n + 1);
            }
            setCompleted(true);
        } finally {
            setRunning(false);
        }
    }

    const busy = disabled || running;

    return (
        <div className={`p-4 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${disabled && !running ? 'opacity-50' : ''}`}>
            <div className="flex items-start gap-3 min-w-0">
                <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-ink dark:text-on-primary">
                            Quick fixes
                        </h3>
                        {nothingToDo ? (
                            hasOtherFindings ? (
                                <span className="rounded-full bg-canvas-soft px-2 py-0.5 text-[10px] font-medium text-ink-mute dark:bg-primary-raised dark:text-on-dark-mute">
                                    nothing to auto-fix
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-teal-mid dark:text-teal-bright">
                                    <Check className="h-3 w-3" /> clean
                                </span>
                            )
                        ) : (
                            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                                {totalToFix} recommended
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-ink-mute dark:text-on-dark-mute">
                        {nothingToDo
                            ? hasOtherFindings
                                ? 'No blank authors or obviously vague messages here. The findings below need a look.'
                                : 'Every author and message in this window already reads clean.'
                            : `Set your standard author and generate clear messages for ${totalToFix} commit${totalToFix === 1 ? '' : 's'}, in one click.`}
                    </p>
                    {running && messageCount > 0 && (
                        <div className="w-full max-w-xs mt-1">
                            <div className="h-1 w-full bg-hairline dark:bg-hairline-dark rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-primary dark:bg-on-primary transition-all duration-300"
                                    style={{ width: `${(progress / messageCount) * 100}%` }}
                                />
                            </div>
                        </div>
                    )}
                </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                {completed && (
                    <span className="flex items-center gap-1 text-xs font-medium text-teal-mid dark:text-teal-bright">
                        <Check className="w-3.5 h-3.5" />
                        Staged
                    </span>
                )}
                <Button
                    variant="default"
                    size="sm"
                    onClick={run}
                    disabled={busy || nothingToDo}
                    isLoading={running}
                    className="cursor-pointer"
                >
                    <span>{running ? `Staging (${progress}/${messageCount})` : 'Apply Fixes'}</span>
                </Button>
            </div>
        </div>
    );
}
