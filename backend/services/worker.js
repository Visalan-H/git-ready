const axios = require('axios');
const { decrypt } = require('./crypto');

const TIMEOUT_MS = 10 * 1000;

function client() {
    return axios.create({
        baseURL: process.env.WORKER_URL,
        timeout: TIMEOUT_MS,
        headers: { Authorization: `Bearer ${process.env.WORKER_SHARED_SECRET}` },
    });
}

/**
 * Decrypts here rather than in the controller so the plaintext token never widens
 * past this module, as revokeStoredToken does in services/github.js.
 *
 * @returns { jobId, jobToken }
 */
async function dispatchRewrite(
    storedToken,
    { owner, repo, branch, sizeKb, edits, output, refreshContributors },
) {
    const { data } = await client().post('/jobs', {
        owner,
        repo,
        branch,
        sizeKb,
        edits,
        output,
        refreshContributors,
        token: decrypt(storedToken),
    });

    return data;
}


/**
 * The restore points on a repository, newest first. No clone happens for this: the
 * worker answers it with one ls-remote, which is why it is a plain response rather
 * than a job with a stream.
 */
async function listBackups(storedToken, { owner, repo }) {
    const { data } = await client().post('/backups', {
        owner,
        repo,
        token: decrypt(storedToken),
    });

    return data.backups;
}

/**
 * Roll a branch back to one of those points. Same shape as dispatchRewrite, and the
 * browser watches it on the same kind of stream.
 *
 * @returns { jobId, jobToken }
 */
async function dispatchRestore(storedToken, { owner, repo, branch, sizeKb, backupRef }) {
    const { data } = await client().post('/restores', {
        owner,
        repo,
        branch,
        sizeKb,
        backupRef,
        token: decrypt(storedToken),
    });

    return data;
}

/**
 * EventSource cannot set headers, so the job token rides in the query string. It is
 * opaque and expires with the job, but it is still a bearer value in a URL — which
 * is why the worker's Caddy config keeps access logging off.
 */
function streamUrl({ jobId, jobToken }) {
    return `${process.env.WORKER_URL}/jobs/${jobId}/events?token=${encodeURIComponent(jobToken)}`;
}

/**
 * Where the browser fetches a download-mode job's file once it finishes. Same job token
 * as the stream, same reasoning about it riding in the query string.
 */
function artifactUrl({ jobId, jobToken }, format) {
    const token = encodeURIComponent(jobToken);
    return `${process.env.WORKER_URL}/jobs/${jobId}/artifact?format=${format}&token=${token}`;
}

module.exports = { dispatchRewrite, listBackups, dispatchRestore, streamUrl, artifactUrl };
