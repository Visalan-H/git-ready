import { useState } from 'react';
import type { Audit, Edits } from '../lib/github';
import { apiError, suggestMessage } from '../lib/github';
import { aiCoAuthors, hasAiTrailer, stripAiTrailers } from '../lib/trailers';
import { Check } from 'lucide-react';
import { Button } from './ui/button';
import { useLatest } from '../hooks/useLatest';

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
    onEditMessage,
    onRunningChange,
    disabled,
}: {
    audit: Audit;
    edits: Edits;
    fullName: string;
    onEditMessage: (sha: string, message: string) => void;
    onRunningChange: (running: boolean) => void;
    disabled: boolean;
}) {
    const [rewriteRunning, setRewriteRunning] = useState(false);
    const [rewriteProgress, setRewriteProgress] = useState(0);
    // The target list shrinks as suggestions land, so the run keeps its starting size.
    const [runTotal, setRunTotal] = useState(0);
    // How many suggestions failed in the last run, and why. A failed commit keeps its
    // old message and stays a target, so the button offers to retry it.
    const [failure, setFailure] = useState<{ count: number; reason: string } | null>(null);
    const latestEdits = useLatest(edits);

    if (!audit.commits.length) return null;

    const messageShas = shasFor(audit, 'vague-message', 'web-editor-default');
    const messageTargets = audit.commits.filter(
        (commit) => messageShas.has(commit.sha) && edits[commit.sha]?.message === undefined,
    );

    const message = (sha: string, original: string) => edits[sha]?.message ?? original;
    const aiTargets = audit.commits.filter((commit) => hasAiTrailer(message(commit.sha, commit.commit.message)));
    // Commits per AI tool credited, so the row says who it will remove and how often.
    const aiCounts = new Map<string, number>();
    for (const commit of aiTargets) {
        const names = new Set(
            aiCoAuthors(message(commit.sha, commit.commit.message)).map((id) => id.replace(/\s*<.*>$/, '')),
        );
        for (const name of names) aiCounts.set(name, (aiCounts.get(name) ?? 0) + 1);
    }
    const aiNames = [...aiCounts.entries()].sort((a, b) => b[1] - a[1]);

    function removeAiCoAuthors() {
        if (disabled) return;
        for (const commit of aiTargets) {
            onEditMessage(commit.sha, stripAiTrailers(message(commit.sha, commit.commit.message)));
        }
    }

    async function runRewrite() {
        if (disabled || rewriteRunning || messageTargets.length === 0) return;

        setRewriteRunning(true);
        // Called directly rather than from an effect, so the finally below still
        // reports the end when this panel unmounted mid-run.
        onRunningChange(true);
        setRunTotal(messageTargets.length);
        setRewriteProgress(0);
        setFailure(null);

        let failed = 0;
        let reason = '';

        try {
            for (const commit of messageTargets) {
                try {
                    const suggestion = await suggestMessage(fullName, commit.sha);
                    // Every target started with no message edit. If one has an edit now,
                    // the user wrote it during the run, so keep theirs.
                    if (latestEdits.current[commit.sha]?.message === undefined) {
                        onEditMessage(commit.sha, suggestion.message);
                    }
                } catch (err) {
                    reason = apiError(err);
                    // Over the rate limit, every remaining request would be refused
                    // too, so stop here and count the rest as not rewritten.
                    if ((err as { response?: { status?: number } }).response?.status === 429) {
                        failed += messageTargets.length - messageTargets.indexOf(commit);
                        break;
                    }
                    failed += 1;
                }
                setRewriteProgress((n) => n + 1);
            }
        } finally {
            setFailure(failed ? { count: failed, reason } : null);
            setRewriteRunning(false);
            onRunningChange(false);
        }
    }

    const showRewrite = messageTargets.length > 0 || rewriteRunning || failure !== null;

    if (!showRewrite && aiTargets.length === 0) {
        return (
            <div className="p-3.5 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel flex items-center gap-2">
                <Check className="w-3.5 h-3.5 shrink-0 text-teal-mid dark:text-teal-bright" />
                <p className="text-xs text-ink-mute dark:text-on-dark-mute">Nothing to clean up here.</p>
            </div>
        );
    }

    return (
        <div className={`rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel overflow-hidden divide-y divide-hairline dark:divide-hairline-dark ${disabled && !rewriteRunning ? 'opacity-50' : ''}`}>
            {showRewrite && (
                <div className="p-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-ink dark:text-on-primary">
                            Rewrite vague messages
                        </p>
                        <Button
                            variant="default"
                            size="sm"
                            onClick={runRewrite}
                            disabled={disabled || rewriteRunning}
                            className="h-7 text-xs px-3 cursor-pointer shrink-0"
                        >
                            {rewriteRunning
                                ? `${rewriteProgress}/${runTotal}`
                                : failure
                                  ? `Retry ${messageTargets.length}`
                                  : `Rewrite ${messageTargets.length}`}
                        </Button>
                    </div>
    
                    {rewriteRunning && (
                        <div className="h-1 w-full bg-hairline dark:bg-hairline-dark rounded-full overflow-hidden">
                            <div
                                className="h-full bg-primary dark:bg-on-primary transition-all duration-300"
                                style={{ width: `${(rewriteProgress / runTotal) * 100}%` }}
                            />
                        </div>
                    )}
    
                    {failure && !rewriteRunning && (
                        <p className="text-xs text-rose-500">
                            {failure.count} {failure.count === 1 ? 'commit' : 'commits'} could not be rewritten: {failure.reason}
                        </p>
                    )}
                </div>
            )}

            {aiTargets.length > 0 && (
                <div className="p-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-ink dark:text-on-primary">Remove AI co-authors</p>
                        <Button
                            variant="default"
                            size="sm"
                            onClick={removeAiCoAuthors}
                            disabled={disabled || rewriteRunning}
                            className="h-7 text-xs px-3 cursor-pointer shrink-0"
                        >
                            Remove {aiTargets.length}
                        </Button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {aiNames.map(([name, count]) => (
                            <span
                                key={name}
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] border border-hairline dark:border-hairline-dark bg-canvas-soft dark:bg-primary-deep"
                            >
                                <span className="text-ink dark:text-on-dark-mute">{name}</span>
                                <span className="tabular-nums text-ink-faint dark:text-on-dark-faint">{count}</span>
                            </span>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
