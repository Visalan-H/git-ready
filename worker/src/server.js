const loadEnv = require('../env');

// First, and before any require that reads process.env.
loadEnv();

const crypto = require('crypto');
const path = require('path');
const { existsSync, createReadStream } = require('fs');
const express = require('express');
const cors = require('cors');
const { z } = require('zod');

const {
    assertGitAvailable,
    sweepWorkRoot,
    sweepArtifacts,
    openZipEntry,
    validateTarget,
    overSizeBudget,
    listBackups,
    BusyError,
    MAX_CONCURRENT_JOBS,
} = require('./git');
const jobs = require('./jobs');
const { runRewrite, runRestore } = require('./run');
const { restorePendingRenames } = require('./contributors');

const app = express();

app.disable('x-powered-by');
app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
});
const PORT = process.env.PORT || 8080;
const HEARTBEAT_MS = 25 * 1000;
// Read per request so a test can change it.
const maxQueuedJobs = () => Number(process.env.GIT_MAX_QUEUED_JOBS || 6);

// Jobs running or queued, and the users who own them. Tests swap the drivers.
const drivers = { rewrite: runRewrite, restore: runRestore };
const busyUsers = new Set();
let inFlight = 0;

// Mounted per route after the secret check, so an anonymous caller cannot make the
// worker parse a 2 MB body.
const json = express.json({ limit: '2mb' });

function safeEqual(presented, expected) {
    const a = Buffer.from(String(presented ?? ''));
    const b = Buffer.from(String(expected ?? ''));

    // timingSafeEqual throws on a length mismatch, and a secret's length is not the
    // secret, so short-circuiting on it leaks nothing worth having.
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function requireSharedSecret(req, res, next) {
    const header = req.get('authorization') ?? '';
    const presented = header.startsWith('Bearer ') ? header.slice(7) : '';

    if (!safeEqual(presented, process.env.WORKER_SHARED_SECRET)) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    next();
}

const edit = z.object({
    // Checked on the first line but kept as sent, so a body and trailing newline survive.
    // An empty first line would make git show the body's first line as the subject.
    message: z
        .string()
        .refine((value) => value.split('\n')[0].trim().length > 0, 'message must have a subject line')
        .optional(),
    authorName: z.string().optional(),
    authorEmail: z
        .string()
        .regex(/^[^\s<>@]+@[^\s<>@]+$/, 'not a plausible email')
        .optional(),
    authorDate: z.string().optional(),
    committerDate: z.string().optional(),
    squash: z.boolean().optional(),
});

const target = {
    owner: z.string(),
    repo: z.string(),
    branch: z.string(),
    sizeKb: z.number().nonnegative(),
    token: z.string().min(1),
    // GitHub's numeric id. Absent from older backends, which skip the per-user limit.
    userId: z.string().regex(/^\d{1,20}$/).optional(),
};

// git.js checks again. Checking here turns a bad target into a 400 before a job id.
const checkTarget = (spec, ctx) => {
    try {
        validateTarget(spec);
    } catch (err) {
        ctx.addIssue({ code: 'custom', message: err.message });
    }
};

const jobSpec = z
    .object({
        ...target,
        // Keyed by SHA. The worker reads the commits from the clone, not the payload.
        edits: z.record(z.string(), edit).refine((value) => Object.keys(value).length > 0, {
            message: 'edits must not be empty',
        }),
        // download builds files and never touches the remote. Absent means push.
        output: z.enum(['push', 'download']).optional(),
        // Rename the branch away and back after the push, so GitHub rebuilds the
        // contributors list. The API sets it only for a push to the default branch.
        refreshContributors: z.boolean().optional(),
        // The branch tip the plan was made against. A different tip fails the job as branch-moved.
        expectedHead: z.string().regex(/^[0-9a-f]{40}$/).optional(),
    })
    .superRefine(checkTarget);

const restoreSpec = z
    .object({
        ...target,
        // Only ever a ref this worker wrote. Anything else is not a restore point,
        // and the pattern is what keeps an arbitrary ref out of the push refspec.
        backupRef: z.string().regex(/^refs\/backup\/[A-Za-z0-9][A-Za-z0-9._/-]*$/, {
            message: 'not a restore point ref',
        }),
    })
    .superRefine(checkTarget);

function busy(res, retryAfter) {
    res.set('Retry-After', retryAfter);
    return res.status(503).json({ error: 'Busy, try again in a few seconds' });
}

function accept(spec, driver, res) {
    // Not a 400: the payload is fine, the repo is too big. The API shows this message.
    const tooLarge = overSizeBudget(spec.sizeKb);

    if (tooLarge) return res.status(413).json({ error: tooLarge });

    if (spec.userId && busyUsers.has(spec.userId)) {
        return res.status(429).json({ error: 'You already have a job running. Wait for it to finish.' });
    }

    if (inFlight - MAX_CONCURRENT_JOBS >= maxQueuedJobs()) return busy(res, '30');

    const job = jobs.create();

    inFlight++;
    if (spec.userId) busyUsers.add(spec.userId);

    // Not awaited: the response carries a job id, progress goes out over the event
    // stream, and the drivers never reject. The finally frees the slots however it ends.
    Promise.resolve(drivers[driver](job, spec)).finally(() => {
        inFlight--;
        if (spec.userId) busyUsers.delete(spec.userId);
    });

    res.status(202).json({ jobId: job.id, jobToken: job.token });
}

function badRequest(res, error) {
    const problems = error.issues.map((issue) =>
        [issue.path.join('.'), issue.message].filter(Boolean).join(': '),
    );

    return res.status(400).json({ error: 'Invalid job', problems });
}

app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
});

app.post('/jobs', requireSharedSecret, json, (req, res) => {
    const parsed = jobSpec.safeParse(req.body);

    if (!parsed.success) return badRequest(res, parsed.error);

    accept(parsed.data, 'rewrite', res);
});

// Listing needs no clone and no disk, so it answers inline rather than as a job.
app.post('/backups', requireSharedSecret, json, async (req, res) => {
    const parsed = z
        .object({ owner: z.string(), repo: z.string(), token: z.string().min(1) })
        .safeParse(req.body);

    if (!parsed.success) return badRequest(res, parsed.error);

    try {
        res.json({ backups: await listBackups(parsed.data) });
    } catch (err) {
        if (err instanceof BusyError) {
            return busy(res, '5');
        }

        console.error('Failed to list restore points:', err.message);
        res.status(502).json({ error: 'Could not read restore points' });
    }
});

// A restore is a force push, so it runs as a job like a rewrite.
app.post('/restores', requireSharedSecret, json, (req, res) => {
    const parsed = restoreSpec.safeParse(req.body);

    if (!parsed.success) return badRequest(res, parsed.error);

    accept(parsed.data, 'restore', res);
});

app.get('/jobs/:id', requireSharedSecret, (req, res) => {
    const job = jobs.get(req.params.id);

    if (!job) return res.status(404).json({ error: 'No such job' });

    res.json({ jobId: job.id, status: job.status, events: job.events });
});

// The one browser-facing route, so the only one that needs CORS.
app.get('/jobs/:id/events', cors({ origin: process.env.FRONTEND_URL }), (req, res) => {
    const job = jobs.get(req.params.id);

    // 404 rather than 401: a wrong guess should not confirm the job exists.
    if (!job || !safeEqual(req.query.token, job.token)) {
        return res.status(404).json({ error: 'No such job' });
    }

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        // Caddy sets flush_interval -1, but this is the header every other proxy
        // reads, and one buffering hop turns a live stream into a single blob.
        'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();

    // Started before subscribing: an already-finished job ends the response during
    // subscribe, and a heartbeat created after that would tick against a closed one.
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

    const write = (event) => {
        if (!event) {
            clearInterval(heartbeat);
            return res.end();
        }

        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };

    const unsubscribe = jobs.subscribe(job, write);

    res.on('close', () => {
        clearInterval(heartbeat);
        unsubscribe();
    });
});

const EXPIRED_PAGE = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Download expired</title>
<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem">
<h1>This download has expired.</h1>
<p>Go back to GitReady and run the download again.</p>`;

// The browser fetches a finished download here, with the same query token and CORS
// as the event stream. A wrong token is a 404. A swept job is gone, so a browser
// navigation gets a readable 410 and an API call keeps the JSON 404.
app.get('/jobs/:id/artifact', cors({ origin: process.env.FRONTEND_URL }), async (req, res) => {
    const job = jobs.get(req.params.id);

    // An unknown id and a wrong token answer alike, so a guess learns nothing.
    if (!job || !safeEqual(req.query.token, job.token)) {
        if (/text\/html/.test(req.get('accept') ?? '')) {
            return res.status(410).type('html').send(EXPIRED_PAGE);
        }
        return res.status(404).json({ error: 'No such job' });
    }

    const format = req.query.format === 'bundle' ? 'bundle' : 'zip';
    const zip = job.artifactDir && path.join(job.artifactDir, 'rewritten.zip');

    if (!zip || !existsSync(zip)) {
        return res.status(404).json({ error: 'No artifact for this job' });
    }

    if (format === 'zip') return res.download(zip, 'rewritten.zip');

    // Only the zip is kept on disk, so the bundle streams out of it.
    try {
        const entry = await openZipEntry(zip, 'rewritten.bundle');

        if (!entry) return res.status(404).json({ error: 'No artifact for this job' });

        res.set({
            'Content-Type': 'application/octet-stream',
            'Content-Length': entry.size,
            'Content-Disposition': 'attachment; filename="rewritten.bundle"',
        });
        createReadStream(zip, { start: entry.start, end: entry.end })
            .on('error', () => res.destroy())
            .pipe(res);
    } catch {
        res.status(404).json({ error: 'No artifact for this job' });
    }
});

// Express's default handler sends a stack trace with paths and versions.
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err.message);

    if (res.headersSent) return next(err);

    // A body that is not JSON arrives here from express.json marked 400. That is the
    // caller's mistake, so it stays a 400 rather than reading as a worker crash.
    if (err.status >= 400 && err.status < 500) {
        return res.status(err.status).json({ error: 'Bad request' });
    }

    res.status(500).json({ error: 'Internal server error' });
});

async function start() {
    const version = await assertGitAvailable();
    // Anything under the work root or artifact root at boot is debris from a crash.
    await sweepWorkRoot();
    await sweepArtifacts();

    app.listen(PORT, () => {
        console.log(`${version} · worker running on http://localhost:${PORT}`);
    });
}

// Tests require this file for the app alone, so only a direct run starts the server.
// A direct run must export nothing: newer Bun passes an entry file's exported object
// to Bun.serve, which throws on { app } and kills the worker at boot.
if (require.main === module) {
    // A refresh mid-flight has renamed a default branch away. Put it back before exiting.
    for (const signal of ['SIGTERM', 'SIGINT']) {
        process.once(signal, () => restorePendingRenames().finally(() => process.exit(0)));
    }

    start().catch((err) => {
        console.error('Startup failed:', err.message);
        process.exit(1);
    });
} else {
    module.exports = { app, drivers };
}
