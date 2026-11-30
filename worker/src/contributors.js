// GitHub rebuilds a repo's cached contributors list only when the default branch is
// renamed. So after a rewrite the worker renames the branch away and back. A failure
// never fails the job, because the push already landed.

const API = 'https://api.github.com';

// A rename finishes in the background, and the old name stays taken until it does.
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 8000, 8000];

// An instant rename back left the list stale in testing. A pause cleared it.
const SETTLE_MS = 10000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function renameRequest({ token, owner, repo, from, to, request }) {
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
        signal: AbortSignal.timeout(15000),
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

    try {
        const res = await renameRequest({ token, owner, repo, from: branch, to: temp, request });

        if (res.status === 403) return { status: 'forbidden' };
        if (res.status !== 201) return { status: 'failed' };
    } catch {
        return { status: 'failed' };
    }

    await wait(settleMs);

    for (let attempt = 0; attempt <= delays.length; attempt++) {
        if (attempt > 0) await wait(delays[attempt - 1]);

        try {
            const res = await renameRequest({ token, owner, repo, from: temp, to: branch, request });
            if (res.status === 201) return { status: 'refreshed' };
        } catch {
            // A network blip. The next attempt covers it.
        }
    }

    console.error(
        `contributors refresh STUCK: ${owner}/${repo} default branch is still named ${temp}, rename it back to ${branch}`,
    );
    return { status: 'stuck', branch: temp };
}

module.exports = { refreshContributors };
