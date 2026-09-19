// Detection + removal of AI co-author trailers (Co-authored-by: <AI tool>) from
// commit messages. Scoped to trailer lines only, so body text that happens to
// mention a tool name is never touched. Human co-authors are preserved.
const AI_NAMES = /\b(claude|copilot|github[\s\-.]copilot|chatgpt|gpt[-\s]?\d*|openai|gemini|bard|codeium|tabnine|cursor|devin|codex|anthropic)\b/i;

export function hasAiTrailer(message: string): boolean {
    return message.split('\n').some((line) => {
        const t = line.trim();
        return /^co-authored-by:/i.test(t) && AI_NAMES.test(t);
    });
}

export function stripAiTrailers(message: string): string {
    const lines = message.split('\n').filter((line) => {
        const t = line.trim();
        return !(/^co-authored-by:/i.test(t) && AI_NAMES.test(t));
    });
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    return lines.join('\n');
}
