import { noArgs, signedIn, type Command } from '../command.ts';

export const whoami: Command = {
    name: 'whoami',
    summary: 'Print the GitHub username you are signed in as',
    usage: 'gitready whoami [--json]',
    options: {},
    async run(call) {
        noArgs(call);
        const { api } = await signedIn(call);
        const { username } = await api.call<{ username: string }>('GET', '/api/auth/me');
        call.out.result({ username }, username);
    },
};
