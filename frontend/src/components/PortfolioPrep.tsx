import { useState } from 'react';
import type { Audit, Edits } from '../lib/github';
import { suggestMessage } from '../lib/github';
import { Check } from 'lucide-react';
import { Button } from './ui/button';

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
    const [rewriteDone, setRewriteDone] = useState(false);

    if (!audit.commits.length) return null;

    const messageShas = shasFor(audit, 'vague-message', 'web-editor-default');
    const messageTargets = audit.commits.filter(
        (commit) => messageShas.has(commit.sha) && edits[commit.sha]?.message === undefined,
    );

    async function runRewrite() {
        if (disabled || rewriteRunning || messageTargets.length === 0) return;

        setRewriteRunning(true);
        setRewriteProgress(0);
        setRewriteDone(false);

        try {
            for (const commit of messageTargets) {
                try {
                    const suggestion = await suggestMessage(fullName, commit.sha);
                    onEditMessage(commit.sha, suggestion.message);
                } catch {
                    // skip failed commits
                }
                setRewriteProgress((n) => n + 1);
            }
            setRewriteDone(true);
        } finally {
            setRewriteRunning(false);
        }
    }

    if (messageTargets.length === 0) {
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
                        {rewriteDone && <Check className="inline w-3 h-3 ml-1 text-teal-mid dark:text-teal-bright" />}
                    </p>
                    <Button
                        variant="default"
                        size="sm"
                        onClick={runRewrite}
                        disabled={disabled || rewriteRunning || rewriteDone}
                        className="h-7 text-xs px-3 cursor-pointer shrink-0"
                    >
                        {rewriteRunning ? `${rewriteProgress}/${messageTargets.length}` : `Rewrite ${messageTargets.length}`}
                    </Button>
                </div>

                {rewriteRunning && (
                    <div className="h-1 w-full bg-hairline dark:bg-hairline-dark rounded-full overflow-hidden">
                        <div
                            className="h-full bg-primary dark:bg-on-primary transition-all duration-300"
                            style={{ width: `${(rewriteProgress / messageTargets.length) * 100}%` }}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
