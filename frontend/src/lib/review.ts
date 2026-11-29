import { dayKey } from './dates';
import type { Commit, Edits } from './github';

export type RowKind = 'changed' | 'same' | 'fold';

export interface ReviewRow {
    key: string;
    kind: RowKind;
    before: string;
    after: string;
}

const subject = (message: string) => message.split('\n')[0];

/**
 * The before-and-after table, newest first, from the tip down to the oldest edited
 * commit. Every commit past that point keeps its sha, so it stays out. A commit with
 * several changes gets one row for each.
 */
export function reviewRows(commits: Commit[], edits: Edits): ReviewRow[] {
    const oldest = commits.findLastIndex((commit) => commit.sha in edits);
    const rows: ReviewRow[] = [];

    for (const commit of commits.slice(0, oldest + 1)) {
        const edit = edits[commit.sha];
        const was = commit.commit.message;
        const before = subject(was);
        const start = rows.length;

        if (edit?.squash) {
            rows.push({ key: `${commit.sha}:fold`, kind: 'fold', before, after: 'squashed into the commit above' });
            continue;
        }

        if (edit?.message !== undefined && edit.message !== was) {
            rows.push({ key: `${commit.sha}:message`, kind: 'changed', before, after: subject(edit.message) });
        }

        const author = commit.commit.author;
        const nameChanged = edit?.authorName !== undefined && edit.authorName !== author.name;
        const emailChanged = edit?.authorEmail !== undefined && edit.authorEmail !== author.email;
        if (nameChanged || emailChanged) {
            rows.push({
                key: `${commit.sha}:author`,
                kind: 'changed',
                before: emailChanged ? author.email : author.name,
                after: emailChanged ? edit!.authorEmail! : edit!.authorName!,
            });
        }

        if (edit?.authorDate !== undefined && edit.authorDate !== author.date) {
            rows.push({
                key: `${commit.sha}:date`,
                kind: 'changed',
                before: dayKey(author.date),
                after: dayKey(edit.authorDate),
            });
        }

        if (rows.length === start) {
            rows.push({ key: `${commit.sha}:same`, kind: 'same', before, after: before });
        }
    }

    return rows;
}
