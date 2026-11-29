const { withRepo, isLeaseRejection, removeArtifacts } = require('./git');
const { publish, finish } = require('./jobs');
const { refreshContributors } = require('./contributors');

const progress = (job) => (phase) => publish(job, 'progress', { phase });

/**
 * Drive one rewrite, publishing phase events as it goes. Never rejects: every
 * outcome including failure is reported through the job's event stream.
 *
 * `cloning` is published before the clone starts, not after — the clone dominates
 * the wall time and a stream silent for twenty seconds reads as a hang. A job that
 * waits for a free clone slot publishes `queued` first.
 */
async function runRewrite(job, spec) {
    const { token, owner, repo, branch, sizeKb, edits, output } = spec;
    const download = output === 'download';

    try {
        const result = await withRepo(
            { token, owner, repo, branch, sizeKb, onPhase: progress(job) },
            async ({ readCommits, rewriteCommits, applyRewrite, packageBranch }) => {
                // Read from the clone, not from the payload: it is the same data
                // and it cannot have gone stale between the fetch and the clone.
                const { commits, head } = await readCommits({
                    editShas: new Set(Object.keys(edits)),
                });

                if (!commits.length) return null;

                publish(job, 'progress', { phase: 'rewriting', commits: commits.length });

                const map = await rewriteCommits({
                    commits,
                    edits: new Map(Object.entries(edits)),
                });
                const newHead = map.get(head);

                // Every commit mapped to itself, so the edits changed nothing. Neither
                // path has anything to do: a push would move the branch to where it
                // already is, and a download would bundle the history unchanged.
                if (newHead === head) return null;

                // Download mode stops before the remote: package the rewritten branch
                // into files the browser fetches, and leave GitHub untouched.
                if (download) {
                    publish(job, 'progress', { phase: 'packaging' });

                    const artifacts = await packageBranch({ newHead, jobId: job.id });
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
            // The artifact dir outlives the clone; tie its cleanup to the job so it is
            // removed when the job is swept from memory (or served until then).
            job.artifactDir = result.dir;
            job.cleanup = () => removeArtifacts(job.id);
            return finish(job, 'done', {
                output: 'download',
                formats: ['zip', 'bundle'],
                rewritten: result.rewritten,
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

/**
 * Roll a branch back to one of its restore points.
 *
 * The push is the same applyRewrite the rewrite path uses, which is the point: the
 * rollback cuts a restore point of its own before it moves the branch, so undoing an
 * undo is the same operation again. It leases against the branch tip read from the
 * clone, so a restore started against a stale list is rejected rather than applied.
 */
async function runRestore(job, spec) {
    const { token, owner, repo, branch, sizeKb, backupRef } = spec;

    try {
        const result = await withRepo(
            { token, owner, repo, branch, sizeKb, onPhase: progress(job) },
            async ({ readCommits, fetchRef, applyRewrite }) => {
                // No edits, so this walks rev-list and stops: all it is after is the
                // tip to lease against.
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

/** Terminal failure, shared by both drivers. */
function fail(job, err) {
    // Nothing was applied; the fix is to re-read and rebuild (PRD 6).
    if (isLeaseRejection(err)) return finish(job, 'lease-rejected');

    // err.message only, never the error object: it is not worth trusting near a token.
    console.error(`job ${job.id} failed:`, err.message);
    finish(job, 'failed', { message: err.message });
}

module.exports = { runRewrite, runRestore };
