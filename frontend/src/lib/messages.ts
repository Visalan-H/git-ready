import type { Commit, Edits } from './github';

/** Body lines a message can have before its row folds the body away. */
export const LONG_BODY = 3;

export function subject(message: string): string {
    return message.split('\n')[0];
}

/** False when the first line is empty: git would show the body's first line as the subject. */
export function hasSubject(message: string): boolean {
    return subject(message).trim() !== '';
}

/** Everything after the subject line, without the blank separator or trailing space. */
export function body(message: string): string {
    const newline = message.indexOf('\n');
    return newline === -1 ? '' : message.slice(newline + 1).replace(/^\n+/, '').trimEnd();
}

/** The message with its subject swapped out and the body kept byte for byte. */
export function withSubject(message: string, next: string): string {
    const newline = message.indexOf('\n');
    return newline === -1 ? next : next + message.slice(newline);
}

/** Each commit's children among `commits`, read from the parent links. */
export function childrenOf(commits: Commit[]): Map<string, string[]> {
    const children = new Map<string, string[]>();

    for (const commit of commits) {
        for (const parent of commit.parents) {
            children.set(parent.sha, [...(children.get(parent.sha) ?? []), commit.sha]);
        }
    }

    return children;
}

export type SquashBlock = 'tip' | 'merge' | 'fork';

/**
 * Why a commit can't be squashed, or null when it can. The branch tip has no child to
 * fold into. A merge would lose one of its parent lines. A fork point has a child on
 * each branch that grew from it, so there is no single commit to carry its note.
 */
export function squashBlock(commit: Commit, children: Map<string, string[]>): SquashBlock | null {
    const count = children.get(commit.sha)?.length ?? 0;

    if (count === 0) return 'tip';
    if (commit.parents.length > 1) return 'merge';
    if (count > 1) return 'fork';
    return null;
}

/**
 * Which commit each commit lands in once squashes apply: itself, or the child it
 * folds into, following a run of squashed commits up to the first one that isn't. A
 * squashed commit with no child to fold into maps to nothing.
 *
 * This follows parent links, not list order, because that is what the worker does.
 * On a branch with merges the next commit in the list can sit on another branch, and
 * a label or a folded note pointing there would name the wrong commit.
 */
export function survivorMap(commits: Commit[], edits: Edits): Map<string, string> {
    const children = childrenOf(commits);
    const survivors = new Map<string, string>();

    const resolve = (sha: string): string | undefined => {
        if (!edits[sha]?.squash) return sha;

        const [child] = children.get(sha) ?? [];
        return child ? resolve(child) : undefined;
    };

    for (const commit of commits) {
        const survivor = resolve(commit.sha);
        if (survivor) survivors.set(commit.sha, survivor);
    }

    return survivors;
}

const TRAILER = /^[A-Za-z][A-Za-z0-9-]*: \S/;

/**
 * Split a message into its text and its closing block of trailers, such as
 * "Co-authored-by: ...". Git and GitHub only read trailers from the last paragraph,
 * so anything added to a message has to go above them.
 */
function splitTrailers(message: string): [string, string] {
    const text = message.trimEnd();
    const cut = text.lastIndexOf('\n\n');
    if (cut === -1) return [text, ''];

    const last = text.slice(cut + 2);
    if (!last.split('\n').every((line) => TRAILER.test(line))) return [text, ''];

    return [text.slice(0, cut).trimEnd(), last];
}

/**
 * A survivor's message with "- subject" notes for folded commits added and removed.
 * Notes go in their own paragraph, or straight under an existing list of them, and
 * always above the trailers. A note placed after them would make the trailers part
 * of the body, and a human co-author would silently lose their credit.
 */
export function foldNotes(message: string, add: string[], remove: string[]): string {
    const kept = message.split('\n').filter((line) => !remove.includes(line));
    const [text, trailers] = splitTrailers(kept.join('\n'));
    let next = text;

    const missing = add.filter((line) => !kept.includes(line));
    if (missing.length) {
        const last = next.split('\n').at(-1) ?? '';
        next += `${last.startsWith('- ') ? '\n' : '\n\n'}${missing.join('\n')}`;
    }

    return trailers ? `${next}\n\n${trailers}` : next;
}

/** The commits that fold into `survivorSha`, not counting the survivor itself. */
export function runMembers(commits: Commit[], survivors: Map<string, string>, survivorSha: string): Commit[] {
    return commits.filter((c) => c.sha !== survivorSha && survivors.get(c.sha) === survivorSha);
}

// Mirrors FILLER in backend/services/audit.js. A subject made only of these words is vague.
const FILLER = new Set(
    `wip fix fixes fixed fixing bugfix bugfixes bug bugs again more some small minor
    stuff things misc tweak tweaks tweaked update updates updated change changes changed
    typo typos oops temp tmp test tests asdf foo bar final finally done working works
    cleanup refactor it this`.split(/\s+/),
);

/** Whether a subject is nothing but filler words, the same rule the audit applies. */
export function isVague(text: string): boolean {
    return text
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
        .every((w) => FILLER.has(w));
}

// What GitHub's web editor writes when you edit a file in the browser.
const WEB_EDITOR = /^(Update|Create|Delete|Add|Rename) [^\s]+$/;

export function isWebEditorDefault(text: string): boolean {
    return WEB_EDITOR.test(text.trim());
}
