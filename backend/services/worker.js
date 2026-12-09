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

// Decrypts here so the plain token never reaches a controller.
async function dispatchRewrite(
    storedToken,
    { owner, repo, branch, sizeKb, edits, output, refreshContributors, expectedHead, userId },
) {
    const { data } = await client().post('/jobs', {
        owner,
        repo,
        branch,
        sizeKb,
        edits,
        output,
        refreshContributors,
        expectedHead,
        userId: String(userId),
        token: decrypt(storedToken),
    });

    return data;
}


async function listBackups(storedToken, { owner, repo }) {
    const { data } = await client().post('/backups', {
        owner,
        repo,
        token: decrypt(storedToken),
    });

    return data.backups;
}

async function dispatchRestore(storedToken, { owner, repo, branch, sizeKb, backupRef, userId }) {
    const { data } = await client().post('/restores', {
        owner,
        repo,
        branch,
        sizeKb,
        backupRef,
        userId: String(userId),
        token: decrypt(storedToken),
    });

    return data;
}

// EventSource cannot set headers, so the job token goes in the query string.
function streamUrl({ jobId, jobToken }) {
    return `${process.env.WORKER_URL}/jobs/${jobId}/events?token=${encodeURIComponent(jobToken)}`;
}

function artifactUrl({ jobId, jobToken }, format) {
    const token = encodeURIComponent(jobToken);
    return `${process.env.WORKER_URL}/jobs/${jobId}/artifact?format=${format}&token=${token}`;
}

module.exports = { dispatchRewrite, listBackups, dispatchRestore, streamUrl, artifactUrl };
