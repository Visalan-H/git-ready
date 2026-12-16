import { repoArg, signedIn, type Command } from '../command.ts';

const WEB_URL = 'https://gitready.visalan.me';

interface BackupRow {
    ref: string;
    sha: string;
    branch: string;
    kind: string;
    createdAt: number | null;
}

export const backups: Command = {
    name: 'backups',
    summary: 'List the backups of a repo and link to the website to restore one',
    usage: 'gitready backups <owner/repo> [--json]',
    options: {},
    async run(call) {
        const { owner, repo } = repoArg(call);
        const { api } = await signedIn(call);
        const list = await api.call<BackupRow[]>('GET', `/api/repos/${owner}/${repo}/backups`);
        const web = (call.ctx.env.GITREADY_WEB_URL || WEB_URL).replace(/\/+$/, '');
        const restoreUrl = `${web}/r/${owner}/${repo}`;
        const lines = list.map(
            (b) => `${b.ref}  ${b.branch}  ${b.kind}  ${b.createdAt ? new Date(b.createdAt).toISOString() : 'unknown date'}`,
        );
        call.out.result(
            { backups: list, restoreUrl },
            [...(lines.length ? lines : ['No backups.']), `Restore on the website: ${restoreUrl}`].join('\n'),
        );
    },
};
