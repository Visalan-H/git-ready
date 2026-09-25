import { useState } from 'react';
import type { Commit, Edits } from '../lib/github';
import { aiCoAuthors, hasAiTrailer, stripAiTrailers } from '../lib/trailers';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Check } from 'lucide-react';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function identity(commit: Commit): string {
    return `${commit.commit.author.name} <${commit.commit.author.email}>`;
}

function splitId(id: string): { name: string; email: string } {
    const at = id.lastIndexOf(' <');
    return { name: id.slice(0, at), email: id.slice(at + 2, -1) };
}

function effective(commit: Commit, edit: Edits[string]): { name: string; email: string } {
    return {
        name: edit?.authorName ?? commit.commit.author.name,
        email: edit?.authorEmail ?? commit.commit.author.email,
    };
}

export function AuthorPanel({
    commits,
    edits,
    onEditAuthor,
    onEditMessage,
    disabled,
}: {
    commits: Commit[];
    edits: Edits;
    onEditAuthor: (sha: string, name: string, email: string) => void;
    onEditMessage: (sha: string, message: string) => void;
    disabled: boolean;
}) {
    const counts = new Map<string, number>();
    for (const commit of commits) {
        const key = identity(commit);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const identities = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const dominant = identities[0]?.[0] ?? '';

    // Land on the most common identity so the common case is one click: the odd
    // commits out are already counted as "will change" against this default.
    const [name, setName] = useState(() => (dominant ? splitId(dominant).name : ''));
    const [email, setEmail] = useState(() => (dominant ? splitId(dominant).email : ''));
    const [applied, setApplied] = useState(false);

    if (!commits.length) return null;

    const aiTargets = commits.filter((commit) =>
        hasAiTrailer(edits[commit.sha]?.message ?? commit.commit.message),
    );

    // Commits per AI co-author, so the row names who it will remove.
    const aiCounts = new Map<string, number>();
    for (const commit of aiTargets) {
        const found = new Set(aiCoAuthors(edits[commit.sha]?.message ?? commit.commit.message));
        for (const id of found) aiCounts.set(id, (aiCounts.get(id) ?? 0) + 1);
    }
    const aiIdentities = [...aiCounts.entries()].sort((a, b) => b[1] - a[1]);

    function removeAiCoAuthors() {
        if (disabled || aiTargets.length === 0) return;
        for (const commit of aiTargets) {
            const message = edits[commit.sha]?.message ?? commit.commit.message;
            onEditMessage(commit.sha, stripAiTrailers(message));
        }
    }

    const emailValid = EMAIL.test(email.trim());
    const ready = name.trim() !== '' && emailValid;
    const target = { name: name.trim(), email: email.trim().toLowerCase() };

    // Email addresses are case-insensitive, so a commit whose email differs from the
    // target only in case already counts as this identity and needs no rewrite.
    const isTarget = (who: { name: string; email: string }) =>
        who.name === target.name && who.email.toLowerCase() === target.email;

    const willChange = ready
        ? commits.filter((commit) => !isTarget(effective(commit, edits[commit.sha]))).length
        : 0;

    function pickIdentity(id: string) {
        const parts = splitId(id);
        setName(parts.name);
        setEmail(parts.email);
        setApplied(false);
    }

    function applyToAll() {
        if (disabled || !ready || willChange === 0) return;
        for (const commit of commits) {
            // A commit already written as this identity goes back to its own spelling,
            // which also drops any author edit staged on it earlier.
            const original = commit.commit.author;
            if (isTarget(original)) onEditAuthor(commit.sha, original.name, original.email);
            else onEditAuthor(commit.sha, target.name, target.email);
        }
        setApplied(true);
        setTimeout(() => setApplied(false), 2000);
    }

    return (
        <div className={`p-4 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel flex flex-col gap-5 max-w-2xl ${disabled ? 'opacity-50' : ''}`}>
            <div className="flex flex-col gap-1">
                <h2 className="text-sm font-semibold text-ink dark:text-on-primary">Author identity</h2>
                <p className="text-xs text-ink-mute dark:text-on-dark-mute">
                    Unify the name &amp; email across every commit so they all count on your graph.
                </p>
            </div>

            {/* Pick from what's already in the history */}
            <div className="flex flex-wrap gap-2">
                {identities.map(([id, count]) => {
                    const isSelected = isTarget(splitId(id));
                    return (
                        <button
                            key={id}
                            type="button"
                            disabled={disabled}
                            onClick={() => pickIdentity(id)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                                isSelected
                                    ? 'border-teal-mid dark:border-teal-bright bg-teal-mid/10'
                                    : 'border-hairline dark:border-hairline-dark bg-canvas-soft dark:bg-primary-deep hover:border-hairline-strong dark:hover:border-on-dark-faint'
                            }`}
                        >
                            {isSelected && <Check className="w-3 h-3 text-teal-mid dark:text-teal-bright" />}
                            <span className="text-ink dark:text-on-primary">{id}</span>
                            <span className="text-[10px] text-ink-faint dark:text-on-dark-faint">{count}</span>
                        </button>
                    );
                })}
            </div>

            {/* Target identity + apply */}
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-hairline dark:border-hairline-dark/60">
                <Input
                    type="text"
                    value={name}
                    disabled={disabled}
                    placeholder="Name"
                    onChange={(e) => setName(e.target.value)}
                    className="h-8 w-40 text-xs font-medium"
                />
                <Input
                    type="text"
                    value={email}
                    disabled={disabled}
                    placeholder="email@github.com"
                    onChange={(e) => setEmail(e.target.value)}
                    className={`h-8 w-56 text-xs font-mono ${email.trim() && !emailValid ? 'border-rose-400' : ''}`}
                />
                <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={applyToAll}
                    disabled={disabled || !ready || willChange === 0}
                    className="h-8 text-xs font-medium cursor-pointer"
                >
                    {applied
                        ? '✓ Applied'
                        : willChange > 0
                          ? `Apply to ${willChange}`
                          : 'All match'}
                </Button>
            </div>

            {/* Remove AI co-authors — trailers are author data, so they live here too */}
            {aiTargets.length > 0 && (
                <div className="flex flex-col gap-3 pt-3 border-t border-hairline dark:border-hairline-dark/60">
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-col gap-1">
                            <p className="text-xs font-medium text-ink dark:text-on-primary">
                                AI co-authors
                            </p>
                            <p className="text-xs text-ink-mute dark:text-on-dark-mute">
                                Credited by a Co-authored-by line in the commit message, not as the author.
                            </p>
                        </div>
                        <Button
                            type="button"
                            variant="default"
                            size="sm"
                            onClick={removeAiCoAuthors}
                            disabled={disabled}
                            className="h-8 text-xs font-medium cursor-pointer shrink-0"
                        >
                            Remove from {aiTargets.length}
                        </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {aiIdentities.map(([id, count]) => (
                            <span
                                key={id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono border border-hairline dark:border-hairline-dark bg-canvas-soft dark:bg-primary-deep"
                            >
                                <span className="text-ink dark:text-on-primary">{id}</span>
                                <span className="text-[10px] text-ink-faint dark:text-on-dark-faint">{count}</span>
                            </span>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
