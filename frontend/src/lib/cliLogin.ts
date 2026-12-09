import axios from 'axios';
import { api } from './auth';

const CODE_LENGTH = 8;

/** What a signed-in CLI may do, as the approval page lists it. */
export const CLI_POWERS = [
    'Read the repos you own',
    'Ask Groq for commit messages',
    'Push message rewrites, each with a backup',
];

/** Whether the path is the CLI approval page. */
export function isCliPath(pathname: string): boolean {
    return /^\/cli\/?$/.test(pathname);
}

/** The code as shown in the input: uppercase, no stray characters, a dash after four. */
export function formatUserCode(typed: string): string {
    const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
    return code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function isCompleteCode(typed: string): boolean {
    return formatUserCode(typed).replace('-', '').length === CODE_LENGTH;
}

/** Fixed text for a failed lookup, approve or deny. The server's text never reaches the page. */
export function cliFailureMessage(status: number | undefined): string {
    if (status === 404) {
        return 'That code is not valid, has expired, or was already used. Run gitready login again for a new one.';
    }
    if (status === 429) return 'Too many tries. Wait a while, then run gitready login again.';
    return 'That failed. Try again.';
}

export interface CliRequest {
    requestId: string;
    device: string;
    createdAt: string;
}

export async function lookupCliCode(userCode: string): Promise<CliRequest> {
    const { data } = await api.post<CliRequest>('/api/cli/login/lookup', { userCode });
    return data;
}

export async function settleCliCode(action: 'approve' | 'deny', request: CliRequest, userCode: string): Promise<void> {
    await api.post(`/api/cli/login/${action}`, { requestId: request.requestId, userCode });
}

export function failureStatus(err: unknown): number | undefined {
    return axios.isAxiosError(err) ? err.response?.status : undefined;
}
