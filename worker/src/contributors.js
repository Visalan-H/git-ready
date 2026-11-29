// GitHub caches a repo's contributors list and rebuilds it only when the default
// branch is renamed. After a rewrite changes who authored the commits, the list keeps
// showing the old names until that happens, so the worker renames the branch away,
// waits, and renames it back.
//
// The round trip is the one GitHub action here that the user did not click directly,
// so it fails soft. A failure never fails the job, because the push already landed.
// The result tells the browser whether to fall back to the manual instructions.

const API = 'https://api.github.com';

// The rename returns at once but finishes in the background, and the old name
// cannot be reused until it does. These waits give the second rename about half a
// minute to get through.
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 8000, 8000];

// A rename straight back was accepted but left the cached list stale, while a manual
// rename with a pause between the steps cleared it. So the branch rests under the
// temporary name first.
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
 * Rename `branch` to a temporary name and back.
 *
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

    console.error(`contributors refresh left ${owner}/${repo} on branch ${temp}`);
    return { status: 'stuck', branch: temp };
}

module.exports = { refreshContributors };
