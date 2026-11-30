// The download disk budget: one copy per download, oldest-first eviction, and the
// bundle served out of the zip. Zips are built by hand so no zip binary is needed.

process.env.WORKER_SHARED_SECRET = 'test-shared-secret';
process.env.FRONTEND_URL = 'http://app.test';

const { test, expect, beforeAll, afterAll, afterEach, setDefaultTimeout } = require('bun:test');

setDefaultTimeout(30000);

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('../src/server');
const jobs = require('../src/jobs');
const { ARTIFACT_ROOT, artifactBytes, removeArtifacts, sweepArtifacts, openZipEntry, packageBranch } = require('../src/git');

let server;
let base;
const scratch = [];

beforeAll(async () => {
    await new Promise((resolve) => {
        server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => server.close());

afterEach(async () => {
    delete process.env.GIT_MAX_ARTIFACT_BYTES;
    await sweepArtifacts();
    scratch.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
});

// A zip of stored entries, as `zip -0 -j` writes them: sizes in the local header.
function storedZip(entries) {
    const parts = entries.map(([name, data]) => {
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50, 0);
        header.writeUInt16LE(20, 4);
        header.writeUInt32LE(data.length, 18);
        header.writeUInt32LE(data.length, 22);
        header.writeUInt16LE(Buffer.byteLength(name), 26);
        return Buffer.concat([header, Buffer.from(name), data]);
    });
    return Buffer.concat(parts);
}

// A finished download job whose zip holds `bytes` of data, registered like run.js does.
function downloadJob(bytes, finishedAt) {
    const job = jobs.create();
    const dir = path.join(ARTIFACT_ROOT, job.id);

    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'rewritten.zip'), storedZip([['rewritten.bundle', Buffer.alloc(bytes, 1)]]));
    job.artifactDir = dir;
    job.cleanup = () => removeArtifacts(job.id);
    jobs.finish(job, 'done', { output: 'download' });
    job.finishedAt = finishedAt;
    return job;
}

test('both download buttons work with only the zip on disk', async () => {
    const bundle = crypto.randomBytes(5000);
    const job = jobs.create();
    const dir = path.join(ARTIFACT_ROOT, job.id);

    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
        path.join(dir, 'rewritten.zip'),
        storedZip([
            ['rewritten.bundle', bundle],
            ['README.txt', Buffer.from('read me')],
            ['sign.sh', Buffer.from('echo hi')],
        ]),
    );
    job.artifactDir = dir;
    job.cleanup = () => removeArtifacts(job.id);
    jobs.finish(job, 'done', { output: 'download' });

    const asBundle = await fetch(`${base}/jobs/${job.id}/artifact?token=${job.token}&format=bundle`);
    expect(asBundle.status).toBe(200);
    expect(asBundle.headers.get('content-disposition')).toContain('rewritten.bundle');
    expect(Buffer.from(await asBundle.arrayBuffer()).equals(bundle)).toBe(true);

    const asZip = await fetch(`${base}/jobs/${job.id}/artifact?token=${job.token}`);
    expect(asZip.status).toBe(200);
    expect(asZip.headers.get('content-disposition')).toContain('rewritten.zip');
    expect((await asZip.arrayBuffer()).byteLength).toBe(fs.statSync(path.join(dir, 'rewritten.zip')).size);

    expect(await openZipEntry(path.join(dir, 'rewritten.zip'), 'missing')).toBeNull();
});

test('over budget, the oldest download is expired first and its link is gone', async () => {
    process.env.GIT_MAX_ARTIFACT_BYTES = '2500';

    const oldest = downloadJob(1000, Date.now() - 3000);
    const middle = downloadJob(1000, Date.now() - 2000);

    await jobs.enforceArtifactBudget(1000);

    expect(jobs.get(oldest.id)).toBeUndefined();
    expect(fs.existsSync(oldest.artifactDir)).toBe(false);
    expect(jobs.get(middle.id)).toBe(middle);
    expect(fs.existsSync(middle.artifactDir)).toBe(true);
    expect(await artifactBytes()).toBeLessThanOrEqual(2500 - 1000);

    const page = await fetch(`${base}/jobs/${oldest.id}/artifact?token=${oldest.token}`, {
        headers: { Accept: 'text/html' },
    });
    expect(page.status).toBe(410);
});

test('a download that already fits evicts nothing', async () => {
    process.env.GIT_MAX_ARTIFACT_BYTES = '100000';

    const job = downloadJob(1000, Date.now() - 1000);
    await jobs.enforceArtifactBudget(1000);

    expect(jobs.get(job.id)).toBe(job);
});

test('a single download larger than the whole budget fails with a plain message', async () => {
    process.env.GIT_MAX_ARTIFACT_BYTES = '100';

    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-big-'));
    scratch.push(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });

    git('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(repo, 'big.bin'), crypto.randomBytes(20000));
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'big');
    const head = git('rev-parse', 'HEAD').trim();
    const jobId = crypto.randomUUID();

    await expect(packageBranch({ dir: repo, branch: 'main', newHead: head, jobId })).rejects.toThrow(
        /MB limit for a download/,
    );
    expect(fs.existsSync(path.join(ARTIFACT_ROOT, jobId))).toBe(false);
});

test('a download that still does not fit after eviction is refused, not written', async () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-full-'));
    scratch.push(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });

    git('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(repo, 'big.bin'), crypto.randomBytes(20000));
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'big');
    const head = git('rev-parse', 'HEAD').trim();
    const jobId = crypto.randomUUID();
    // Fits on its own, but not twice, and nothing can be evicted.
    process.env.GIT_MAX_ARTIFACT_BYTES = '30000';

    await expect(
        packageBranch({ dir: repo, branch: 'main', newHead: head, jobId, makeRoom: async () => {} }),
    ).rejects.toThrow(/busy with other downloads/);
    expect(fs.existsSync(path.join(ARTIFACT_ROOT, jobId))).toBe(false);
});
