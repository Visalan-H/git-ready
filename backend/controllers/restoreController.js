const { getRepo, isBranchProtected, deleteBackupRef } = require('../services/github');
const { listBackups, dispatchRestore, streamUrl } = require('../services/worker');
const { githubFailure, workerFailure, PROTECTED_BRANCH } = require('../utils/upstream');

// The same shape the worker accepts. The dot-dot check keeps a ref from climbing out of
// refs/backup/ once it becomes part of a GitHub URL.
const BACKUP_REF = /^refs\/backup\/[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/**
 * Every restore point the worker has ever cut for this repository.
 *
 * Cheap enough to answer inline: the worker reads them with ls-remote, so nothing is
 * cloned and nothing touches disk.
 */
async function getBackups(req, res) {
    const { owner, repo } = req.params;

    try {
        res.json(await listBackups(req.user.accessToken, { owner, repo }));
    } catch (err) {
        console.error('Failed to list restore points:', err.message);
        workerFailure(err, res, 'Could not read restore points');
    }
}

/**
 * Roll a branch back to a restore point.
 *
 * This is a force-push, so it goes through the worker exactly as a rewrite does:
 * 202 with a stream URL, and the branch tip is leased against the clone so a stale
 * restore point list cannot silently clobber work pushed since.
 */
async function startRestore(req, res) {
    const { owner, repo } = req.params;
    const { branch, backupRef } = req.body ?? {};

    if (!backupRef) {
        return res.status(400).json({ error: 'backupRef is required' });
    }

    let meta;

    try {
        meta = await getRepo(req.user.accessToken, owner, repo);
    } catch (err) {
        console.error('Failed to read the repository:', err.message);
        return githubFailure(err, res);
    }

    // PRD 4.4: owned repos only. Force-pushing a repo the user only collaborates on
    // rewrites history other people have already pulled. Ids, not logins: a login can
    // be renamed while a session is open, and later taken by someone else.
    if (String(meta.ownerId) !== req.user.githubId) {
        return res.status(403).json({ error: 'GitReady only rewrites repositories you own' });
    }

    const target = branch || meta.default_branch;

    try {
        if (await isBranchProtected(req.user.accessToken, owner, repo, target)) {
            return res.status(409).json({ error: PROTECTED_BRANCH });
        }
    } catch (err) {
        console.error('Failed to read the branch protection:', err.message);
    }

    let job;

    try {
        job = await dispatchRestore(req.user.accessToken, {
            owner,
            repo,
            branch: target,
            sizeKb: meta.sizeKb,
            backupRef,
        });
    } catch (err) {
        console.error('Failed to start restore:', err.message);
        return workerFailure(err, res, 'Could not start the restore');
    }

    res.status(202).json({ jobId: job.jobId, streamUrl: streamUrl(job) });
}

/**
 * Delete one restore point. The ref lives on GitHub, so this is a plain REST call and
 * never touches the worker.
 */
async function deleteBackup(req, res) {
    const { owner, repo } = req.params;
    const { backupRef } = req.body ?? {};

    if (typeof backupRef !== 'string' || !BACKUP_REF.test(backupRef) || backupRef.includes('..')) {
        return res.status(400).json({ error: 'backupRef is not a restore point' });
    }

    try {
        const meta = await getRepo(req.user.accessToken, owner, repo);

        if (String(meta.ownerId) !== req.user.githubId) {
            return res.status(403).json({ error: 'GitReady only rewrites repositories you own' });
        }

        await deleteBackupRef(req.user.accessToken, owner, repo, backupRef);
    } catch (err) {
        console.error('Failed to delete the restore point:', err.message);

        // GitHub answers 422 for a ref that is not there.
        if (err.response?.status === 404 || err.response?.status === 422) {
            return res.status(404).json({ error: 'That backup no longer exists' });
        }

        return githubFailure(err, res);
    }

    res.status(204).end();
}

module.exports = { getBackups, startRestore, deleteBackup };
