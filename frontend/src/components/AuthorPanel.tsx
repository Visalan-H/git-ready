import { useState } from 'react';
import type { Commit, Edits } from '../lib/github';
import { Button } from './ui/button';
import { Input } from './ui/input';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function identity(commit: Commit): string {
    return `${commit.commit.author.name} <${commit.commit.author.email}>`;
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
    disabled,
}: {
    commits: Commit[];
    edits: Edits;
    onEditAuthor: (sha: string, name: string, email: string) => void;
    disabled: boolean;
}) {
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [applied, setApplied] = useState(false);

    if (!commits.length) return null;

    const counts = new Map<string, number>();
    for (const commit of commits) {
        const key = identity(commit);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const identities = [...counts.entries()].sort((a, b) => b[1] - a[1]);

    const emailValid = EMAIL.test(email.trim());
    const ready = name.trim() !== '' && emailValid;

    const target = { name: name.trim(), email: email.trim().toLowerCase() };
    const willChange = ready
        ? commits.filter((commit) => {
              const now = effective(commit, edits[commit.sha]);
              return now.name !== target.name || now.email !== target.email;
          }).length
        : 0;

    const editedCount = commits.filter(
        (commit) => edits[commit.sha]?.authorName !== undefined || edits[commit.sha]?.authorEmail !== undefined,
    ).length;

    function applyToAll() {
        if (disabled || !ready) return;
        for (const commit of commits) {
            onEditAuthor(commit.sha, target.name, target.email);
        }
        setApplied(true);
        setTimeout(() => setApplied(false), 2000);
    }

    return (
        <div className={`p-4 rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel flex flex-col gap-4 ${disabled ? 'opacity-50' : ''}`}>
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <h2 className="section-eyebrow text-ink-mute dark:text-on-dark-mute">
                        Author signature
                    </h2>
                </div>
                {editedCount > 0 ? (
                    <span className="text-xs font-mono font-medium text-amber-600 dark:text-amber-400">
                        {editedCount} commit{editedCount === 1 ? '' : 's'} re-stamped
                    </span>
                ) : (
                    <span className="text-xs text-ink-faint dark:text-on-dark-faint">Make every commit link to your GitHub profile</span>
                )}
            </div>

            {/* Detected identities in repository */}
            {identities.length > 0 && (
                <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-ink-mute dark:text-on-dark-mute">Signatures found in this history — click to load into fields:</span>
                    <div className="flex flex-wrap gap-2">
                        {identities.map(([id, count]) => (
                            <button
                                key={id}
                                type="button"
                                disabled={disabled}
                                onClick={() => {
                                    const at = id.lastIndexOf(' <');
                                    setName(id.slice(0, at));
                                    setEmail(id.slice(at + 2, -1));
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono bg-canvas-soft dark:bg-primary-deep hover:bg-hairline/40 dark:hover:bg-primary border border-hairline dark:border-hairline-dark text-ink dark:text-on-dark-mute transition-colors cursor-pointer"
                                title="Use this author identity"
                            >
                                <span className="font-medium text-ink dark:text-on-primary">{id}</span>
                                <span className="text-[10px] text-ink-faint dark:text-on-dark-faint font-normal">({count})</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Target inputs & Apply */}
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-hairline dark:border-hairline-dark/60">
                <div className="w-48">
                    <Input
                        type="text"
                        value={name}
                        disabled={disabled}
                        placeholder="Author Name"
                        onChange={(e) => setName(e.target.value)}
                        className="h-8 text-xs font-medium"
                    />
                </div>
                <div className="w-64">
                    <Input
                        type="text"
                        value={email}
                        disabled={disabled}
                        placeholder="verified@example.com"
                        onChange={(e) => setEmail(e.target.value)}
                        className={`h-8 text-xs font-mono ${
                            email.trim() && !emailValid ? 'border-rose-400' : ''
                        }`}
                    />
                </div>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={applyToAll}
                    disabled={disabled || !ready || willChange === 0}
                    className="h-8 text-xs font-medium cursor-pointer"
                >
                    {applied ? (
                        <span>✓ Applied</span>
                    ) : (
                        <span>Re-stamp {willChange ? `(${willChange} commits)` : 'All'}</span>
                    )}
                </Button>

                <div className="text-xs font-mono text-ink-faint dark:text-on-dark-faint ml-auto">
                    {ready && willChange > 0 && (
                        <span>Will update signature on {willChange} commits</span>
                    )}
                </div>
            </div>
        </div>
    );
}
