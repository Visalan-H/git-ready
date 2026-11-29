// The audit is the one part of the rewrite path that is a pure function, so it is the
// one part that can be tested without a network or a clone. Every case here builds a
// commit list by hand and asserts which finding fires, in what order, over how many
// commits. Run with `bun test`.

const { test, expect } = require('bun:test');
const { audit, WINDOW } = require('../services/audit');

const ME = { githubId: '7', login: 'visalan', emails: ['me@example.com'] };
// The linked GitHub account REST attaches to a commit; null when the email matches none.
const ME_ACCOUNT = { id: 7, login: 'visalan' };

// A REST-shaped commit, trimmed to the fields the audit reads.
function commit(sha, message, { name = 'Visalan H', email = 'me@example.com', author = ME_ACCOUNT } = {}) {
    return {
        sha,
        author,
        commit: {
            message,
            author: { name, email, date: '2026-01-01T12:00:00Z' },
        },
    };
}

function ids(result) {
    return result.findings.map((f) => f.id);
}

function byId(result, id) {
    return result.findings.find((f) => f.id === id);
}

test('an empty history has nothing to audit', () => {
    expect(audit([])).toEqual({ window: 0, findings: [] });
});

test('window is capped and reported', () => {
    const commits = Array.from({ length: WINDOW + 10 }, (_, i) =>
        commit(`sha${i}`, `feat: change ${i}`),
    );

    expect(audit(commits).window).toBe(WINDOW);
});

test('unlinked email fires only when the address is not verified', () => {
    const commits = [
        commit('a', 'feat: one', { email: 'me@work.example' }),
        commit('b', 'feat: two', { email: 'me@example.com' }),
    ];

    const linked = audit(commits, { ...ME, emails: ['me@work.example', 'me@example.com'] });
    expect(byId(linked, 'unlinked-email')).toBeUndefined();

    const unlinked = audit(commits, ME);
    const finding = byId(unlinked, 'unlinked-email');
    expect(finding.shas).toEqual(['a']);
    expect(finding.detail).toContain('me@work.example');
});

test('the email check compares case-insensitively', () => {
    const commits = [commit('a', 'feat: one', { email: 'ME@Example.com' })];

    expect(byId(audit(commits, ME), 'unlinked-email')).toBeUndefined();
});

test('the email check is skipped when no verified addresses are known', () => {
    const commits = [commit('a', 'feat: one', { email: 'anything@example.com' })];

    expect(byId(audit(commits, { ...ME, emails: [] }), 'unlinked-email')).toBeUndefined();
});

test('vague subjects fire, precise ones do not', () => {
    const commits = [
        commit('a', 'wip'),
        commit('b', 'fix'),
        commit('c', 'fix: handle empty input'),
    ];

    const finding = byId(audit(commits), 'vague-message');
    expect(finding.shas).toEqual(['a', 'b']);
    expect(finding.count).toBe(2);
});

test('subjects made only of filler words are vague, whatever the case or punctuation', () => {
    const vague = [
        'bugfix', 'tweak', 'tweak again', 'more stuff', 'FINALLY WORKING', 'small fix',
        'fixed bug', 'typo', 'oops', 'minor changes', 'fix again!!!', 'wip...', '.',
    ];
    const precise = [
        'fix: handle empty input', 'fix login redirect loop', 'add tests', 'tweak retry backoff',
        'Update README.md', 'bump axios to 1.19',
    ];
    const commits = [...vague, ...precise].map((m, i) => commit(String(i), m));

    const flagged = byId(audit(commits), 'vague-message').shas.map((sha) => commits[+sha].commit.message);
    expect(flagged).toEqual(vague);
});

test('subjects in other scripts are judged by their words, not dropped as empty', () => {
    const commits = [commit('a', '修复登录问题'), commit('b', 'corrigé le délai'), commit('c', 'wip')];

    expect(byId(audit(commits), 'vague-message').shas).toEqual(['c']);
});

test('a vague subject on its first line is caught even with a body', () => {
    const commits = [commit('a', 'wip\n\nactually did quite a lot here')];

    expect(byId(audit(commits), 'vague-message').shas).toEqual(['a']);
});

test('web-editor defaults are named apart from vague messages', () => {
    const commits = [commit('a', 'Update README.md'), commit('b', 'Create index.js')];

    const web = byId(audit(commits), 'web-editor-default');
    expect(web.shas).toEqual(['a', 'b']);
    // "Update README.md" has a filename after it, so it is not the vague "update".
    expect(byId(audit(commits), 'vague-message')).toBeUndefined();
});

test('inconsistent names fire on two spellings of one author', () => {
    const commits = [
        commit('a', 'feat: one', { name: 'Visalan H' }),
        commit('b', 'feat: two', { name: 'visalan' }),
    ];

    const finding = byId(audit(commits, ME), 'inconsistent-name');
    // A tie goes to the newest commit's name, so only the older spelling is flagged.
    expect(finding.shas).toEqual(['b']);
    expect(finding.title).toContain('"Visalan H", "visalan"');
});

test('only the commits that differ from the most common name are flagged', () => {
    const commits = [
        commit('a', 'feat: a', { name: 'Visalan H' }),
        commit('b', 'feat: b', { name: 'visalan' }),
        commit('c', 'feat: c', { name: 'Visalan H' }),
        commit('d', 'feat: d', { name: 'Visalan H' }),
        commit('e', 'feat: e', { name: 'V' }),
    ];

    expect(byId(audit(commits, ME), 'inconsistent-name').shas).toEqual(['b', 'e']);
});

test("a collaborator's linked commit is not flagged for name or email", () => {
    const commits = [
        commit('a', 'feat: mine'),
        commit('b', 'feat: theirs', {
            name: 'Sam Collaborator',
            email: 'sam@other.example',
            author: { id: 99, login: 'sam' },
        }),
    ];
    const result = audit(commits, ME);

    expect(byId(result, 'inconsistent-name')).toBeUndefined();
    expect(byId(result, 'unlinked-email')).toBeUndefined();
});

test('a bot is not flagged', () => {
    const commits = [
        commit('a', 'feat: mine'),
        commit('b', 'chore: bump deps', {
            name: 'dependabot[bot]',
            email: '49699333+dependabot[bot]@users.noreply.github.com',
            author: { id: 49699333, login: 'dependabot[bot]' },
        }),
    ];
    const result = audit(commits, ME);

    expect(byId(result, 'inconsistent-name')).toBeUndefined();
    expect(byId(result, 'unlinked-email')).toBeUndefined();
});

test('an unlinked commit counts as mine through a name used on my linked commits', () => {
    const commits = [
        commit('a', 'feat: a'),
        commit('b', 'feat: b', { email: 'old@work.example', author: null }),
        commit('c', 'feat: c', { name: 'Stranger', email: 'x@other.example', author: null }),
    ];
    const result = audit(commits, ME);

    expect(byId(result, 'unlinked-email').shas).toEqual(['b']);
    // Stranger is nobody I know, so the name check never sees it.
    expect(byId(result, 'inconsistent-name')).toBeUndefined();
});

test('an unlinked commit counts as mine through my login', () => {
    const commits = [commit('a', 'feat: a', { name: 'visalan', email: 'old@work.example', author: null })];

    expect(byId(audit(commits, ME), 'unlinked-email').shas).toEqual(['a']);
});

test.each(['visalan@users.noreply.github.com', '7+visalan@users.noreply.github.com'])(
    'my noreply address %s is not an unlinked email',
    (email) => {
        const commits = [commit('a', 'feat: a', { email, author: null, name: 'visalan' })];

        expect(byId(audit(commits, ME), 'unlinked-email')).toBeUndefined();
    },
);

test("another account's noreply address is not mine", () => {
    const commits = [commit('a', 'feat: a', { email: '9+sam@users.noreply.github.com', author: null, name: 'Sam' })];

    expect(byId(audit(commits, ME), 'unlinked-email')).toBeUndefined();
});

test('a single consistent name raises nothing', () => {
    const commits = [commit('a', 'feat: one'), commit('b', 'feat: two')];

    expect(byId(audit(commits), 'inconsistent-name')).toBeUndefined();
});

test('three or more consecutive identical subjects are a chain', () => {
    const commits = [
        commit('a', 'fix'),
        commit('b', 'fix'),
        commit('c', 'fix'),
        commit('d', 'feat: something'),
    ];

    expect(byId(audit(commits), 'repeated-chain').shas).toEqual(['a', 'b', 'c']);
});

test('two identical subjects are not yet a chain', () => {
    const commits = [
        commit('a', 'fix'),
        commit('b', 'fix'),
        commit('c', 'feat: something'),
    ];

    expect(byId(audit(commits), 'repeated-chain')).toBeUndefined();
});

test('no-convention fires only when it is nearly the whole history', () => {
    const conventional = Array.from({ length: 9 }, (_, i) => commit(`c${i}`, `feat: ${i}`));

    // One straggler out of ten is under the 80% bar.
    expect(byId(audit([...conventional, commit('x', 'random note')]), 'no-convention')).toBeUndefined();

    // A history that is all prose crosses it.
    const prose = Array.from({ length: 5 }, (_, i) => commit(`p${i}`, `some note ${i}`));
    expect(byId(audit(prose), 'no-convention')).toBeDefined();
});

test('findings are ranked by impact, not by count', () => {
    // One unlinked-email commit and many vague ones: email still ranks first.
    const commits = [
        commit('a', 'fix', { email: 'old@work.example' }),
        commit('b', 'wip'),
        commit('c', 'wip'),
        commit('d', 'wip'),
    ];

    const order = ids(audit(commits, ME));
    expect(order[0]).toBe('unlinked-email');
    expect(order.indexOf('vague-message')).toBeGreaterThan(order.indexOf('unlinked-email'));
});

test('counts read as singular for one commit', () => {
    const finding = byId(audit([commit('a', 'wip')]), 'vague-message');

    expect(finding.title).toContain('1 commit ');
    expect(finding.title).not.toContain('1 commits');
});
