// Author-date math. GitHub counts a commit on the day of its author date in its own
// offset, so every helper keeps the offset explicit. REST returns UTC, so an unedited
// commit starts at offset 0. Only the local* helpers read the browser's timezone.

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

/** "+05:30" for 330, "-08:00" for -480, "Z" for 0. */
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

// Same instant, new offset: `02:00Z` at +330 becomes `07:30+05:30`. UTC comes out as
// `+00:00`, because the worker reads a trailing `Z` as "keep the commit's own zone".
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

/** Minutes east of UTC the browser's timezone is at this instant. */
export function localOffsetAt(ms: number): number {
    return -new Date(ms).getTimezoneOffset() || 0;
}

/** The browser's offset for a picker value read as local wall time, or null when it does not parse. */
export function localOffsetForValue(value: string): number | null {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
    if (!match) return null;
    const [y, mo, d, h, mi] = match.slice(1).map(Number);
    return -new Date(y, mo - 1, d, h, mi).getTimezoneOffset() || 0;
}

/** "UTC", "UTC+5:30" or "UTC-8" for a zone, so the picker can say which clock it shows. */
export function zoneLabel(minutes: number): string {
    if (minutes === 0) return 'UTC';
    const abs = Math.abs(minutes);
    const clock = abs % 60 === 0 ? String(abs / 60) : `${Math.floor(abs / 60)}:${pad(abs % 60)}`;
    return `UTC${minutes < 0 ? '-' : '+'}${clock}`;
}

/** `datetime-local` wants "YYYY-MM-DDTHH:mm". Reads in `offsetMinutes`, by default the offset the date carries. */
export function toPickerValue(iso: string, offsetMinutes = offsetOf(iso)): string {
    const wall = new Date(Date.parse(iso) + offsetMinutes * 60_000);
    return `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}T${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`;
}

/** The reverse: a picker value plus the offset to keep, back into a real ISO string. */
export function fromPickerValue(value: string, offsetMinutes: number): string | null {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
    if (!match) return null;
    const [, y, mo, d, h, mi] = match.map(Number) as unknown as number[];
    const wallMs = Date.UTC(y, mo - 1, d, h, mi, 0);
    // An explicit +00:00 for UTC, so the worker keeps the picked day instead of the commit's own zone.
    return isoAt(wallMs - offsetMinutes * 60_000, offsetMinutes, true);
}
