import { useEffect, useState } from 'react';
import { fetchMergedPulls, type MergedPulls } from '../lib/github';

export type MergedCheck =
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'failed' }
    | { status: 'done'; pulls: MergedPulls };

/**
 * Asks, once per distinct rewrite scope, which of its commits already belong to a
 * merged pull request. Runs only while `enabled` (a review or confirm dialog is open),
 * so staging edits never costs a GitHub call per keystroke.
 */
export function useMergedPulls(fullName: string, shas: string[], enabled: boolean): MergedCheck {
    const key = shas.join(',');
    const [settled, setSettled] = useState<{ key: string; check: MergedCheck } | null>(null);
    const settledKey = settled?.key;

    useEffect(() => {
        if (!enabled || !key || settledKey === key) return;

        let cancelled = false;

        fetchMergedPulls(fullName, key.split(','))
            .then((pulls) => {
                if (!cancelled) setSettled({ key, check: { status: 'done', pulls } });
            })
            .catch(() => {
                if (!cancelled) setSettled({ key, check: { status: 'failed' } });
            });

        return () => {
            cancelled = true;
        };
    }, [enabled, key, fullName, settledKey]);

    if (!key) return { status: 'done', pulls: {} };
    if (settledKey === key) return settled!.check;
    return enabled ? { status: 'loading' } : { status: 'idle' };
}
