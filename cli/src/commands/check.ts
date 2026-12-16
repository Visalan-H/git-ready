import type { Audit } from '../../../frontend/src/lib/github';
import { problemsOf } from '../../../frontend/src/lib/queue';
import { repoArg, signedIn, type Command } from '../command.ts';

export const check: Command = {
    name: 'check',
    summary: 'List the problems in a repo\'s recent commits',
    usage: 'gitready check <owner/repo> [--branch <name>] [--json]',
    options: { branch: { type: 'string', description: 'Branch to check (default: the default branch)' } },
    async run(call) {
        const { owner, repo } = repoArg(call);
        const { api } = await signedIn(call);
        const query = call.values.branch ? `?branch=${encodeURIComponent(String(call.values.branch))}` : '';
        const audit = await api.call<Audit & { head?: string | null }>('GET', `/api/repos/${owner}/${repo}/audit${query}`);

        const branch = audit.branch ?? null;
        const head = audit.head ?? null;
        const problems = problemsOf(audit, {}).map((p) => ({ id: p.id, title: p.title, count: p.shas.length, shas: p.shas }));
        const lines = problems.map((p) => `${p.title}  ${p.count}  ${p.shas.map((s) => s.slice(0, 7)).join(' ')}`);
        call.out.result(
            { branch, head, problems },
            [`${branch ?? 'no branch'}${head ? ` @ ${head.slice(0, 7)}` : ''}`, ...(lines.length ? lines : ['No problems found.'])].join('\n'),
        );
    },
};
