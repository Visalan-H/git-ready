import { useState } from 'react';
import type { Audit, Edits } from '../lib/github';
import { suggestMessage } from '../lib/github';

/**
 * Portfolio Prep (M5).
 *
 * One button that stages the safe, recommended fixes for the window in a single move: the
 * dominant author identity applied to every commit that drifts from it, and a rewritten
 * message for every commit the audit flagged as vague or as a GitHub web-editor default.
 * Everything lands in the pending-edit set. It never applies or force-pushes; the user still
 * reviews and pushes through the existing Apply button.
 *
 * Consolidating the author identity is a real fix for the inconsistent-name finding but not
 * for unlinked-email: that one needs the account's verified address, which the audit does not
 * carry, so we leave it to the author panel rather than guess.
 */

function identityKey(name: string, email: string): string {
    return `${name} <${email}>`;
}

/** The most common author name+email across the commits, ties broken by first appearance. */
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

    if (!audit.commits.length) return null;

    const identity = dominantIdentity(audit.commits);
    const authorTargets = audit.commits.filter((commit) => {
        const edit = edits[commit.sha];
        const name = edit?.authorName ?? commit.commit.author.name;
        const email = edit?.authorEmail ?? commit.commit.author.email;
        return name !== identity.name || email !== identity.email;
    });

    const messageShas = shasFor(audit, 'vague-message', 'web-editor-default');
    // Skip a commit that already has a staged message: a rerun should not overwrite an
    // edit the user made by hand, or spend a suggestion call redoing its own work.
    const messageTargets = audit.commits.filter(
        (commit) => messageShas.has(commit.sha) && edits[commit.sha]?.message === undefined,
    );

    const authorCount = authorTargets.length;
    const messageCount = messageTargets.length;
    const nothingToDo = authorCount === 0 && messageCount === 0;

    async function run() {
        if (disabled || running || nothingToDo) return;

        setRunning(true);
        setProgress(0);

        try {
            for (const commit of authorTargets) {
                onEditAuthor(commit.sha, identity.name, identity.email);
            }

            for (const commit of messageTargets) {
                try {
                    const suggestion = await suggestMessage(fullName, commit.sha);
                    onEditMessage(commit.sha, suggestion.message);
                } catch {
                    // One suggestion failing skips that commit, same as the review pane.
                }
                setProgress((n) => n + 1);
            }
        } finally {
            setRunning(false);
        }
    }

    const parts: string[] = [];
    if (authorCount > 0) parts.push(`consolidate ${authorCount} author${authorCount === 1 ? '' : 's'}`);
    if (messageCount > 0) parts.push(`rewrite ${messageCount} vague message${messageCount === 1 ? '' : 's'}`);
    const summary = parts.length ? parts.join(', ') : 'Nothing to prep in this window.';

    const busy = disabled || running;

    return (
        <div className={`flex flex-col gap-2 ${disabled && !running ? 'opacity-50' : ''}`}>
            <div className="flex items-baseline justify-between">
                <h2 className="font-medium text-gray-900">Portfolio prep</h2>
                <span className="text-sm text-gray-400">
                    {running ? `Suggesting ${progress}/${messageCount}` : summary}
                </span>
            </div>

            <div className="flex items-center gap-3">
                <button
                    type="button"
                    onClick={run}
                    disabled={busy || nothingToDo}
                    className="rounded border border-gray-300 px-3 py-1 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                    {running ? 'Staging…' : 'Stage the recommended fixes'}
                </button>
                <span className="text-sm text-gray-400">
                    Stages into the pending edits below; nothing is pushed until you apply.
                </span>
            </div>

            <p className="text-sm text-gray-400">
                An unverified author email needs the account's verified address, which the audit
                does not carry, so this consolidates to the dominant identity in the window and
                leaves the verified-email fix to the author panel above.
            </p>
        </div>
    );
}
