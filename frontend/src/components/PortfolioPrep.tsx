import { useState } from 'react';
import type { Audit, Edits } from '../lib/github';
import { suggestMessage } from '../lib/github';
import { Check } from 'lucide-react';
import { Button } from './ui/button';

const AI_NAMES = /\b(claude|copilot|github[\s\-.]copilot|chatgpt|gpt[-\s]?\d*|openai|gemini|bard|codeium|tabnine|cursor|devin|codex|anthropic)\b/i;

function hasAiTrailer(message: string): boolean {
    return message.split('\n').some((line) => {
        const t = line.trim();
        return /^co-authored-by:/i.test(t) && AI_NAMES.test(t);
    });
}

function stripAiTrailers(message: string): string {
    const lines = message.split('\n').filter((line) => {
        const t = line.trim();
        return !(/^co-authored-by:/i.test(t) && AI_NAMES.test(t));
    });
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    return lines.join('\n');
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

    const [stripDone, setStripDone] = useState(false);

    if (!audit.commits.length) return null;

    const messageShas = shasFor(audit, 'vague-message', 'web-editor-default');
    const messageTargets = audit.commits.filter(
        (commit) => messageShas.has(commit.sha) && edits[commit.sha]?.message === undefined,
    );

    const aiTargets = audit.commits.filter((commit) => {
        const message = edits[commit.sha]?.message ?? commit.commit.message;
        return hasAiTrailer(message);
    });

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

    function runStrip() {
        if (disabled || aiTargets.length === 0) return;

        for (const commit of aiTargets) {
            const message = edits[commit.sha]?.message ?? commit.commit.message;
            onEditMessage(commit.sha, stripAiTrailers(message));
        }
        setStripDone(true);
    }

    const neitherHasWork = messageTargets.length === 0 && aiTargets.length === 0;

    if (neitherHasWork) {
        return (
            <div className="p-3.5 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel flex items-center gap-2">
                <Check className="w-3.5 h-3.5 shrink-0 text-teal-mid dark:text-teal-bright" />
                <p className="text-xs text-ink-mute dark:text-on-dark-mute">Nothing to clean up here.</p>
            </div>
        );
    }

    return (
        <div className={`rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel divide-y divide-hairline dark:divide-hairline-dark overflow-hidden ${disabled && !rewriteRunning ? 'opacity-50' : ''}`}>
            {/* Action 1: rewrite vague messages */}
            {messageTargets.length > 0 && (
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
            )}

            {/* Action 2: strip AI co-author trailers */}
            {aiTargets.length > 0 && (
                <div className="p-3 flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-ink dark:text-on-primary">
                        Remove AI co-author trailers
                        {stripDone && <Check className="inline w-3 h-3 ml-1 text-teal-mid dark:text-teal-bright" />}
                    </p>
                    <Button
                        variant="default"
                        size="sm"
                        onClick={runStrip}
                        disabled={disabled || stripDone}
                        className="h-7 text-xs px-3 cursor-pointer shrink-0"
                    >
                        Strip {aiTargets.length}
                    </Button>
                </div>
            )}
        </div>
    );
}
