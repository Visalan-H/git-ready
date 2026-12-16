import type { Command } from './command.ts';

const GLOBAL = [
    '  --api <url>   API URL (default: GITREADY_API_URL, then the production API)',
    '  --json        Print one JSON object on stdout, progress on stderr',
    '  --help        Show help',
];

export function mainHelp(commands: Command[]): string {
    const width = Math.max(...commands.map((c) => c.name.length));
    return [
        'Usage: gitready <command> [options]',
        '',
        'Commands:',
        ...commands.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`),
        '',
        'Options:',
        ...GLOBAL,
        '',
        'Run gitready <command> --help for the options of one command.',
    ].join('\n');
}

export function commandHelp(command: Command): string {
    const own = Object.entries(command.options).map(([name, o]) => `  --${name}${o.type === 'string' ? ' <value>' : ''}   ${o.description}`);
    return [`Usage: ${command.usage}`, '', command.summary, '', 'Options:', ...own, ...GLOBAL].join('\n');
}
