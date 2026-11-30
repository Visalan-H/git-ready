import { dayKey, formatOffset, offsetOf, toPickerValue } from './dates';
import type { Commit, Edits } from './github';
import type { Problem } from './queue';

export type RowKind = 'changed' | 'same' | 'fold';

export interface ReviewRow {
    key: string;
    kind: RowKind;
    before: string;
    after: string;
}

const subject = (message: string) => message.split('\n')[0];

const person = (name: string, email: string) => `${name} <${email}>`;

// A date that stays on its day needs the time, or a nudge or zone change reads as no change.
const stamp = (iso: string) => `${toPickerValue(iso).replace('T', ' ')}${formatOffset(offsetOf(iso))}`;

const bodyLines = (message: string) => new Set(message.split('\n').slice(1).map((line) => line.trim()).filter(Boolean));

// With the subject unchanged, the subject on both sides hides the change. A removed
// trailer is the common case, so each removed line gets its own row.
function messageRows(sha: string, was: string, now: string): ReviewRow[] {
    const before = subject(was);
    if (subject(now) !== before) return [{ key: `${sha}:message`, kind: 'changed', before, after: subject(now) }];

    const old = bodyLines(was);
    const kept = bodyLines(now);
    const removed = [...old].filter((line) => !kept.has(line));
    const added = [...kept].filter((line) => !old.has(line));
    if (removed.length > 0 && added.length === 0) {
        return removed.map((line, i) => ({ key: `${sha}:message:${i}`, kind: 'changed', before: line, after: 'removed' }));
    }
    return [{ key: `${sha}:message`, kind: 'changed', before, after: `${before}, body edited` }];
}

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
            rows.push(...messageRows(commit.sha, was, edit.message));
        }

        const author = commit.commit.author;
        const nameChanged = edit?.authorName !== undefined && edit.authorName !== author.name;
        const emailChanged = edit?.authorEmail !== undefined && edit.authorEmail !== author.email;
        if (nameChanged || emailChanged) {
            rows.push({
                key: `${commit.sha}:author`,
                kind: 'changed',
                before: nameChanged ? person(author.name, author.email) : author.email,
                after: nameChanged ? person(edit!.authorName!, edit!.authorEmail ?? author.email) : edit!.authorEmail!,
            });
        }

        if (edit?.authorDate !== undefined && edit.authorDate !== author.date) {
            const sameDay = dayKey(author.date) === dayKey(edit.authorDate);
            rows.push({
                key: `${commit.sha}:date`,
                kind: 'changed',
                before: sameDay ? stamp(author.date) : dayKey(author.date),
                after: sameDay ? stamp(edit.authorDate) : dayKey(edit.authorDate),
            });
        }

        if (rows.length === start) {
            rows.push({ key: `${commit.sha}:same`, kind: 'same', before, after: before });
        }
    }

    return rows;
}

/**
 * How many commits the edits fully fixed. A commit counts when it had a flagged
 * problem and none is left open on it, so a date-only edit on a vague commit
 * does not count.
 */
export function fixedCount(problems: Problem[]): number {
    const flagged = new Set(problems.flatMap((p) => p.shas));
    const open = new Set(problems.flatMap((p) => p.open));
    return [...flagged].filter((sha) => !open.has(sha)).length;
}
