import { useEffect, useRef, useState } from 'react';
import { isTerminal, type JobEvent } from '../lib/jobs';
import { emptyTimeline, trackJob, type Timeline } from '../lib/steps';

/** Stamps each job event as it arrives, so the step list can show how long every step took. */
export function useJobTimeline(event: JobEvent | null): Timeline {
    const [timeline, setTimeline] = useState<Timeline>(emptyTimeline);
    const previous = useRef<JobEvent | null>(null);

    useEffect(() => {
        const before = previous.current;
        previous.current = event;
        const fresh = !before || isTerminal(before);

        const now = Date.now();
        setTimeline((current) => (event ? trackJob(fresh ? emptyTimeline : current, event, now) : emptyTimeline));
    }, [event]);

    return timeline;
}

/** The clock, ticking each second while a job runs. */
export function useNow(active: boolean): number {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!active) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [active]);

    return now;
}
