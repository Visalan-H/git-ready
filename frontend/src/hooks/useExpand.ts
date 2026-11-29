import { useEffect, useState } from 'react';

/**
 * Drives the `.expand` height reveal. `mounted` keeps the content in the tree while it
 * collapses; `show` goes true one frame after mount so the grid transition has a closed
 * state to start from.
 */
export function useExpand(open: boolean, exitMs = 280) {
    const [mounted, setMounted] = useState(open);
    const [entered, setEntered] = useState(open);

    if (open && !mounted) setMounted(true);
    if (!open && entered) setEntered(false);

    useEffect(() => {
        if (open) {
            const frame = requestAnimationFrame(() => setEntered(true));
            return () => cancelAnimationFrame(frame);
        }
        const timer = setTimeout(() => setMounted(false), exitMs);
        return () => clearTimeout(timer);
    }, [open, exitMs]);

    return { mounted: mounted || open, show: open && entered };
}
