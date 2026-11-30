// GitHub rebuilds a repo's cached contributors list only when the default branch is
// renamed. So after a rewrite the worker renames the branch away and back. A failure
// never fails the job, because the push already landed.

const API = 'https://api.github.com';

// A rename finishes in the background, and the old name stays taken until it does.
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 8000, 8000];

// An instant rename back left the list stale in testing. A pause cleared it.
const SETTLE_MS = 10000;

// How long a shutdown waits for the renames back. The compose grace period is longer.
const SHUTDOWN_BUDGET_MS = 8000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Refreshes in flight, each holding its token in memory only. A restart loses them, so
// the shutdown hook walks this set and renames each branch back before the process exits.
const pending = new Set();

function renameRequest({ token, owner, repo, from, to, request, timeoutMs = 15000 }) {
    const route = `/repos/${owner}/${repo}/branches/${encodeURIComponent(from)}/rename`;

    return request(`${API}${route}`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'Content-Type': 'application/json',
            'User-Agent': 'gitready-worker',
        },
        body: JSON.stringify({ new_name: to }),
        signal: AbortSignal.timeout(timeoutMs),
    });
}

/**
 * Returns one of:
 *   { status: 'refreshed' }                the list will rebuild
 *   { status: 'forbidden' }                the user is not an admin, nothing changed
 *   { status: 'failed' }                   the first rename failed, nothing changed
 *   { status: 'stuck', branch: tempName }  the branch is left under tempName
 *
 * Never throws.
 */
async function refreshContributors({
    token,
    owner,
    repo,
    branch,
    request = fetch,
    delays = RETRY_DELAYS_MS,
    settleMs = SETTLE_MS,
    wait = sleep,
    now = Date.now,
}) {
    const temp = `gitready-refresh-${now()}`;
    const entry = { token, owner, repo, branch, temp, request, moved: false };

    // Registered before the first rename, because a timed out request may still land.
    pending.add(entry);

    try {
        // A thrown request or a 5xx may have renamed the branch anyway.
        let unsure = false;

        try {
            const res = await renameRequest({ token, owner, repo, from: branch, to: temp, request });

            if (res.status === 403) return { status: 'forbidden' };
            entry.moved = res.status === 201;
            if (res.status !== 201) {
                if (res.status < 500) return { status: 'failed' };
                unsure = true;
            }
        } catch {
            unsure = true;
        }

        await wait(settleMs);

        for (let attempt = 0; attempt <= delays.length; attempt++) {
            if (attempt > 0) await wait(delays[attempt - 1]);

            try {
                const res = await renameRequest({ token, owner, repo, from: temp, to: branch, request });
                if (res.status === 201) return { status: 'refreshed' };
                // The temp name does not exist, so the first rename never happened.
                if (unsure && res.status === 404) return { status: 'failed' };
            } catch {
                // A network blip. The next attempt covers it.
            }
        }

        console.error(
            `contributors refresh STUCK: ${owner}/${repo} default branch is still named ${temp}, rename it back to ${branch}`,
        );
        return { status: 'stuck', branch: temp };
    } finally {
        pending.delete(entry);
    }
}

/**
 * Called on SIGTERM and SIGINT. Tries once to rename every pending branch back, and
 * gives up after a short budget so the process can exit. Never throws.
 */
async function restorePendingRenames({ budgetMs = SHUTDOWN_BUDGET_MS } = {}) {
    const entries = [...pending];
    pending.clear();

    await Promise.allSettled(
        entries.map(async ({ token, owner, repo, branch, temp, request, moved }) => {
            try {
                const res = await renameRequest({
                    token,
                    owner,
                    repo,
                    from: temp,
                    to: branch,
                    request,
                    timeoutMs: budgetMs,
                });

                if (res.status === 201) return;
                // 404 means the branch has not moved yet. A first rename still in flight can
                // land after this, so only a confirmed one is safe to skip.
                if (res.status === 404 && !moved) throw new Error('first rename may still land');
                if (res.status === 404) return;
                throw new Error(`HTTP ${res.status}`);
            } catch (err) {
                console.error(
                    `contributors refresh ABANDONED on shutdown: ${owner}/${repo} default branch may still be named ${temp}, rename it back to ${branch} (${err.message})`,
                );
            }
        }),
    );
}

module.exports = { refreshContributors, restorePendingRenames };
