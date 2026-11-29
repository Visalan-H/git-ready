export const HOLD_MS = 1000;

export function holdProgress(elapsedMs: number, durationMs = HOLD_MS): number {
    if (elapsedMs <= 0) return 0;
    return Math.min(elapsedMs / durationMs, 1);
}

export function holdShown(progress: number, reducedMotion: boolean): number {
    if (!reducedMotion) return progress;
    return progress >= 1 ? 1 : 0;
}
