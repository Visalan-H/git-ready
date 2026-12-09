import type { Context } from './context.ts';

export type ErrorCode =
    | 'not-signed-in'
    | 'needs-key'
    | 'bad-key'
    | 'rate-limited'
    | 'not-owner'
    | 'protected-branch'
    | 'branch-moved'
    | 'no-plan'
    | 'not-found'
    | 'job-failed'
    | 'outcome-unknown'
    | 'usage'
    | 'server';

export class CliError extends Error {
    /** The server turned a push down before any job started. */
    refused = false;

    constructor(
        readonly code: ErrorCode,
        message: string,
        readonly jobId?: string,
    ) {
        super(message);
    }
}

export function exitCodeOf(code: ErrorCode): number {
    if (code === 'usage') return 2;
    if (code === 'not-signed-in') return 3;
    return 1;
}

export class Output {
    constructor(
        private readonly ctx: Context,
        readonly json: boolean,
    ) {}

    /** A line of progress. It goes to stderr under --json so stdout stays one object. */
    progress(text: string): void {
        if (this.json) this.ctx.stderr(`${text}\n`);
        else this.ctx.stdout(`${text}\n`);
    }

    result(data: unknown, text: string): void {
        this.ctx.stdout(this.json ? `${JSON.stringify(data)}\n` : `${text}\n`);
    }

    error(err: CliError): void {
        if (this.json) {
            const { code, message, jobId } = err;
            this.ctx.stdout(`${JSON.stringify({ error: { code, message, ...(jobId ? { jobId } : {}) } })}\n`);
        } else {
            this.ctx.stderr(`Error: ${err.message}\n`);
        }
    }
}
