import type { Audit } from '../../../frontend/src/lib/github';
import { quickFixTargets } from '../../../frontend/src/lib/quickFixes';
import { stripAiTrailers } from '../../../frontend/src/lib/trailers';
import { repoArg, signedIn, type Command } from '../command.ts';
import { removePlan, writePlan, type Plan } from '../config.ts';
import { CliError } from '../output.ts';
import { submitPlan } from './apply.ts';

const quote = (message: string, mark: string) =>
    message
        .split('\n')
        .map((line) => `    ${mark} ${line}`)
        .join('\n');

export const fix: Command = {
    name: 'fix',
    summary: 'Write better messages and drop AI co-author trailers, saving a plan',
    usage: 'gitready fix <owner/repo> [--branch <name>] [--yes] [--json]',
    options: {
        branch: { type: 'string', description: 'Branch to fix (default: the default branch)' },
        yes: { type: 'boolean', description: 'Push the plan now instead of saving it' },
    },
    async run(call) {
        const { owner, repo, fullName } = repoArg(call);
        const { api, auth } = await signedIn(call);
        const query = call.values.branch ? `?branch=${encodeURIComponent(String(call.values.branch))}` : '';
        const audit = await api.call<Audit & { head?: string | null }>('GET', `/api/repos/${owner}/${repo}/audit${query}`);
        const branch = audit.branch ?? null;
        const head = audit.head ?? null;

        if (branch && head) await removePlan(call.ctx, { apiUrl: call.apiUrl, username: auth.username, owner, repo, branch });

        const { messageTargets, aiTargets } = quickFixTargets(audit, {});
        if (!branch || !head || (!messageTargets.length && !aiTargets.length)) {
            call.out.result({ branch, head, changes: [], planSaved: false, pushed: false }, 'Nothing to fix.');
            return;
        }

        const edits: Plan['edits'] = {};
        for (const commit of messageTargets) {
            call.out.progress(`Asking for a message for ${commit.sha.slice(0, 7)}...`);
            const { message } = await api.call<{ message: string }>('POST', `/api/repos/${owner}/${repo}/suggest`, { sha: commit.sha });
            edits[commit.sha] = { message };
        }
        for (const commit of aiTargets) edits[commit.sha] = { message: stripAiTrailers(commit.commit.message) };

        for (const [sha, { message }] of Object.entries(edits)) {
            if (typeof message !== 'string' || message.split('\n')[0].trim() === '') {
                throw new CliError('server', `The new message for ${sha.slice(0, 7)} has a blank first line. Nothing was saved.`);
            }
        }

        const changes = [...messageTargets, ...aiTargets].map((c) => ({
            sha: c.sha,
            before: c.commit.message,
            after: edits[c.sha].message,
        }));
        const preview = changes.map((c) => `${c.sha.slice(0, 7)}\n${quote(c.before, '-')}\n${quote(c.after, '+')}`).join('\n');

        if (call.values.yes) {
            call.out.progress(preview);
            const { jobId, outcome } = await submitPlan(call, api, { owner, repo, branch, head, edits });
            call.out.result(
                { branch, head, changes, planSaved: false, pushed: true, jobId, outcome },
                outcome === 'noop' ? 'Nothing to push. The history already matches.' : 'Pushed. The old history is saved as a backup.',
            );
            return;
        }

        await writePlan(call.ctx, {
            apiUrl: call.apiUrl,
            username: auth.username,
            owner,
            repo,
            branch,
            head,
            createdAt: new Date().toISOString(),
            edits,
        });
        const flag = call.values.branch ? ` --branch ${call.values.branch}` : '';
        call.out.result(
            { branch, head, changes, planSaved: true, pushed: false },
            `${preview}\nPlan saved. Nothing was pushed. Run gitready apply ${fullName}${flag} to push it.`,
        );
    },
};
