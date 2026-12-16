import { spawn } from 'node:child_process';
import { homedir, hostname } from 'node:os';
import type { Context } from './context.ts';
import { run } from './main.ts';

function openBrowser(url: string): void {
    const [cmd, args] =
        process.platform === 'win32'
            ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
            : process.platform === 'darwin'
              ? ['open', [url]]
              : ['xdg-open', [url]];
    try {
        const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
    } catch {
        // The code and URL are printed too, so a missing browser is not fatal.
    }
}

const ctx: Context = {
    env: process.env,
    platform: process.platform,
    homedir: homedir(),
    hostname: hostname(),
    stdout: (text) => void process.stdout.write(text),
    stderr: (text) => void process.stderr.write(text),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    openBrowser,
};

process.exitCode = await run(process.argv.slice(2), ctx);
