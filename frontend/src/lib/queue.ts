import type { Audit, Commit, Edits } from './github';
import { isVague, isWebEditorDefault, subject } from './messages';
import { aiCoAuthors, hasAiTrailer } from './trailers';

export const AI_PROBLEM = 'ai-coauthors';

export type Tone = 'bad' | 'warn' | 'ai';

export interface Problem {
    id: string;
    title: string;
    detail: string;
    tone: Tone;
    shas: string[];
    /** The shas still carrying this problem. */
    open: string[];
    fixed: number;
}

export type Filter = 'to-fix' | 'fixed' | 'all' | { problem: string };

const MESSAGE_PROBLEMS = new Set(['vague-message', 'web-editor-default']);

const SHORT_TITLES: Record<string, string> = {
    'vague-message': 'Vague messages',
    'web-editor-default': 'Web editor messages',
    'unlinked-email': 'Wrong email',
    'inconsistent-name': 'Name mismatch',
};

function isFixed(id: string, commit: Commit | undefined, edits: Edits): boolean {
    const edit = commit ? edits[commit.sha] : undefined;
    if (!edit) return false;
    if (id === AI_PROBLEM) return edit.message !== undefined && !hasAiTrailer(edit.message);
    if (MESSAGE_PROBLEMS.has(id)) {
        if (edit.message === undefined) return false;
        const line = subject(edit.message).trim();
        return !isVague(line) && !(id === 'web-editor-default' && isWebEditorDefault(line));
    }
    if (id === 'unlinked-email') return edit.authorEmail !== undefined;
    return edit.authorName !== undefined || edit.authorEmail !== undefined;
}

export function problemsOf(audit: Pick<Audit, 'commits' | 'findings'>, edits: Edits): Problem[] {
    const bySha = new Map(audit.commits.map((c) => [c.sha, c]));
    const ordered = [...audit.findings].sort((a, b) => a.severity - b.severity || b.count - a.count);

    const base = ordered.map((f) => ({
        id: f.id,
        title: SHORT_TITLES[f.id] ?? f.title,
        detail: f.detail,
        tone: (MESSAGE_PROBLEMS.has(f.id) ? 'bad' : 'warn') as Tone,
        shas: f.shas,
    }));

    const ai = audit.commits.filter((c) => hasAiTrailer(c.commit.message)).map((c) => c.sha);
    if (ai.length) {
        const tools = new Map<string, number>();
        for (const c of audit.commits) {
            for (const tool of new Set(aiCoAuthors(c.commit.message).map((id) => id.replace(/\s*<.*$/, '')))) tools.set(tool, (tools.get(tool) ?? 0) + 1);
        }
        const list = [...tools].map(([tool, n]) => `${tool} ${n}`).join(', ');
        base.push({
            id: AI_PROBLEM,
            title: 'AI co-authors',
            detail: `Commits credit an AI tool as co-author: ${list}.`,
            tone: 'ai',
            shas: ai,
        });
    }

    return base.map((p) => {
        const open = p.shas.filter((sha) => !isFixed(p.id, bySha.get(sha), edits));
        return { ...p, open, fixed: p.shas.length - open.length };
    });
}

export function progressOf(problems: Problem[]): { total: number; left: number } {
    return {
        total: new Set(problems.flatMap((p) => p.shas)).size,
        left: new Set(problems.flatMap((p) => p.open)).size,
    };
}

/**
 * The commits under Fixed: flagged ones with no problem left open, plus edited ones
 * that had nothing flagged, so a date-only edit still has a tab to be found in.
 */
export function doneShas(problems: Problem[], edits: Edits): Set<string> {
    const open = new Set(problems.flatMap((p) => p.open));
    const touched = [...problems.flatMap((p) => p.shas), ...Object.keys(edits)];
    return new Set(touched.filter((sha) => !open.has(sha)));
}

export function filterCommits(
    commits: Commit[],
    filter: Filter,
    problems: Problem[],
    edits: Edits,
): Commit[] {
    if (filter === 'all') return commits;
    if (filter === 'fixed') {
        const done = doneShas(problems, edits);
        return commits.filter((c) => done.has(c.sha));
    }
    if (filter === 'to-fix') {
        // Fixed ones stay in the list: a row that vanishes on the first keystroke is hard to finish typing in.
        const left = new Set(problems.flatMap((p) => p.shas));
        return commits.filter((c) => left.has(c.sha));
    }
    const problem = problems.find((p) => p.id === filter.problem);
    return commits.filter((c) => problem?.shas.includes(c.sha));
}
