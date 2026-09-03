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
async function dispatchRewrite(storedToken, { owner, repo, branch, sizeKb, edits }) {
    const { data } = await client().post('/jobs', {
        owner,
        repo,
        branch,
        sizeKb,
        edits,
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

module.exports = { dispatchRewrite, streamUrl };
