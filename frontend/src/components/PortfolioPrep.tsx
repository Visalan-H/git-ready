import { useState } from 'react';
import type { Audit, Edits } from '../lib/github';
import { apiError, suggestMessage } from '../lib/github';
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
    disabled,
}: {
    audit: Audit;
    edits: Edits;
    fullName: string;
    onEditMessage: (sha: string, message: string) => void;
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

    async function runRewrite() {
        if (disabled || rewriteRunning || messageTargets.length === 0) return;

        setRewriteRunning(true);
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
                    failed += 1;
                    reason = apiError(err);
                }
                setRewriteProgress((n) => n + 1);
            }
        } finally {
            setFailure(failed ? { count: failed, reason } : null);
            setRewriteRunning(false);
        }
    }

    if (messageTargets.length === 0 && !rewriteRunning) {
        return (
            <div className="p-3.5 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel flex items-center gap-2">
                <Check className="w-3.5 h-3.5 shrink-0 text-teal-mid dark:text-teal-bright" />
                <p className="text-xs text-ink-mute dark:text-on-dark-mute">Nothing to clean up here.</p>
            </div>
        );
    }

    return (
        <div className={`rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel overflow-hidden ${disabled && !rewriteRunning ? 'opacity-50' : ''}`}>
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
        </div>
    );
}
