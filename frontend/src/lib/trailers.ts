import type { Commit, Edits } from './github';

// Detection + removal of AI co-author trailers (Co-authored-by: <AI tool>) from
// commit messages. Scoped to trailer lines only, so body text that happens to
// mention a tool name is never touched. A trailer counts as AI only when its email
// address belongs to a known bot, never because of a word in the name, so a human
// named Devin or Cursor keeps their credit.
const AI_EMAILS = new Set([
    'noreply@anthropic.com',
    'claude@anthropic.com',
    'cursoragent@cursor.com',
    'cursor@anysphere.co',
    'copilot@github.com',
    'aider@aider.chat',
    'noreply@openai.com',
    'codex@openai.com',
    'bot@openai.com',
    'devin@cognition.ai',
]);

// GitHub noreply addresses read "<id>+<login>@users.noreply.github.com". Every bot
// login ends in "[bot]" (devin-ai-integration, gemini-code-assist, google-labs-jules),
// and the Copilot coding agent has used the bare login "Copilot".
const AI_EMAIL_PATTERNS = [
    /^(\d+\+)?[^@\s]*\[bot\]@users\.noreply\.github\.com$/,
    /^(\d+\+)?copilot@users\.noreply\.github\.com$/,
];

function isAiTrailer(line: string): boolean {
    const t = line.trim();
    if (!/^co-authored-by:/i.test(t)) return false;
    const email = t.match(/<([^<>]*)>\s*$/)?.[1].trim().toLowerCase();
    return email !== undefined && (AI_EMAILS.has(email) || AI_EMAIL_PATTERNS.some((p) => p.test(email)));
}

// The identities named by AI co-author trailers, e.g. "Claude <noreply@anthropic.com>".
export function aiCoAuthors(message: string): string[] {
    return message
        .split('\n')
        .map((line) => line.trim())
        .filter(isAiTrailer)
        .map((t) => t.replace(/^co-authored-by:\s*/i, ''));
}

export function hasAiTrailer(message: string): boolean {
    return aiCoAuthors(message).length > 0;
}

export function stripAiTrailers(message: string): string {
    const lines = message.split('\n').filter((line) => !isAiTrailer(line));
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
