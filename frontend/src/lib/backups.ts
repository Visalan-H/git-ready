import type { Backup } from './github';

/** The server's kind decides. An older response without one falls back to the ref name. */
export function backupTitle(backup: Pick<Backup, 'ref'> & { kind?: Backup['kind'] }): string {
    const restore = backup.kind ? backup.kind === 'restore' : backup.ref.endsWith('-restore');
    return restore ? 'Before a restore' : 'Before your push';
}

export interface BackupGroup {
    branch: string;
    backups: Backup[];
}

/** One group per branch, the current branch first and the rest in the order they first appear. */
export function groupBackups(backups: Backup[], currentBranch: string): BackupGroup[] {
    const groups = new Map<string, Backup[]>();
    for (const backup of backups) {
        const list = groups.get(backup.branch);
        if (list) list.push(backup);
        else groups.set(backup.branch, [backup]);
    }
    const current = groups.get(currentBranch);
    groups.delete(currentBranch);
    const rest = [...groups].map(([branch, list]) => ({ branch, backups: list }));
    return current ? [{ branch: currentBranch, backups: current }, ...rest] : rest;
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

/** One row per branch and sha. The newest backup stays, since its ref is the one a restore just cut. */
export function dedupeBackups(backups: Backup[]): Backup[] {
    const seen = new Map<string, number>();
    const out: Backup[] = [];
    for (const backup of backups) {
        const id = `${backup.branch}\0${backup.sha}`;
        const at = seen.get(id);
        if (at === undefined) {
            seen.set(id, out.length);
            out.push(backup);
        } else if ((backup.createdAt ?? 0) > (out[at].createdAt ?? 0)) {
            out[at] = backup;
        }
    }
    return out;
}
