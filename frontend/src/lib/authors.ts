import type { Commit, Edits } from './github';
import { removesAiCoAuthors } from './trailers';

export interface Identity {
    name: string;
    email: string;
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The author a commit will have after its staged edit, if any. */
export function effectiveAuthor(commit: Commit, edits: Edits): Identity {
    const edit = edits[commit.sha];
    return {
        name: edit?.authorName ?? commit.commit.author.name,
        email: edit?.authorEmail ?? commit.commit.author.email,
    };
}

// Email addresses are case-insensitive, so two spellings of one address are one identity.
export function sameIdentity(a: Identity, b: Identity): boolean {
    return a.name === b.name && a.email.toLowerCase() === b.email.toLowerCase();
}

/**
 * Every identity the history uses, original or staged, most used first. A staged one
 * counts too, so someone typed in once can be picked again for the next commit.
 */
export function knownIdentities(commits: Commit[], edits: Edits): Array<Identity & { count: number }> {
    const found: Array<Identity & { count: number }> = [];
    const add = (who: Identity, weight: number) => {
        const hit = found.find((f) => sameIdentity(f, who));
        if (hit) hit.count += weight;
        else found.push({ name: who.name, email: who.email, count: weight });
    };

    for (const commit of commits) {
        add(effectiveAuthor(commit, edits), 1);
        // An original identity edited away on every commit stays pickable, so a
        // mistaken bulk edit is one click to undo.
        add(commit.commit.author, 0);
    }

    return found.sort((a, b) => b.count - a.count);
}

/**
 * Whether a push with these edits changes who GitHub credits on the repo. GitHub caches
 * the contributors list until the default branch is renamed, so such a push has to
 * rebuild it, whether an author moved, a squash dropped a commit, or an AI trailer went.
 */
export function changesContributors(commits: Commit[], edits: Edits): boolean {
    const movesAuthor = commits.some((commit) => {
        const edit = edits[commit.sha];
        if (!edit) return false;
        if (edit.squash) return true;
        return !sameIdentity(effectiveAuthor(commit, edits), commit.commit.author);
    });
    return movesAuthor || removesAiCoAuthors(commits, edits);
}
