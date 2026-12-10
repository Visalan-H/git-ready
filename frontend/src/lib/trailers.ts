import type { Commit, Edits } from './github';

// Finds and removes AI co-author trailers. Only trailer lines are touched, and only a
// bot email marks one as AI, so a person named Devin keeps their credit.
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
    while (lines.length > 0 && lines[0].trim() === '') lines.shift();
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    return lines.join('\n');
}

// Whether the edits remove an AI co-author by any route, squash included.
export function removesAiCoAuthors(commits: Commit[], edits: Edits): boolean {
    return commits.some((commit) => {
        const edit = edits[commit.sha];
        const before = aiCoAuthors(commit.commit.message).length;

        if (!edit || before === 0) return false;
        if (edit.squash) return true;

        return edit.message !== undefined && aiCoAuthors(edit.message).length < before;
    });
}
