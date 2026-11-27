import type { Commit, Edits } from './github';

// Detection + removal of AI co-author trailers (Co-authored-by: <AI tool>) from
// commit messages. Scoped to trailer lines only, so body text that happens to
// mention a tool name is never touched. Human co-authors are preserved.
const AI_NAMES = /\b(claude|copilot|github[\s\-.]copilot|chatgpt|gpt[-\s]?\d*|openai|gemini|bard|codeium|tabnine|cursor|devin|codex|anthropic)\b/i;

// The identities named by AI co-author trailers, e.g. "Claude <noreply@anthropic.com>".
export function aiCoAuthors(message: string): string[] {
    return message
        .split('\n')
        .map((line) => line.trim())
        .filter((t) => /^co-authored-by:/i.test(t) && AI_NAMES.test(t))
        .map((t) => t.replace(/^co-authored-by:\s*/i, ''));
}

export function hasAiTrailer(message: string): boolean {
    return aiCoAuthors(message).length > 0;
}

export function stripAiTrailers(message: string): string {
    const lines = message.split('\n').filter((line) => {
        const t = line.trim();
        return !(/^co-authored-by:/i.test(t) && AI_NAMES.test(t));
    });
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    return lines.join('\n');
}

/**
 * Whether these edits take an AI co-author off any commit, however it happened: the
 * quick fix, a hand edit of the message, or a squash, since a folded commit's message
 * is dropped along with its trailers.
 *
 * GitHub's contributors list keeps showing a removed co-author until the default
 * branch is renamed, so a push that does this has to tell the user about the rename.
 */
export function removesAiCoAuthors(commits: Commit[], edits: Edits): boolean {
    return commits.some((commit) => {
        const edit = edits[commit.sha];
        const before = aiCoAuthors(commit.commit.message).length;

        if (!edit || before === 0) return false;
        if (edit.squash) return true;

        return edit.message !== undefined && aiCoAuthors(edit.message).length < before;
    });
}
