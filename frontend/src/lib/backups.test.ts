import { describe, expect, test } from 'bun:test';
import { backupDate, backupTitle, commitsGoingBack } from './backups';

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
        expect(backupTitle('refs/backup/main-1717500000000')).toBe('Before your push');
    });

    test('a restore backup is named by the ref', () => {
        expect(backupTitle('refs/backup/restore/main-1717500000000')).toBe('Before a restore');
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
