import type { Commit, Edits } from './github';
import type { Problem } from './queue';

export type RowState = 'fix' | 'done' | 'clean';
export interface RowTag {
    tone: 'bad' | 'warn' | 'ai' | 'acc';
    label: string;
}

const VAGUE = new Set(['vague-message', 'web-editor-default']);

function tagFor(problem: Problem, commit: Commit): RowTag {
    if (VAGUE.has(problem.id)) return { tone: 'bad', label: 'vague' };
    if (problem.id === 'unlinked-email') return { tone: 'warn', label: commit.commit.author.email };
    if (problem.tone === 'ai') return { tone: 'ai', label: 'AI co-author' };
    return { tone: 'warn', label: problem.title };
}

export function rowOf(
    commit: Commit,
    problems: Problem[],
    edits: Edits,
): { state: RowState; tags: RowTag[]; vague: boolean } {
    const mine = problems.filter((p) => p.shas.includes(commit.sha));
    const open = mine.filter((p) => p.open.includes(commit.sha));
    const vague = open.some((p) => VAGUE.has(p.id));

    if (open.length > 0) return { state: 'fix', tags: open.map((p) => tagFor(p, commit)), vague };
    if (mine.length > 0 || commit.sha in edits) {
        return { state: 'done', tags: [{ tone: 'acc', label: mine.length > 0 ? 'fixed' : 'edited' }], vague };
    }
    return { state: 'clean', tags: [], vague };
}
