const crypto = require('crypto');

// Long enough that a browser reconnecting after a dropped stream still finds the
// outcome, short enough that finished jobs stop holding a token in memory.
const RETENTION_MS = 10 * 60 * 1000;
const SWEEP_MS = 60 * 1000;

const jobs = new Map();

function create() {
    const job = {
        id: crypto.randomUUID(),
        // EventSource cannot set headers, so this rides in the query string.
        token: crypto.randomBytes(32).toString('hex'),
        status: 'running',
        events: [],
        subscribers: new Set(),
        finishedAt: null,
    };

    jobs.set(job.id, job);
    return job;
}

function get(id) {
    return jobs.get(id);
}

function publish(job, type, data = {}) {
    const event = { type, ...data, at: Date.now() };

    job.events.push(event);
    job.subscribers.forEach((write) => write(event));
}

/** Terminal. `status` is one of done | failed | lease-rejected | noop. */
function finish(job, status, data = {}) {
    publish(job, status, data);

    job.status = status;
    job.finishedAt = Date.now();

    job.subscribers.forEach((write) => write(null));
    job.subscribers.clear();
}

/**
 * Replay what already happened, then attach for the rest. The replay matters: the
 * browser subscribes after the job has started, so a fast clone would otherwise
 * finish before anyone was listening.
 *
 * `write` receives each event, then null when the job is over.
 */
function subscribe(job, write) {
    job.events.forEach(write);

    if (job.finishedAt) {
        write(null);
        return () => {};
    }

    job.subscribers.add(write);
    return () => job.subscribers.delete(write);
}

setInterval(() => {
    const cutoff = Date.now() - RETENTION_MS;

    jobs.forEach((job, id) => {
        if (job.finishedAt && job.finishedAt < cutoff) {
            // Download jobs leave a bundle on disk; a job may register a cleanup to run
            // when it leaves memory so the artifact does not outlive the token to fetch it.
            job.cleanup?.();
            jobs.delete(id);
        }
    });
}, SWEEP_MS).unref();

module.exports = { create, get, publish, finish, subscribe };
