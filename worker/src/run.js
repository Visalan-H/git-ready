const { withRepo, isLeaseRejection, removeArtifacts, GitError, UserError, BranchMovedError } = require('./git');
const { publish, finish, enforceArtifactBudget, ARTIFACT_RETENTION_MS } = require('./jobs');
const { refreshContributors } = require('./contributors');

const progress = (job) => (phase) => publish(job, 'progress', { phase });

// Runs one rewrite and reports every outcome, failure included, as job events.
// Never rejects.
async function runRewrite(job, spec) {
    const { token, owner, repo, branch, sizeKb, edits, output, expectedHead } = spec;
    const download = output === 'download';

    try {
        const result = await withRepo(
            { token, owner, repo, branch, sizeKb, onPhase: progress(job) },
            async ({ readCommits, rewriteCommits, applyRewrite, packageBranch }) => {
                // Read from the clone, not from the payload: it is the same data
                // and it cannot have gone stale between the fetch and the clone.
                const { commits, head } = await readCommits({
                    editShas: new Set(Object.keys(edits)),
                    expectedHead,
                });

                if (!commits.length) return null;

                publish(job, 'progress', { phase: 'rewriting', commits: commits.length });

                const map = await rewriteCommits({
                    commits,
                    edits: new Map(Object.entries(edits)),
                });
                const newHead = map.get(head);

                // Every commit mapped to itself, so there is nothing to push or package.
                if (newHead === head) return null;

                if (download) {
                    publish(job, 'progress', { phase: 'packaging' });

                    const artifacts = await packageBranch({
                        newHead,
                        jobId: job.id,
                        makeRoom: enforceArtifactBudget,
                    });
                    return { output: 'download', rewritten: commits.length, dir: artifacts.dir };
                }

                publish(job, 'progress', { phase: 'pushing' });

                return {
                    backupRef: await applyRewrite({ oldHead: head, newHead }),
                    newHead,
                    rewritten: commits.length,
                };
            },
        );

        if (!result) return finish(job, 'noop');

        if (result.output === 'download') {
            // The files outlive the clone, so they go when the job is swept.
            job.artifactDir = result.dir;
            job.cleanup = () => removeArtifacts(job.id);
            return finish(job, 'done', {
                output: 'download',
                formats: ['zip', 'bundle'],
                rewritten: result.rewritten,
                expiresAt: Date.now() + ARTIFACT_RETENTION_MS,
            });
        }

        // After the clone is gone and the push has landed, so a slow rename never
        // holds disk, and its failure cannot undo a rewrite that succeeded.
        if (spec.refreshContributors) {
            publish(job, 'progress', { phase: 'refreshing' });
            result.contributors = await refreshContributors({ token, owner, repo, branch });
            console.log(`job ${job.id} contributors refresh on ${owner}/${repo}: ${result.contributors.status}`);
        }

        finish(job, 'done', result);
    } catch (err) {
        fail(job, err);
    }
}

// A restore uses the same push as a rewrite, so it saves a backup first and leases
// against the current tip.
async function runRestore(job, spec) {
    const { token, owner, repo, branch, sizeKb, backupRef } = spec;

    try {
        const result = await withRepo(
            { token, owner, repo, branch, sizeKb, onPhase: progress(job) },
            async ({ readCommits, fetchRef, applyRewrite }) => {
                // No edits, so this only reads the tip to lease against.
                const { head } = await readCommits({ editShas: new Set() });
                const target = await fetchRef(backupRef);

                // The branch is already where the restore point points, so there is
                // nothing to move and no reason to cut another restore point.
                if (target === head) return null;

                publish(job, 'progress', { phase: 'pushing' });

                return {
                    backupRef: await applyRewrite({ oldHead: head, newHead: target, kind: 'restore' }),
                    newHead: target,
                    restoredFrom: backupRef,
                };
            },
        );

        if (!result) return finish(job, 'noop');

        finish(job, 'done', result);
    } catch (err) {
        fail(job, err);
    }
}

function fail(job, err) {
    // Nothing was applied; the fix is to re-read and rebuild.
    if (isLeaseRejection(err)) return finish(job, 'lease-rejected');

    // err.message only, never the error object: it is not worth trusting near a token.
    console.error(`job ${job.id} failed:`, err.message);
    finish(job, 'failed', {
        message: friendlyMessage(err, lastPhase(job)),
        ...(err instanceof BranchMovedError && { code: err.code }),
    });
}

function lastPhase(job) {
    return job.events.findLast((event) => event.type === 'progress' && event.phase)?.phase;
}

// The client sees this text, so it never carries git output or server paths.
function friendlyMessage(err, phase) {
    if (err instanceof UserError) return err.message;

    const git = err instanceof GitError;

    if (git && /authentication failed|could not read username|invalid credentials|bad credentials|requested url returned error: 40[13]/i.test(err.stderr)) {
        return 'GitHub rejected the sign-in. Sign out and back in, then try again.';
    }

    if (git && err.subcommand === 'clone') {
        return 'Could not copy the repository from GitHub. Check that it still exists and try again.';
    }

    if (git && err.subcommand === 'push') {
        return 'GitHub refused the push. Someone may have pushed in the meantime. Reload and try again.';
    }

    // A push that died halfway may have moved the branch, so do not promise it did not.
    if (phase === 'pushing') {
        return 'Something went wrong while pushing. Check the branch on GitHub before trying again.';
    }

    return 'Something went wrong on our side. Nothing was pushed.';
}

module.exports = { runRewrite, runRestore, friendlyMessage };
