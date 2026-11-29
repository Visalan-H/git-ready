/**
 * Author-date math for the timeline.
 *
 * The contribution graph buckets by author date (PRD 1.8), so the timeline edits the
 * author date and the worker moves the committer date to match. GitHub buckets a commit
 * onto the calendar day of the author date read in its own UTC offset, so every helper
 * here keeps the offset explicit rather than collapsing to UTC. That matters: an edit
 * is not just an instant, it is an instant plus the zone the day is counted in.
 *
 * REST hands us dates already normalized to UTC with the original offset gone (PRD 9),
 * so an unedited commit starts at offset 0. The `+5:30` control re-tags that instant
 * into a real zone, which is the whole point of the IST fix.
 *
 * Every function is pure. No dependency on the browser's own timezone, ever: a date
 * that rendered differently for a user in Berlin than in Bengaluru would be a bug.
 */

import type { Commit } from './github';

function pad(n: number, width = 2): string {
    return String(Math.abs(n)).padStart(width, '0');
}

/** Minutes east of UTC carried by an ISO string. `Z` and a missing offset are both 0. */
export function offsetOf(iso: string): number {
    if (/Z$/i.test(iso)) return 0;

    const match = iso.match(/([+-])(\d{2}):?(\d{2})$/);
    if (!match) return 0;

    const minutes = Number(match[2]) * 60 + Number(match[3]);
    return match[1] === '-' ? -minutes : minutes;
}

/** "+05:30" for 330, "-08:00" for -480, "Z" for 0 — the tail of an ISO string. */
export function formatOffset(minutes: number): string {
    if (minutes === 0) return 'Z';

    const sign = minutes < 0 ? '-' : '+';
    const abs = Math.abs(minutes);
    return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** An instant, written as the wall clock a viewer in `offsetMinutes` would read. */
function isoAt(ms: number, offsetMinutes: number, explicitZero = false): string {
    const wall = new Date(ms + offsetMinutes * 60_000);

    const date = `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}`;
    const time = `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}:${pad(wall.getUTCSeconds())}`;
    return `${date}T${time}${explicitZero && offsetMinutes === 0 ? '+00:00' : formatOffset(offsetMinutes)}`;
}

/** Move the instant by `minutes`, keeping whatever offset the date already carries. */
export function shiftIso(iso: string, minutes: number): string {
    return isoAt(Date.parse(iso) + minutes * 60_000, offsetOf(iso));
}

/**
 * Re-express the same instant in a new offset. The wall clock changes, the moment does
 * not: `02:00Z` at +330 becomes `07:30+05:30`. This is the IST fix — the commit was
 * always made at that instant; it was only ever labelled in the wrong zone.
 *
 * UTC comes out as `+00:00`, not `Z`. The worker reads a trailing `Z` as "keep the
 * commit's own zone" and an explicit offset as a choice, and picking UTC is a choice.
 */
export function applyZone(iso: string, offsetMinutes: number): string {
    return isoAt(Date.parse(iso), offsetMinutes, true);
}

/** The calendar day the contribution graph files this date under, as `YYYY-MM-DD`. */
export function dayKey(iso: string): string {
    const wall = new Date(Date.parse(iso) + offsetOf(iso) * 60_000);
    return `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}`;
}

/** The hour of day (0-23) the date reads in its own offset, for the off-hours story. */
export function hourOf(iso: string): number {
    return new Date(Date.parse(iso) + offsetOf(iso) * 60_000).getUTCHours();
}

/**
 * Parse an offset the user typed: "+5:30", "-8", "05:30", "+0530" all work. Returns
 * minutes east of UTC, or null when it is not a valid offset. Capped at ±14:00, the
 * real-world range, so a fat-fingered "+50" is rejected rather than silently applied.
 */
export function parseOffset(text: string): number | null {
    const match = text.trim().match(/^([+-]?)(\d{1,2})(?::?(\d{2}))?$/);
    if (!match) return null;

    const hours = Number(match[2]);
    const minutes = match[3] ? Number(match[3]) : 0;
    if (minutes > 59) return null;

    const total = hours * 60 + minutes;
    if (total > 14 * 60) return null;

    return match[1] === '-' ? -total : total;
}

/** The effective author date of a commit: the edit if there is one, else the original. */
export function authorDate(commit: Commit, iso?: string): string {
    return iso ?? commit.commit.author.date;
}

/** The instant, in local-to-its-own-offset wall-clock milliseconds since epoch. */
function wallMsOf(iso: string): number {
    return Date.parse(iso) + offsetOf(iso) * 60_000;
}

/** `datetime-local` wants "YYYY-MM-DDTHH:mm" in the offset the date already carries. */
export function toPickerValue(iso: string): string {
    const wall = new Date(wallMsOf(iso));
    return `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}T${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`;
}

/** The reverse: a picker value plus the offset to keep, back into a real ISO string. */
export function fromPickerValue(value: string, offsetMinutes: number): string | null {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
    if (!match) return null;
    const [, y, mo, d, h, mi] = match.map(Number) as unknown as number[];
    const wallMs = Date.UTC(y, mo - 1, d, h, mi, 0);
    return isoAt(wallMs - offsetMinutes * 60_000, offsetMinutes);
}
