// rewriteCommits is a pure local-object write against a directory the caller already
// has (see the export note in ../src/git.js), so it is testable without a clone or a
// network. Every case here seeds a tiny real repo with execFileSync, reads its commits
// back in the shape readCommits() produces, and asserts on the returned sha map. Run
// with `bun test`.

const { test, expect, setDefaultTimeout } = require('bun:test');

// Real clones and pushes run past bun's 5 second default under plain `bun test`.
setDefaultTimeout(30000);

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { rewriteCommits } = require('../src/git');

function git(dir, args, input) {
    return execFileSync('git', args, { cwd: dir, input, encoding: 'utf8' });
}

function commitFile(dir, name, message) {
    fs.writeFileSync(path.join(dir, name), `${name}\n`);
    git(dir, ['add', name]);
    git(dir, ['commit', '-q', '-m', message]);
    return git(dir, ['rev-parse', 'HEAD']).trim();
}

/** A fresh repo with a linear history of `messages.length` commits, oldest first. */
function seedRepo(messages) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitready-rewrite-test-'));
    git(dir, ['init', '-q', '-b', 'main']);
    git(dir, ['config', 'user.email', 'test@example.com']);
    git(dir, ['config', 'user.name', 'Test']);

    const shas = messages.map((message, i) => commitFile(dir, `file-${i}.txt`, message));
    return { dir, shas };
}

/** A merge of `dir`'s current HEAD with a second branch, as the newest commit. */
function mergeIn(dir, mainShas) {
    git(dir, ['checkout', '-q', '-b', 'side', mainShas[0]]);
    const sideSha = commitFile(dir, 'side.txt', 'side change');
    git(dir, ['checkout', '-q', 'main']);
    git(dir, ['merge', '-q', '--no-ff', '-m', 'merge side', 'side']);
    return git(dir, ['rev-parse', 'HEAD']).trim();
}

// readCommits() shape, built from the seeded repo rather than duplicated parsing.
function commitsFor(dir, shas) {
    return shas.map((sha) => {
        const tree = git(dir, ['rev-parse', `${sha}^{tree}`]).trim();
        const parents = git(dir, ['rev-list', '--parents', '-n', '1', sha])
            .trim()
            .split(' ')
            .slice(1)
            .filter(Boolean)
            .map((p) => ({ sha: p }));
        const message = git(dir, ['log', '-1', '--format=%B', sha]);
        const an = git(dir, ['log', '-1', '--format=%an', sha]).trim();
        const ae = git(dir, ['log', '-1', '--format=%ae', sha]).trim();
        const ad = git(dir, ['log', '-1', '--format=%aI', sha]).trim();
        const cn = git(dir, ['log', '-1', '--format=%cn', sha]).trim();
        const ce = git(dir, ['log', '-1', '--format=%ce', sha]).trim();
        const cd = git(dir, ['log', '-1', '--format=%cI', sha]).trim();

        return {
            sha,
            parents,
            commit: {
                tree: { sha: tree },
                message,
                author: { name: an, email: ae, date: ad },
                committer: { name: cn, email: ce, date: cd },
            },
        };
    });
}

test('a plain rewrite with no squash flags behaves exactly as before', async () => {
    const { dir, shas } = seedRepo(['first', 'second', 'third']);
    const commits = commitsFor(dir, shas);
    const edits = new Map([[shas[2], { message: 'third, edited' }]]);

    const map = await rewriteCommits({ dir, commits, edits });

    expect(map.get(shas[0])).toBe(shas[0]);
    expect(map.get(shas[1])).toBe(shas[1]);
    expect(map.get(shas[2])).not.toBe(shas[2]);
    expect(git(dir, ['log', '-1', '--format=%B', map.get(shas[2])])).toBe('third, edited\n');
    expect(git(dir, ['rev-parse', `${map.get(shas[2])}^{tree}`]).trim()).toBe(
        git(dir, ['rev-parse', `${shas[2]}^{tree}`]).trim(),
    );

    fs.rmSync(dir, { recursive: true, force: true });
});

test('a run of two consecutive squash commits folds into the survivor', async () => {
    const { dir, shas } = seedRepo(['first', 'second', 'third']);
    const [root, middle, survivor] = shas;
    const commits = commitsFor(dir, shas);
    const edits = new Map([
        [middle, { squash: true }],
        [survivor, { message: 'second and third, combined' }],
    ]);

    const map = await rewriteCommits({ dir, commits, edits });

    expect(map.size).toBe(3);
    const newSurvivor = map.get(survivor);
    expect(newSurvivor).not.toBe(survivor);
    expect(map.get(middle)).toBe(newSurvivor);
    expect(map.get(root)).toBe(root);

    // The survivor keeps its own tree, and folds onto the run's oldest parent.
    expect(git(dir, ['rev-parse', `${newSurvivor}^{tree}`]).trim()).toBe(
        git(dir, ['rev-parse', `${survivor}^{tree}`]).trim(),
    );
    expect(
        git(dir, ['rev-list', '--parents', '-n', '1', newSurvivor]).trim().split(' ')[1],
    ).toBe(root);
    expect(git(dir, ['log', '-1', '--format=%B', newSurvivor])).toBe(
        'second and third, combined\n',
    );

    // Two commits collapsed into one: the run no longer appears in the new history.
    const newLog = git(dir, ['log', '--format=%H', newSurvivor]).trim().split('\n');
    expect(newLog.length).toBe(2);

    fs.rmSync(dir, { recursive: true, force: true });
});

test('a run of three consecutive squash commits folds into the survivor', async () => {
    const { dir, shas } = seedRepo(['first', 'second', 'third', 'fourth']);
    const [root, a, b, survivor] = shas;
    const commits = commitsFor(dir, shas);
    const edits = new Map([
        [a, { squash: true }],
        [b, { squash: true }],
        [survivor, { message: 'second, third and fourth, combined' }],
    ]);

    const map = await rewriteCommits({ dir, commits, edits });

    const newSurvivor = map.get(survivor);
    expect(map.get(a)).toBe(newSurvivor);
    expect(map.get(b)).toBe(newSurvivor);
    expect(map.get(root)).toBe(root);
    expect(
        git(dir, ['rev-list', '--parents', '-n', '1', newSurvivor]).trim().split(' ')[1],
    ).toBe(root);
    expect(git(dir, ['rev-parse', `${newSurvivor}^{tree}`]).trim()).toBe(
        git(dir, ['rev-parse', `${survivor}^{tree}`]).trim(),
    );

    fs.rmSync(dir, { recursive: true, force: true });
});

test('an author edit carries over to a self-committed commit', async () => {
    const { dir, shas } = seedRepo(['first', 'second']);
    const commits = commitsFor(dir, shas);
    const edits = new Map([[shas[1], { authorName: 'Friend', authorEmail: 'friend@example.com' }]]);

    const map = await rewriteCommits({ dir, commits, edits });
    const who = git(dir, ['log', '-1', '--format=%an <%ae>|%cn <%ce>', map.get(shas[1])]).trim();

    expect(who).toBe('Friend <friend@example.com>|Friend <friend@example.com>');

    fs.rmSync(dir, { recursive: true, force: true });
});

test('an author edit leaves a distinct committer alone', async () => {
    const { dir, shas } = seedRepo(['first', 'second']);
    const commits = commitsFor(dir, shas);
    commits[1].commit.committer = { ...commits[1].commit.committer, name: 'GitHub', email: 'noreply@github.com' };
    const edits = new Map([[shas[1], { authorName: 'Friend', authorEmail: 'friend@example.com' }]]);

    const map = await rewriteCommits({ dir, commits, edits });
    const committer = git(dir, ['log', '-1', '--format=%cn <%ce>', map.get(shas[1])]).trim();

    expect(committer).toBe('GitHub <noreply@github.com>');

    fs.rmSync(dir, { recursive: true, force: true });
});

test('a squashed merge commit is refused', async () => {
    const { dir, shas } = seedRepo(['first', 'second']);
    const mergeSha = mergeIn(dir, shas);
    // Give it a synthetic newer commit so it is not also "the newest commit" case.
    const tip = commitFile(dir, 'after-merge.txt', 'after merge');
    const commits = commitsFor(dir, [...shas, mergeSha, tip]);
    // Mark the merge itself squash:true; something (anything) newer would receive it.
    const edits = new Map([[mergeSha, { squash: true }]]);

    await expect(rewriteCommits({ dir, commits, edits })).rejects.toThrow(/merge/i);

    fs.rmSync(dir, { recursive: true, force: true });
});

test('a run with no survivor is refused', async () => {
    const { dir, shas } = seedRepo(['first', 'second', 'third']);
    const commits = commitsFor(dir, shas);
    // The newest commit in the window is marked squash:true, so the run never closes.
    const edits = new Map([[shas[2], { squash: true }]]);

    await expect(rewriteCommits({ dir, commits, edits })).rejects.toThrow(/no survivor/i);

    fs.rmSync(dir, { recursive: true, force: true });
});
