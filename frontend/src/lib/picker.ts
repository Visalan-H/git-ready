import type { Audit, Repo } from './github';
import { hasAiTrailer } from './trailers';

export interface Score {
    bad: number;
    warn: number;
    ai: number;
    total: number;
}

export type Segment = 'bad' | 'warn' | 'ai' | 'empty';

const METER_SEGMENTS = 6;

const MESSAGE_FINDINGS = new Set(['vague-message', 'web-editor-default', 'repeated-chain', 'no-convention']);
const AUTHOR_FINDINGS = new Set(['unlinked-email', 'inconsistent-name']);

/** Count an audit's problems under the three meter categories. */
export function scoreOf(audit: Audit): Score {
    let bad = 0;
    let warn = 0;
    for (const f of audit.findings) {
        if (MESSAGE_FINDINGS.has(f.id)) bad += f.count;
        else if (AUTHOR_FINDINGS.has(f.id)) warn += f.count;
    }
    const ai = audit.commits.filter((c) => hasAiTrailer(c.commit.message)).length;
    return { bad, warn, ai, total: bad + warn + ai };
}

/** Six segments: about one per two issues, split across categories, none dropped while there is room. */
export function meterOf(score: Score): Segment[] {
    const filled = Math.min(METER_SEGMENTS, Math.ceil(score.total / 2));
    const cats = (['bad', 'warn', 'ai'] as const).filter((k) => score[k] > 0);
    const alloc: Record<string, number> = {};

    let left = filled;
    for (const k of cats) {
        alloc[k] = left > 0 ? 1 : 0;
        left -= alloc[k];
    }

    const spare = cats.reduce((n, k) => n + score[k] - 1, 0) || 1;
    const shares = cats
        .map((k) => ({ k, want: ((score[k] - 1) / spare) * left }))
        .sort((a, b) => (b.want % 1) - (a.want % 1));
    for (const s of shares) {
        const whole = Math.floor(s.want);
        alloc[s.k] += whole;
        left -= whole;
    }
    for (const s of shares) {
        if (left <= 0) break;
        alloc[s.k] += 1;
        left -= 1;
    }

    const out: Segment[] = [];
    for (const k of cats) for (let i = 0; i < alloc[k]; i += 1) out.push(k);
    while (out.length < METER_SEGMENTS) out.push('empty');
    return out;
}

const pushedMs = (r: Repo) => (r.pushed_at ? Date.parse(r.pushed_at) : 0);

/** A null or missing score means unscored: it stays in Needs work, after the scored ones. */
export function groupRepos(repos: Repo[], scores: Record<string, Score | null | undefined>) {
    const needsWork: Repo[] = [];
    const clean: Repo[] = [];
    for (const r of repos) {
        const s = scores[r.full_name];
        if (s && s.total === 0) clean.push(r);
        else needsWork.push(r);
    }
    const total = (r: Repo) => scores[r.full_name]?.total ?? -1;
    needsWork.sort((a, b) => total(b) - total(a) || pushedMs(b) - pushedMs(a));
    clean.sort((a, b) => pushedMs(b) - pushedMs(a));
    return { needsWork, clean };
}

/** "owner/name" from a pasted github.com link or a bare owner/name. */
export function parseRepoInput(input: string): string | null {
    const text = input
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/^www\./i, '')
        .replace(/^github\.com\//i, '');
    const m = text.match(/^([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/);
    return m ? `${m[1]}/${m[2]}` : null;
}

const PASTED_LINK = /^(https?:\/\/|www\.|github\.com\/)/i;

/**
 * The repos a search box shows. An exact owner/name match wins, so pasting a link never
 * opens a longer name that contains it. A pasted link to an unlisted repo matches nothing.
 */
export function matchRepos(repos: Repo[], input: string): Repo[] {
    const parsed = parseRepoInput(input);
    const q = (parsed ?? input).trim().toLowerCase();
    if (!q) return repos;
    const exact = repos.find((r) => r.full_name.toLowerCase() === q);
    if (exact) return [exact];
    if (parsed && PASTED_LINK.test(input.trim())) return [];
    return repos.filter((r) => r.full_name.toLowerCase().includes(q));
}

export interface ScoreStore {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

const CACHE_PREFIX = 'gitready:score:';

function sessionStore(): ScoreStore | undefined {
    try {
        return globalThis.sessionStorage;
    } catch {
        return undefined;
    }
}

export function cachedScore(fullName: string, store: ScoreStore | undefined = sessionStore()): Score | undefined {
    try {
        const raw = store?.getItem(CACHE_PREFIX + fullName);
        return raw ? (JSON.parse(raw) as Score) : undefined;
    } catch {
        return undefined;
    }
}

export function cacheScore(fullName: string, score: Score, store: ScoreStore | undefined = sessionStore()) {
    try {
        store?.setItem(CACHE_PREFIX + fullName, JSON.stringify(score));
    } catch {
        // A full or blocked store only costs a re-score.
    }
}

export function relativeTime(iso: string | null, now = Date.now()): string {
    if (!iso) return '';
    const s = Math.max(0, (now - Date.parse(iso)) / 1000);
    const units: [number, string][] = [
        [365 * 86400, 'y'],
        [30 * 86400, 'mo'],
        [7 * 86400, 'w'],
        [86400, 'd'],
        [3600, 'h'],
        [60, 'm'],
    ];
    for (const [size, label] of units) if (s >= size) return `${Math.floor(s / size)}${label}`;
    return 'now';
}
