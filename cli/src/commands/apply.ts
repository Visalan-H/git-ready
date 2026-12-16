import type { Api } from '../api.ts';
import { httpError } from '../api.ts';
import { readPlan, removePlan, writePlan, type Plan } from '../config.ts';
import { repoArg, signedIn, type Call, type Command } from '../command.ts';
import { CliError } from '../output.ts';

const PHASE_TEXT: Record<string, string> = {
    queued: 'Waiting for another job to finish...',
    cloning: 'Cloning the repository...',
    rewriting: 'Rebuilding commits...',
    pushing: 'Pushing...',
    refreshing: 'Pushed. Asking GitHub to rebuild the contributors list...',
};

const TERMINAL = ['done', 'noop', 'lease-rejected', 'failed'];

interface StreamEvent {
    type: string;
    phase?: string;
    message?: string;
    code?: string;
}

/** The events one stream connection delivered, in order, and whether it reached the end cleanly. */
async function readStream(url: string, onEvent: (event: StreamEvent) => boolean): Promise<void> {
    const res = await fetch(url, { headers: { accept: 'text/event-stream' }, redirect: 'error' });
    if (!res.ok || !res.body) throw new Error(`stream answered ${res.status}`);
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
        let end: number;
        while ((end = buffer.indexOf('\n\n')) !== -1) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = block
                .split('\n')
                .filter((line) => line.startsWith('data:'))
                .map((line) => line.slice(5).trimStart())
                .join('\n');
            if (!data) continue;
            let event: StreamEvent;
            try {
                event = JSON.parse(data);
            } catch {
                continue;
            }
            if (onEvent(event)) return;
        }
    }
}

/** Follows one job to its end. A stream that drops is reconnected once, because the worker replays past events. */
async function follow(call: Call, jobId: string, streamUrl: string): Promise<'pushed' | 'noop'> {
    const unknown = (why: string) =>
        new CliError('outcome-unknown', `${why} Job ${jobId}. Run gitready check to see where the branch stands.`, jobId);
    let seen = 0;
    let phase: string | undefined;
    let ended: StreamEvent | undefined;

    for (let attempt = 0; attempt < 2 && !ended; attempt++) {
        if (attempt) await call.ctx.sleep(1000);
        let index = 0;
        try {
            await readStream(streamUrl, (event) => {
                if (index++ < seen) return false;
                seen++;
                if (event.type === 'progress') {
                    phase = event.phase;
                    call.out.progress(PHASE_TEXT[event.phase ?? ''] ?? `${event.phase}...`);
                }
                if (TERMINAL.includes(event.type)) ended = event;
                return Boolean(ended);
            });
        } catch {
            // a lost connection is handled like a stream that ended early
        }
    }

    const last = ended as StreamEvent | undefined;
    if (!last) throw unknown('Lost the connection to the job.');
    if (last.type === 'done') return 'pushed';
    if (last.type === 'noop') return 'noop';
    if (last.type === 'lease-rejected' || last.code === 'branch-moved') {
        throw new CliError('branch-moved', 'The branch moved since the plan was made. Nothing was changed. Run gitready fix again.');
    }
    if (phase === 'pushing') throw unknown('The job failed while pushing, and GitHub may have taken the push.');
    throw new CliError('job-failed', last.message || 'The job failed.', jobId);
}

/** Sends the plan and follows the job. The plan is never sent twice, so any doubt is outcome-unknown. */
export async function submitPlan(
    call: Call,
    api: Api,
    plan: Pick<Plan, 'owner' | 'repo' | 'branch' | 'head' | 'edits'>,
): Promise<{ jobId: string; outcome: 'pushed' | 'noop' }> {
    const unknown = (jobId?: string) =>
        new CliError(
            'outcome-unknown',
            'The server did not confirm the push. It may have started. Run gitready check before trying again.',
            jobId,
        );
    let reply;
    try {
        reply = await api.send('POST', `/api/repos/${plan.owner}/${plan.repo}/rewrite`, {
            branch: plan.branch,
            edits: plan.edits,
            expectedHead: plan.head,
        });
    } catch {
        throw unknown();
    }
    if (reply.status >= 500) throw unknown();
    if (reply.status !== 202 || typeof reply.body?.jobId !== 'string' || typeof reply.body?.streamUrl !== 'string') {
        if (reply.status >= 200 && reply.status < 300) throw unknown();
        const refusal = httpError(reply);
        refusal.refused = true;
        throw refusal;
    }
    const { jobId, streamUrl } = reply.body as { jobId: string; streamUrl: string };
    call.out.progress(`Job ${jobId} started.`);
    return { jobId, outcome: await follow(call, jobId, streamUrl) };
}

/** The branch to work on: the flag, or the repo's default branch. */
export async function resolveBranch(call: Call, api: Api, owner: string, repo: string): Promise<string> {
    if (call.values.branch) return String(call.values.branch);
    const rows = await api.call<{ full_name: string; default_branch: string }[]>('GET', '/api/repos');
    const row = rows.find((r) => r.full_name.toLowerCase() === `${owner}/${repo}`.toLowerCase());
    if (!row) throw new CliError('not-found', `No repo ${owner}/${repo} among the repos you own.`);
    return row.default_branch;
}

export const apply: Command = {
    name: 'apply',
    summary: 'Push the plan saved by gitready fix',
    usage: 'gitready apply <owner/repo> [--branch <name>] [--json]',
    options: { branch: { type: 'string', description: 'Branch the plan was made for (default: the default branch)' } },
    async run(call) {
        const { owner, repo } = repoArg(call);
        const { api, auth } = await signedIn(call);
        const branch = await resolveBranch(call, api, owner, repo);
        const key = { apiUrl: call.apiUrl, username: auth.username, owner, repo, branch };
        const plan = await readPlan(call.ctx, key);
        if (!plan) throw new CliError('no-plan', `No saved plan for ${owner}/${repo} on ${branch}. Run gitready fix first.`);

        // Removed before sending, so a plan that may have started never goes out twice. A clean
        // refusal started nothing, so the plan comes back and keeps its paid-for suggestions.
        await removePlan(call.ctx, key);
        let submitted;
        try {
            submitted = await submitPlan(call, api, plan);
        } catch (err) {
            if (err instanceof CliError && err.refused) await writePlan(call.ctx, plan);
            throw err;
        }
        const { jobId, outcome } = submitted;
        call.out.result(
            { jobId, outcome },
            outcome === 'noop' ? 'Nothing to push. The history already matches.' : 'Pushed. The old history is saved as a backup.',
        );
    },
};
