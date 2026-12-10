const { getRepo, blocksForcePush, deleteBackupRef } = require('../services/github');
const { listBackups, dispatchRestore, streamUrl } = require('../services/worker');
const { githubFailure, workerFailure, ownsRepo, notOwner, PROTECTED_BRANCH } = require('../utils/upstream');

// The same shape the worker accepts. The dot-dot check keeps a ref from climbing out of
// refs/backup/ once it becomes part of a GitHub URL.
const BACKUP_REF = /^refs\/backup\/[A-Za-z0-9][A-Za-z0-9._/-]*$/;

// refs/backup/<branch>-<unix ms>, with -restore after the time for a restore's own backup.
// A branch name can hold dashes, so the suffixes come off the end.
function backupBranch(ref) {
    const match = /^refs\/backup\/(.+)-\d+(?:-restore)?$/.exec(ref);
    return match ? match[1] : null;
}

async function getBackups(req, res) {
    const { owner, repo } = req.params;

    if (req.viaCli) {
        try {
            if (!ownsRepo(await getRepo(req.user.accessToken, owner, repo), req.user)) return notOwner(res);
        } catch (err) {
            console.error('Failed to read the repository:', err.message);
            return githubFailure(err, res);
        }
    }

    try {
        res.json(await listBackups(req.user.accessToken, { owner, repo }));
    } catch (err) {
        console.error('Failed to list restore points:', err.message);
        workerFailure(err, res, 'Could not read restore points');
    }
}

// A restore is a force push, so it runs on the worker like a rewrite.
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

    // Owned repos only, because others may have pulled a shared repo. Compare ids,
    // because a login can be renamed and reused.
    if (String(meta.ownerId) !== req.user.githubId) {
        return res.status(403).json({ error: 'GitReady only rewrites repositories you own' });
    }

    const target = branch || meta.default_branch;

    if (typeof backupRef !== 'string' || backupBranch(backupRef) !== target) {
        return res.status(400).json({ error: `That backup is not from ${target}. Pick a restore point for this branch.` });
    }

    try {
        if (await blocksForcePush(req.user.accessToken, owner, repo, target)) {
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
            userId: req.user.githubId,
            backupRef,
        });
    } catch (err) {
        console.error('Failed to start restore:', err.message);
        return workerFailure(err, res, 'Could not start the restore');
    }

    res.status(202).json({ jobId: job.jobId, streamUrl: streamUrl(job) });
}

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
