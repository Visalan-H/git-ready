import { createApi } from '../api.ts';
import type { Command } from '../command.ts';
import { writeAuth } from '../config.ts';
import { CliError } from '../output.ts';

interface Started {
    deviceCode: string;
    userCode: string;
    verifyUrl: string;
    interval: number;
    expiresIn: number;
}

type Poll = { status: 'pending' | 'denied' | 'expired' } | { status: 'approved'; token: string; username: string };

export const login: Command = {
    name: 'login',
    summary: 'Sign in through the GitReady website',
    usage: 'gitready login [--no-browser] [--json]',
    options: { 'no-browser': { type: 'boolean', description: 'Print the code and URL without opening a browser' } },
    async run(call) {
        const { ctx, out, apiUrl } = call;
        const api = createApi(apiUrl);
        const start = await api.call<Started>('POST', '/api/cli/login', { device: ctx.hostname });

        if (!/^https?:\/\//.test(start.verifyUrl)) throw new CliError('server', 'The server sent a sign-in address that is not a web address.');
        out.progress(`Your code is ${start.userCode}`);
        out.progress(`Open ${start.verifyUrl} and enter it. Deny any code you did not start yourself.`);
        if (!call.values['no-browser']) ctx.openBrowser(start.verifyUrl);

        let waited = 0;
        let wait = start.interval;
        while (waited <= start.expiresIn) {
            await ctx.sleep(wait * 1000);
            waited += wait;
            wait = start.interval;

            // A dropped poll or a 5xx is retried while the code lives, so one blip does not end a login.
            const reply = await api.send('POST', '/api/cli/login/token', { deviceCode: start.deviceCode }).catch(() => null);
            if (!reply || reply.status >= 500) continue;
            if (reply.status === 429) {
                wait = Math.max(Number(reply.headers.get('retry-after')) || 0, start.interval);
                continue;
            }
            if (reply.status !== 200) throw new CliError('server', reply.body?.error ?? `The server answered ${reply.status}.`);

            const poll = reply.body as Poll;
            if (poll.status === 'approved') {
                await writeAuth(ctx, { apiUrl, token: poll.token, username: poll.username });
                out.result({ username: poll.username }, `Signed in as ${poll.username}.`);
                return;
            }
            if (poll.status === 'denied') throw new CliError('not-signed-in', 'The login was denied on the website.');
            if (poll.status === 'expired') break;
        }
        throw new CliError('not-signed-in', 'The login code expired. Run gitready login again.');
    },
};
