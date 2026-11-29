export function backupTitle(ref: string): string {
    return /restore/i.test(ref) ? 'Before a restore' : 'Before your push';
}

/** Commits newer than the backup tip in the live history (newest first), or null when the tip is not in it. */
export function commitsGoingBack(historyShas: string[], backupSha: string): number | null {
    const at = historyShas.indexOf(backupSha);
    return at === -1 ? null : at;
}

/** "today, 14:20" or "25 Nov, 18:02". */
export function backupDate(ms: number | null, now = new Date()): string {
    if (ms === null) return 'Unknown date';
    const at = new Date(ms);
    const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (at.toDateString() === now.toDateString()) return `today, ${time}`;
    const day = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `${day}, ${time}`;
}
