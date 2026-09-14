import { useState } from 'react';
import type { Commit, Edits } from '../lib/github';

/**
 * Author identity rewrite (M5).
 *
 * The audit's highest-value finding is a commit authored under an email the account never
 * verified, which means it never counted as a contribution. The fix is to re-stamp the
 * author name and email, and it is almost always the same fix for the whole window: one
 * wrong identity, set once, applied to every commit that still carries it.
 *
 * The worker already reads authorName and authorEmail per commit (it sets GIT_AUTHOR_NAME
 * and GIT_AUTHOR_EMAIL), so this panel only has to stage the edits. Applying to every
 * commit is safe: Workspace drops any field that already matches the original, so a commit
 * that is already on the target identity produces no edit and rewrites nothing.
 */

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

    if (!commits.length) return null;

    // The distinct identities in the window, most common first, so the wrong one is easy to
    // spot and clicking it fills the fields to correct from.
    const counts = new Map<string, number>();
    for (const commit of commits) {
        const key = identity(commit);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const identities = [...counts.entries()].sort((a, b) => b[1] - a[1]);

    const emailValid = EMAIL.test(email.trim());
    const ready = name.trim() !== '' && emailValid;

    // How many commits would actually move to the target, so the button states its blast
    // radius rather than implying it touches all of them.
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
    }

    return (
        <div className={`flex flex-col gap-3 ${disabled ? 'opacity-50' : ''}`}>
            <div className="flex items-baseline justify-between">
                <h2 className="font-medium text-gray-900">Author</h2>
                <span className="text-sm text-gray-400">
                    {editedCount > 0
                        ? `${editedCount} commit${editedCount === 1 ? '' : 's'} re-stamped`
                        : 'Fix the name and email a commit is authored under'}
                </span>
            </div>

            {identities.length > 0 && (
                <div className="flex flex-wrap gap-2 text-sm">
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
                            className="rounded border border-gray-200 px-2 py-1 font-mono text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                            title="Fill the fields from this identity"
                        >
                            {id} · {count}
                        </button>
                    ))}
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
                <input
                    type="text"
                    value={name}
                    disabled={disabled}
                    placeholder="Name"
                    onChange={(e) => setName(e.target.value)}
                    className="w-48 rounded border border-gray-200 px-2 py-1 text-sm disabled:bg-gray-50"
                />
                <input
                    type="text"
                    value={email}
                    disabled={disabled}
                    placeholder="you@example.com"
                    onChange={(e) => setEmail(e.target.value)}
                    className={`w-64 rounded border px-2 py-1 font-mono text-sm disabled:bg-gray-50 ${
                        email.trim() && !emailValid ? 'border-red-400' : 'border-gray-200'
                    }`}
                />
                <button
                    type="button"
                    onClick={applyToAll}
                    disabled={disabled || !ready || willChange === 0}
                    className="rounded border border-gray-300 px-3 py-1 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                    Apply to all commits
                </button>
                <span className="text-sm text-gray-400">
                    {ready
                        ? willChange === 0
                            ? 'Every commit already uses this identity.'
                            : `Re-stamps ${willChange} commit${willChange === 1 ? '' : 's'}. Use a verified email or it still will not count.`
                        : 'Use a verified email or the commit still will not count as a contribution.'}
                </span>
            </div>
        </div>
    );
}
