const { withRepo, isLeaseRejection } = require('./git');
const { publish, finish } = require('./jobs');

/**
 * Drive one rewrite, publishing phase events as it goes. Never rejects: every
 * outcome including failure is reported through the job's event stream.
 *
 * `cloning` is published before the clone starts, not after — the clone dominates
 * the wall time and a stream silent for twenty seconds reads as a hang.
 */
async function runRewrite(job, spec) {
    const { token, owner, repo, branch, sizeKb, edits } = spec;

    try {
        publish(job, 'progress', { phase: 'cloning' });

        const result = await withRepo(
            { token, owner, repo, branch, sizeKb },
            async ({ readCommits, rewriteCommits, applyRewrite }) => {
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

                // Every commit mapped to itself, so the edits changed nothing.
                // Pushing would cut a backup ref and force-move the branch to where
                // it already is.
                if (newHead === head) return null;

                publish(job, 'progress', { phase: 'pushing' });

                return {
                    backupRef: await applyRewrite({ oldHead: head, newHead }),
                    newHead,
                    rewritten: commits.length,
                };
            },
        );

        if (!result) return finish(job, 'noop');

        finish(job, 'done', result);
    } catch (err) {
        // Nothing was applied; the fix is to re-read and rebuild (PRD 6).
        if (isLeaseRejection(err)) return finish(job, 'lease-rejected');

        // err.message only — the error object is not worth trusting near a token.
        console.error(`job ${job.id} failed:`, err.message);
        finish(job, 'failed', { message: err.message });
    }
}

module.exports = { runRewrite };
