import { noArgs, signedIn, type Command } from '../command.ts';

interface RepoRow {
    full_name: string;
    private: boolean;
    default_branch: string;
}

export const repos: Command = {
    name: 'repos',
    summary: 'List the repos you own',
    usage: 'gitready repos [--json]',
    options: {},
    async run(call) {
        noArgs(call);
        const { api } = await signedIn(call);
        const rows = await api.call<RepoRow[]>('GET', '/api/repos');
        const list = rows.map((r) => ({ fullName: r.full_name, private: r.private, defaultBranch: r.default_branch }));
        call.out.result(
            { repos: list },
            list.map((r) => `${r.fullName}  ${r.private ? 'private' : 'public'}  ${r.defaultBranch}`).join('\n') || 'No repos.',
        );
    },
};
