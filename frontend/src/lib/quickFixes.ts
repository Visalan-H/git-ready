import type { Audit, Commit, Edits } from './github';
import { hasAiTrailer, stripAiTrailers } from './trailers';

const MESSAGE_FINDINGS = ['vague-message', 'web-editor-default'];

/**
 * Which commits Fix all rewrites and which only lose their AI trailers. A commit is in at
 * most one list. A message that is only trailers would strip to nothing, so it is rewritten.
 */
export function quickFixTargets(
    audit: Audit | null,
    edits: Edits,
): { messageTargets: Commit[]; aiTargets: Commit[] } {
    const messageShas = new Set(
        (audit?.findings ?? []).filter((f) => MESSAGE_FINDINGS.includes(f.id)).flatMap((f) => f.shas),
    );
    const commits = audit?.commits ?? [];
    const messageOf = (commit: Commit) => edits[commit.sha]?.message ?? commit.commit.message;
    const trailerOnly = (commit: Commit) =>
        hasAiTrailer(messageOf(commit)) && stripAiTrailers(messageOf(commit)).trim() === '';

    const messageTargets = commits.filter(
        (commit) =>
            (messageShas.has(commit.sha) && edits[commit.sha]?.message === undefined) || trailerOnly(commit),
    );
    const rewriting = new Set(messageTargets.map((c) => c.sha));
    const aiTargets = commits.filter((commit) => !rewriting.has(commit.sha) && hasAiTrailer(messageOf(commit)));

    return { messageTargets, aiTargets };
}
