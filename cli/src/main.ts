import { parseArgs } from 'node:util';
import type { Command } from './command.ts';
import { commands } from './commands/index.ts';
import { resolveApiUrl } from './config.ts';
import type { Context } from './context.ts';
import { commandHelp, mainHelp } from './help.ts';
import { CliError, exitCodeOf, Output } from './output.ts';

type Options = Record<string, { type: 'string' | 'boolean' }>;
type Values = Record<string, string | boolean | undefined>;

function allOptions(): Options {
    const options: Options = {
        api: { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean' },
    };
    for (const c of commands) for (const [name, o] of Object.entries(c.options)) options[name] = { type: o.type };
    return options;
}

function parse(argv: string[]): { values: Values; positionals: string[] } {
    try {
        return parseArgs({ args: argv, options: allOptions(), allowPositionals: true, strict: true });
    } catch (err) {
        throw new CliError('usage', (err as Error).message);
    }
}

function find(name: string | undefined): Command | undefined {
    return commands.find((c) => c.name === name);
}

export async function run(argv: string[], ctx: Context): Promise<number> {
    const out = new Output(ctx, argv.includes('--json'));
    try {
        const { values, positionals } = parse(argv);
        const [name, ...rest] = positionals;
        const command = find(name);

        if (values.help) {
            ctx.stdout(`${command ? commandHelp(command) : mainHelp(commands)}\n`);
            return 0;
        }
        if (!name) {
            ctx.stderr(`${mainHelp(commands)}\n`);
            return 2;
        }
        if (!command) throw new CliError('usage', `Unknown command: ${name}. Run gitready --help.`);

        for (const key of Object.keys(values)) {
            if (!['api', 'json', 'help'].includes(key) && !(key in command.options)) {
                throw new CliError('usage', `Unknown option for ${command.name}: --${key}`);
            }
        }

        const apiUrl = resolveApiUrl(ctx, values.api as string | undefined);
        await command.run({ ctx, out, apiUrl, positionals: rest, values });
        return 0;
    } catch (err) {
        const error = err instanceof CliError ? err : new CliError('server', (err as Error).message);
        out.error(error);
        return exitCodeOf(error.code);
    }
}
