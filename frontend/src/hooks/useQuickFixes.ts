import { useState } from 'react';
import { apiError, suggestMessage, type Audit, type Edits } from '../lib/github';
import { hasAiTrailer, stripAiTrailers } from '../lib/trailers';
import { useLatest } from './useLatest';

export interface MessagePatch {
    sha: string;
    message: string;
}

export const SUGGESTIONS_OFF = 'Suggestions are turned off on this server.';

const MESSAGE_FINDINGS = ['vague-message', 'web-editor-default'];

/**
 * The one-click fixes: strip AI co-author trailers, and ask for a new message on every
 * vague commit. `onStage` receives each batch so the caller can group it into one undo step.
 */
export function useQuickFixes({
    audit,
    edits,
    fullName,
    disabled,
    onStage,
    onRunningChange,
}: {
    audit: Audit | null;
    edits: Edits;
    fullName: string;
    disabled: boolean;
    onStage: (patches: MessagePatch[], label: string, group: string) => void;
    onRunningChange: (running: boolean) => void;
}) {
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    // The target list shrinks as suggestions land, so the run keeps its starting size.
    const [total, setTotal] = useState(0);
    // A failed commit keeps its old message and stays a target, so the button offers a retry.
    const [failure, setFailure] = useState<{ count: number; reason: string } | null>(null);
    const latestEdits = useLatest(edits);

    const messageShas = new Set(
        (audit?.findings ?? []).filter((f) => MESSAGE_FINDINGS.includes(f.id)).flatMap((f) => f.shas),
    );
    const commits = audit?.commits ?? [];
    const messageTargets = commits.filter(
        (commit) => messageShas.has(commit.sha) && edits[commit.sha]?.message === undefined,
    );
    const rewriting = new Set(messageTargets.map((c) => c.sha));
    const messageOf = (sha: string, original: string) => edits[sha]?.message ?? original;
    // A vague commit that also carries a trailer gets a whole new message anyway.
    const aiTargets = commits.filter(
        (commit) => !rewriting.has(commit.sha) && hasAiTrailer(messageOf(commit.sha, commit.commit.message)),
    );

    const count = messageTargets.length + aiTargets.length;

    async function run() {
        const runId = Date.now();
        if (disabled || running || count === 0) return;

        if (aiTargets.length) {
            onStage(
                aiTargets.map((c) => ({
                    sha: c.sha,
                    message: stripAiTrailers(messageOf(c.sha, c.commit.message)),
                })),
                `Removed AI co-authors from ${aiTargets.length} ${aiTargets.length === 1 ? 'commit' : 'commits'}`,
                `quickfix-ai:${runId}`,
            );
        }
        if (messageTargets.length === 0) return;

        setRunning(true);
        // Called directly rather than from an effect, so the finally below still
        // reports the end when this component unmounted mid-run.
        onRunningChange(true);
        setTotal(messageTargets.length);
        setProgress(0);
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
                        onStage([{ sha: commit.sha, message: suggestion.message }], 'Rewrote messages', `quickfix-rewrite:${runId}`);
                    }
                } catch (err) {
                    reason = apiError(err);
                    // Over the rate limit, or with suggestions turned off, every remaining
                    // request would be refused too, so stop here and count the rest as not rewritten.
                    const response = (err as { response?: { status?: number; data?: { code?: string } } }).response;
                    const status = response?.status;
                    // A coded 503 is about the user's key, and its own text says what to do.
                    if (status === 503 && !response?.data?.code) reason = SUGGESTIONS_OFF;
                    if (status === 429 || status === 503) {
                        failed += messageTargets.length - messageTargets.indexOf(commit);
                        break;
                    }
                    failed += 1;
                }
                setProgress((n) => n + 1);
            }
        } finally {
            setFailure(failed ? { count: failed, reason } : null);
            setRunning(false);
            onRunningChange(false);
        }
    }

    return { count, running, progress, total, failure, run, retrying: failure !== null };
}
