import { useState } from 'react';
import type { Commit, Edits } from '../lib/github';
import { hasAiTrailer, stripAiTrailers } from '../lib/trailers';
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
    const [stripped, setStripped] = useState(false);

    if (!commits.length) return null;

    const aiTargets = commits.filter((commit) =>
        hasAiTrailer(edits[commit.sha]?.message ?? commit.commit.message),
    );

    function removeAiCoAuthors() {
        if (disabled || aiTargets.length === 0) return;
        for (const commit of aiTargets) {
            const message = edits[commit.sha]?.message ?? commit.commit.message;
            onEditMessage(commit.sha, stripAiTrailers(message));
        }
        setStripped(true);
    }

    const emailValid = EMAIL.test(email.trim());
    const ready = name.trim() !== '' && emailValid;
    const target = { name: name.trim(), email: email.trim().toLowerCase() };
    const selectedId = `${target.name} <${target.email}>`;

    const willChange = ready
        ? commits.filter((commit) => {
              const now = effective(commit, edits[commit.sha]);
              return now.name !== target.name || now.email !== target.email;
          }).length
        : 0;

    function useIdentity(id: string) {
        const parts = splitId(id);
        setName(parts.name);
        setEmail(parts.email);
        setApplied(false);
    }

    function applyToAll() {
        if (disabled || !ready || willChange === 0) return;
        for (const commit of commits) {
            onEditAuthor(commit.sha, target.name, target.email);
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
                    const isSelected = id === selectedId;
                    return (
                        <button
                            key={id}
                            type="button"
                            disabled={disabled}
                            onClick={() => useIdentity(id)}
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
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-hairline dark:border-hairline-dark/60">
                    <p className="text-xs text-ink dark:text-on-primary">
                        Remove AI co-authors
                        <span className="text-ink-faint dark:text-on-dark-faint"> · Claude, Copilot, and others</span>
                        {stripped && <Check className="inline w-3 h-3 ml-1 text-teal-mid dark:text-teal-bright" />}
                    </p>
                    <Button
                        type="button"
                        variant="default"
                        size="sm"
                        onClick={removeAiCoAuthors}
                        disabled={disabled || stripped}
                        className="h-8 text-xs font-medium cursor-pointer shrink-0"
                    >
                        Remove {aiTargets.length}
                    </Button>
                </div>
            )}
        </div>
    );
}
