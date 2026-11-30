const crypto = require('crypto');
const { artifactBytes, maxArtifactBytes } = require('./git');

// Long enough that a browser reconnecting after a dropped stream still finds the
// outcome, short enough that finished jobs stop holding a token in memory.
const RETENTION_MS = 10 * 60 * 1000;
// A download's files stay on disk this long, so a user can come back to the button.
const ARTIFACT_RETENTION_MS = 60 * 60 * 1000;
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

// `status` is one of done | failed | lease-rejected | noop.
function finish(job, status, data = {}) {
    publish(job, status, data);

    job.status = status;
    job.finishedAt = Date.now();

    job.subscribers.forEach((write) => write(null));
    job.subscribers.clear();
}

// Replays past events first, because the browser subscribes after the job starts.
// `write` gets each event, then null when the job is over.
function subscribe(job, write) {
    job.events.forEach(write);

    if (job.finishedAt) {
        write(null);
        return () => {};
    }

    job.subscribers.add(write);
    return () => job.subscribers.delete(write);
}

// Expires a finished download early, the same way the hourly sweep does, so its link
// shows the expired page.
async function expire(id, job) {
    jobs.delete(id);
    await job.cleanup?.();
}

// Evicts the oldest finished downloads until `extraBytes` more fit in the budget.
async function enforceArtifactBudget(extraBytes = 0) {
    const budget = maxArtifactBytes();

    while ((await artifactBytes()) + extraBytes > budget) {
        let oldest = null;

        jobs.forEach((job, id) => {
            if (!job.cleanup || !job.finishedAt) return;
            if (!oldest || job.finishedAt < oldest.job.finishedAt) oldest = { id, job };
        });

        if (!oldest) return;
        await expire(oldest.id, oldest.job);
    }
}

setInterval(() => {
    const now = Date.now();

    jobs.forEach((job, id) => {
        const keepMs = job.cleanup ? ARTIFACT_RETENTION_MS : RETENTION_MS;

        if (job.finishedAt && job.finishedAt < now - keepMs) {
            // Removes a download's files when the job leaves memory.
            job.cleanup?.();
            jobs.delete(id);
        }
    });

    enforceArtifactBudget().catch((err) => console.error('Artifact budget sweep failed:', err.message));
}, SWEEP_MS).unref();

module.exports = { ARTIFACT_RETENTION_MS, enforceArtifactBudget, create, get, publish, finish, subscribe };
