// The rename round trip touches the user's repo after the push has already landed,
// so every way it can go wrong has to end in a known state the browser can explain.

const { test, expect } = require('bun:test');
const { refreshContributors, restorePendingRenames } = require('../src/contributors');

// A fake GitHub that answers each rename with the next status in `statuses`.
function github(...statuses) {
    const calls = [];
    const request = async (url, init) => {
        calls.push({ url, init, body: JSON.parse(init.body) });
        const next = statuses.shift();
        if (next instanceof Error) throw next;
        return { status: next };
    };
    return { calls, request };
}

const base = {
    token: 'tok',
    owner: 'octo',
    repo: 'site',
    branch: 'main',
    delays: [1, 1, 1],
    wait: async () => {},
    settleMs: 0,
    now: () => 123,
};

test('a clean round trip renames away and back and reports refreshed', async () => {
    const gh = github(201, 201);

    expect(await refreshContributors({ ...base, request: gh.request })).toEqual({ status: 'refreshed' });

    expect(gh.calls.map((c) => [c.url, c.body.new_name])).toEqual([
        ['https://api.github.com/repos/octo/site/branches/main/rename', 'gitready-refresh-123'],
        ['https://api.github.com/repos/octo/site/branches/gitready-refresh-123/rename', 'main'],
    ]);
    expect(gh.calls[0].init.method).toBe('POST');
    expect(gh.calls[0].init.headers.Authorization).toBe('Bearer tok');
});

test('a user without admin rights gets forbidden and the branch is never touched again', async () => {
    const gh = github(403);

    expect(await refreshContributors({ ...base, request: gh.request })).toEqual({ status: 'forbidden' });
    expect(gh.calls).toHaveLength(1);
});

test.each([[404], [422]])(
    'a first rename that fails with %p leaves the branch alone',
    async (outcome) => {
        const gh = github(outcome);

        expect(await refreshContributors({ ...base, request: gh.request })).toEqual({ status: 'failed' });
        expect(gh.calls).toHaveLength(1);
    },
);

test('a first rename that throws but never landed reports failed', async () => {
    const gh = github(new Error('network down'), 404);

    expect(await refreshContributors({ ...base, request: gh.request })).toEqual({ status: 'failed' });
});

test('a first rename that throws but landed is renamed back', async () => {
    const gh = github(new Error('timeout'), 201);

    expect(await refreshContributors({ ...base, request: gh.request })).toEqual({ status: 'refreshed' });
    expect(gh.calls[1].body.new_name).toBe('main');
});

test('a shutdown during the settle pause renames the branch back', async () => {
    const gh = github(201, 201);
    let release;
    const hold = new Promise((resolve) => (release = resolve));

    const refresh = refreshContributors({ ...base, request: gh.request, wait: () => hold });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await restorePendingRenames();

    expect(gh.calls).toHaveLength(2);
    expect(gh.calls[1].url).toBe(
        'https://api.github.com/repos/octo/site/branches/gitready-refresh-123/rename',
    );
    expect(gh.calls[1].body.new_name).toBe('main');

    release();
    await refresh;
});

test('a shutdown with nothing pending does nothing', async () => {
    await restorePendingRenames();
});

test('the rename back retries while GitHub finishes the first rename', async () => {
    const waits = [];
    const gh = github(201, 422, new Error('blip'), 201);

    const result = await refreshContributors({
        ...base,
        request: gh.request,
        wait: async (ms) => waits.push(ms),
        delays: [10, 20, 30],
    });

    expect(result).toEqual({ status: 'refreshed' });
    expect(waits).toEqual([0, 10, 20]);
});

test('a rename back that never succeeds reports where the branch was left', async () => {
    const gh = github(201, 422, 422, 422, 422);

    const result = await refreshContributors({ ...base, request: gh.request });

    expect(result).toEqual({ status: 'stuck', branch: 'gitready-refresh-123' });
    // The first attempt plus one per delay.
    expect(gh.calls).toHaveLength(5);
});

test('the branch rests under the temporary name before the rename back', async () => {
    const events = [];
    const gh = github(201, 201);
    const request = async (url, init) => {
        events.push('rename');
        return gh.request(url, init);
    };

    await refreshContributors({ ...base, request, settleMs: 8000, wait: async (ms) => events.push(ms) });

    expect(events).toEqual(['rename', 8000, 'rename']);
});

test('every request carries a timeout, and a slash branch is encoded in the URL', async () => {
    const gh = github(201, 201);

    await refreshContributors({ ...base, branch: 'feat/x', request: gh.request });

    expect(gh.calls[0].url).toBe('https://api.github.com/repos/octo/site/branches/feat%2Fx/rename');
    for (const call of gh.calls) expect(call.init.signal).toBeInstanceOf(AbortSignal);
});
