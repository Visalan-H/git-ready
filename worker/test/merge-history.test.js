// Histories with merges. A linear branch hides two things the rewrite depends on: that
// every parent is rebuilt before its children, and that a squashed commit folds into
// its real children rather than into whichever commit the log happens to list next.
// Each case seeds a small branching repo, runs readCommits and rewriteCommits against a
// clone of it, and checks the rewritten graph with git itself.

const { test, expect, setDefaultTimeout } = require('bun:test');

// Real clones and pushes run past bun's 5 second default under plain `bun test`.
setDefaultTimeout(30000);

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { withRepo } = require('../src/git');

function git(dir, args, env) {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
}

/** An empty work tree with a bare remote beside it. */
function seed() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-merge-'));
    const work = path.join(root, 'work');
    const remote = path.join(root, 'remote.git');

    git(root, ['init', '-q', '--bare', remote]);
    git(root, ['init', '-q', '-b', 'main', work]);
    git(work, ['config', 'user.email', 'test@example.com']);
    git(work, ['config', 'user.name', 'Test']);

    return { root, work, remote };
}

/** One commit touching its own file, stamped with `day` of January 2024. */
function commit(work, name, day) {
    const date = `2024-01-${String(day).padStart(2, '0')}T12:00:00Z`;

    fs.writeFileSync(path.join(work, `${name}.txt`), `${name}\n`);
    git(work, ['add', '.']);
    git(work, ['commit', '-q', '-m', name], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
    return git(work, ['rev-parse', 'HEAD']).trim();
}

function merge(work, branch, day) {
    const date = `2024-01-${String(day).padStart(2, '0')}T12:00:00Z`;

    git(work, ['merge', '-q', '--no-ff', '-m', `merge ${branch}`, branch], {
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
    });
    return git(work, ['rev-parse', 'HEAD']).trim();
}

const treeOf = (dir, sha) => git(dir, ['rev-parse', `${sha}^{tree}`]).trim();

const target = (remote) => ({ token: null, owner: 'test', repo: 'repo', branch: 'main', sizeKb: 1, remote });

/**
 * Rewrite the remote's main with `edits` and describe the result: the new head's tree,
 * the subjects reachable from it mapped to their parents' subjects, and every sha in it.
 */
function rewrite(remote, edits) {
    return withRepo(target(remote), async ({ dir, readCommits, rewriteCommits }) => {
        const { commits, head } = await readCommits({ editShas: new Set(Object.keys(edits)) });
        const map = await rewriteCommits({ commits, edits: new Map(Object.entries(edits)) });
        const newHead = map.get(head);

        const subjectOf = (sha) => git(dir, ['log', '-1', '--format=%s', sha]).trim();
        const graph = {};
        const lines = git(dir, ['rev-list', '--parents', newHead]).trim().split('\n');

        for (const line of lines) {
            const [sha, ...parents] = line.split(' ');
            graph[subjectOf(sha)] = parents.map(subjectOf).sort();
        }

        return {
            graph,
            shas: lines.map((line) => line.split(' ')[0]),
            tree: treeOf(dir, newHead),
        };
    });
}

test('a parent newer than its child is still rebuilt first', async () => {
    const { root, work, remote } = seed();

    // "side" was committed with a clock five days behind its parent "fork", so a walk
    // ordered by date reaches the child before the parent.
    commit(work, 'root', 1);
    const fork = commit(work, 'fork', 10);
    git(work, ['checkout', '-q', '-b', 'side']);
    commit(work, 'side', 5);
    git(work, ['checkout', '-q', 'main']);
    commit(work, 'main', 11);
    merge(work, 'side', 12);
    git(work, ['push', '-q', remote, 'main']);

    const { graph, shas } = await rewrite(remote, { [fork]: { message: 'fork, edited' } });

    // The original must be gone from the history, not left behind under "side".
    expect(shas).not.toContain(fork);
    expect(graph.side).toEqual(['fork, edited']);
    expect(graph.main).toEqual(['fork, edited']);
    fs.rmSync(root, { recursive: true, force: true });
});

test('a squashed fork point folds into each of its children', async () => {
    const { root, work, remote } = seed();

    commit(work, 'root', 1);
    const fork = commit(work, 'fork', 2);
    git(work, ['checkout', '-q', '-b', 'side']);
    commit(work, 'side', 3);
    git(work, ['checkout', '-q', 'main']);
    commit(work, 'main', 4);
    const head = merge(work, 'side', 5);
    git(work, ['push', '-q', remote, 'main']);

    const { graph, tree } = await rewrite(remote, { [fork]: { squash: true } });

    expect(graph.fork).toBeUndefined();
    expect(graph.side).toEqual(['root']);
    expect(graph.main).toEqual(['root']);
    expect(graph['merge side']).toEqual(['main', 'side']);
    expect(tree).toBe(treeOf(work, head));
    fs.rmSync(root, { recursive: true, force: true });
});

test('a commit squashed under a merge folds into the merge, not a sibling branch', async () => {
    const { root, work, remote } = seed();

    const first = commit(work, 'root', 1);
    git(work, ['checkout', '-q', '-b', 'side']);
    commit(work, 'side', 4);
    git(work, ['checkout', '-q', 'main']);
    commit(work, 'kept', 2);
    const squashed = commit(work, 'squashed', 3);
    merge(work, 'side', 5);
    const head = commit(work, 'tip', 6);
    git(work, ['push', '-q', remote, 'main']);

    const { graph, tree, shas } = await rewrite(remote, { [squashed]: { squash: true } });

    expect(graph.squashed).toBeUndefined();
    expect(graph['merge side']).toEqual(['kept', 'side']);
    // The side branch never touched the squashed commit, so it stays as it was.
    expect(graph.side).toEqual(['root']);
    expect(shas).toContain(first);
    expect(tree).toBe(treeOf(work, head));
    fs.rmSync(root, { recursive: true, force: true });
});

test('squashing the root commit makes its child the new root', async () => {
    const { root, work, remote } = seed();

    const first = commit(work, 'root', 1);
    commit(work, 'second', 2);
    const head = commit(work, 'third', 3);
    git(work, ['push', '-q', remote, 'main']);

    const { graph, tree } = await rewrite(remote, { [first]: { squash: true } });

    expect(graph).toEqual({ second: [], third: ['second'] });
    expect(tree).toBe(treeOf(work, head));
    fs.rmSync(root, { recursive: true, force: true });
});
