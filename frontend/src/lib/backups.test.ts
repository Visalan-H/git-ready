import { describe, expect, test } from 'bun:test';
import { backupDate, backupTitle, commitsGoingBack, dedupeBackups, groupBackups } from './backups';
import type { Backup } from './github';

describe('backupDate', () => {
    const now = new Date(2026, 10, 29, 20, 0);

    test('says today for the same day', () => {
        expect(backupDate(new Date(2026, 10, 29, 14, 20).getTime(), now)).toBe('today, 14:20');
    });

    test('names the day and month otherwise', () => {
        expect(backupDate(new Date(2026, 10, 25, 18, 2).getTime(), now)).toBe('25 Nov, 18:02');
    });

    test('handles a missing timestamp', () => {
        expect(backupDate(null, now)).toBe('Unknown date');
    });
});

describe('backupTitle', () => {
    test('a push backup', () => {
        expect(backupTitle({ ref: 'refs/backup/main-1717500000000', kind: 'push' })).toBe('Before your push');
    });

    test('a restore backup', () => {
        expect(backupTitle({ ref: 'refs/backup/main-1717500000000-restore', kind: 'restore' })).toBe('Before a restore');
    });

    test('the kind wins over the name', () => {
        expect(backupTitle({ ref: 'refs/backup/restore-fix-1717500000000', kind: 'push' })).toBe('Before your push');
        expect(backupTitle({ ref: 'refs/backup/main-1717500000000', kind: 'restore' })).toBe('Before a restore');
    });

    test('without a kind, only the restore suffix counts', () => {
        expect(backupTitle({ ref: 'refs/backup/main-1717500000000-restore' })).toBe('Before a restore');
        expect(backupTitle({ ref: 'refs/backup/x-restore-1717500000000' })).toBe('Before your push');
    });
});

describe('groupBackups', () => {
    const make = (branch: string, at: number): Backup => ({
        ref: `refs/backup/${branch}-${at}`,
        sha: String(at),
        branch,
        kind: 'push',
        createdAt: at,
    });

    test('puts the current branch first and keeps the order within a group', () => {
        const list = [make('dev', 4), make('main', 3), make('dev', 2), make('main', 1)];
        const groups = groupBackups(list, 'main');
        expect(groups.map((g) => g.branch)).toEqual(['main', 'dev']);
        expect(groups[0].backups.map((b) => b.createdAt)).toEqual([3, 1]);
        expect(groups[1].backups.map((b) => b.createdAt)).toEqual([4, 2]);
    });

    test('has no current group when the current branch has no backups', () => {
        expect(groupBackups([make('dev', 1)], 'main').map((g) => g.branch)).toEqual(['dev']);
    });

    test('is empty for no backups', () => {
        expect(groupBackups([], 'main')).toEqual([]);
    });
});

describe('commitsGoingBack', () => {
    const history = ['d4aaaaa', 'c3aaaaa', 'b2aaaaa', 'a1aaaaa'];

    test('counts the commits newer than the backup tip', () => {
        expect(commitsGoingBack(history, 'b2aaaaa')).toBe(2);
    });

    test('is 0 when the backup is the live tip', () => {
        expect(commitsGoingBack(history, 'd4aaaaa')).toBe(0);
    });

    test('is null when the backup tip is not in the loaded history', () => {
        expect(commitsGoingBack(history, 'zzzzzzz')).toBeNull();
    });
});

describe('dedupeBackups', () => {
    const make = (ref: string, sha: string, kind: Backup['kind'], createdAt: number, branch = 'main'): Backup => ({
        ref,
        sha,
        branch,
        kind,
        createdAt,
    });

    test('keeps the newest backup when a restore and a push share a sha', () => {
        const list = [make('a', 's1', 'push', 1), make('b', 's1', 'restore', 2), make('c', 's2', 'push', 3)];
        expect(dedupeBackups(list).map((b) => b.ref)).toEqual(['b', 'c']);
    });

    test('carries every ref of a merged row', () => {
        const list = [make('a', 's1', 'push', 1), make('b', 's1', 'restore', 2), make('c', 's1', 'push', 0)];
        const [row] = dedupeBackups(list);
        expect(row.ref).toBe('b');
        expect(row.refs).toEqual(['a', 'b', 'c']);
    });

    test('keeps the same sha on different branches', () => {
        const list = [make('a', 's1', 'push', 1), make('b', 's1', 'push', 2, 'dev')];
        expect(dedupeBackups(list)).toHaveLength(2);
    });
});

