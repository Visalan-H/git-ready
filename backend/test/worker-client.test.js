const { load } = require('./helpers');
const { test, expect } = require('bun:test');
const { encrypt } = require('../services/crypto');

const stored = encrypt('gho_plain_token');

/** services/worker.js with axios swapped for a fake that records every POST. */
function workerClient(reply) {
    const posts = [];
    const axios = {
        create: (config) => ({
            post: async (url, body) => {
                posts.push({ url, body, config });
                return { data: reply };
            },
        }),
    };
    return { client: load('../services/worker', { axios }), posts };
}

test('a rewrite goes to /jobs with the decrypted token and the shared secret', async () => {
    const { client, posts } = workerClient({ jobId: 'j1', jobToken: 't1' });
    const edits = { abc: { message: 'feat: x' } };

    const job = await client.dispatchRewrite(stored, {
        owner: 'me',
        repo: 'app',
        branch: 'main',
        sizeKb: 10,
        edits,
        output: 'push',
        refreshContributors: true,
        userId: '4242',
    });

    expect(job).toEqual({ jobId: 'j1', jobToken: 't1' });
    expect(posts[0].url).toBe('/jobs');
    expect(posts[0].body).toEqual({
        owner: 'me',
        repo: 'app',
        branch: 'main',
        sizeKb: 10,
        edits,
        output: 'push',
        refreshContributors: true,
        userId: '4242',
        token: 'gho_plain_token',
    });
    expect(posts[0].config.baseURL).toBe('http://worker.test');
    expect(posts[0].config.headers.Authorization).toBe('Bearer test-shared-secret');
});

test('a restore goes to /restores with the backup ref', async () => {
    const { client, posts } = workerClient({ jobId: 'j2', jobToken: 't2' });

    await client.dispatchRestore(stored, {
        owner: 'me',
        repo: 'app',
        branch: 'main',
        sizeKb: 10,
        backupRef: 'refs/backup/main-1',
    });

    expect(posts[0].url).toBe('/restores');
    expect(posts[0].body.backupRef).toBe('refs/backup/main-1');
    expect(posts[0].body.token).toBe('gho_plain_token');
});

test('listing restore points unwraps the backups array', async () => {
    const backups = [{ ref: 'refs/backup/main-1', sha: 'a'.repeat(40) }];
    const { client, posts } = workerClient({ backups });

    expect(await client.listBackups(stored, { owner: 'me', repo: 'app' })).toEqual(backups);
    expect(posts[0].url).toBe('/backups');
});

test('stream and artifact URLs escape the job token', () => {
    const { client } = workerClient({});
    const job = { jobId: 'j1', jobToken: 'a+b/c=' };

    expect(client.streamUrl(job)).toBe('http://worker.test/jobs/j1/events?token=a%2Bb%2Fc%3D');
    expect(client.artifactUrl(job, 'zip')).toBe(
        'http://worker.test/jobs/j1/artifact?format=zip&token=a%2Bb%2Fc%3D',
    );
});

test('rewrite and restore bodies carry the GitHub id as a string', async () => {
    const { client, posts } = workerClient({ jobId: 'j1', jobToken: 't1' });

    await client.dispatchRewrite(stored, { owner: 'me', repo: 'app', branch: 'main', sizeKb: 1, edits: {}, output: 'push', userId: 4242 });
    await client.dispatchRestore(stored, { owner: 'me', repo: 'app', branch: 'main', sizeKb: 1, backupRef: 'refs/backup/main-1', userId: '4242' });

    expect(posts[0].body.userId).toBe('4242');
    expect(posts[1].body.userId).toBe('4242');
});
