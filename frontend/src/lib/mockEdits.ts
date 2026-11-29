import type { Audit, Commit, Edits } from './github';

// Applies a push's edits to the demo history, the way the worker would, so the
// reloaded commit list shows the rewrite. Shas stay as they were.

const FIELDS: Record<string, 'message' | 'author'> = {
    'vague-message': 'message',
    'unlinked-email': 'author',
    'inconsistent-name': 'author',
};

function retitle(title: string, count: number): string {
    return title.replace(/^\d+ commits?/, `${count} ${count === 1 ? 'commit' : 'commits'}`);
}

export function applyEdits(audit: Audit, edits: Edits): Audit {
    const messageFixed = new Set<string>();
    const authorFixed = new Set<string>();

    // Newest first. A squashed commit folds into the next newer one, so it simply drops out.
    const kept: Commit[] = [];
    for (const commit of audit.commits) {
        const edit = edits[commit.sha];
        if (edit?.squash) continue;
        if (!edit) {
            kept.push(commit);
            continue;
        }

        const { author, committer } = commit.commit;
        const sameIdentity = author.name === committer.name && author.email === committer.email;
        const nextAuthor = {
            name: edit.authorName ?? author.name,
            email: edit.authorEmail ?? author.email,
            date: edit.authorDate ?? author.date,
        };

        if (edit.message !== undefined) messageFixed.add(commit.sha);
        if (edit.authorName !== undefined || edit.authorEmail !== undefined) authorFixed.add(commit.sha);

        kept.push({
            ...commit,
            commit: {
                ...commit.commit,
                message: edit.message ?? commit.commit.message,
                author: nextAuthor,
                committer: {
                    name: sameIdentity ? nextAuthor.name : committer.name,
                    email: sameIdentity ? nextAuthor.email : committer.email,
                    date: edit.authorDate ?? committer.date,
                },
            },
        });
    }

    const commits = kept.map((commit, i) => ({
        ...commit,
        parents: commit.parents.length === 1 && kept[i + 1] ? [{ sha: kept[i + 1].sha }] : commit.parents,
    }));

    const findings = audit.findings
        .map((finding) => {
            const fixed = FIELDS[finding.id] === 'message' ? messageFixed : authorFixed;
            const live = new Set(commits.map((c) => c.sha));
            const shas = finding.shas.filter((sha) => live.has(sha) && !fixed.has(sha));
            return { ...finding, shas, count: shas.length, title: retitle(finding.title, shas.length) };
        })
        .filter((finding) => finding.count > 0);

    return { ...audit, commits, findings };
}
