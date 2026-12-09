import { noArgs, type Command } from '../command.ts';
import { removeAuth } from '../config.ts';

export const logout: Command = {
    name: 'logout',
    summary: 'Delete the saved sign-in from this machine',
    usage: 'gitready logout [--json]',
    options: {},
    async run(call) {
        noArgs(call);
        const loggedOut = await removeAuth(call.ctx);
        call.out.result(
            { loggedOut },
            `${loggedOut ? 'Deleted the saved sign-in.' : 'No saved sign-in.'} It still works on the server until you log out on the GitReady website.`,
        );
    },
};
