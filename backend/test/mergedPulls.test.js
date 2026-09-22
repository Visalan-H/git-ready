// The merged-PR check is one GraphQL query built from commit SHAs, so what matters is
// that the SHAs travel as variables (never spliced into the query text) and that the
// reply maps back onto the right commits with unmerged PRs dropped. Run with `bun test`.

const { test, expect } = require('bun:test');
const { buildMergedPullsQuery, parseMergedPulls } = require('../services/mergedPulls');

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);

test('each SHA becomes a typed variable and a positional alias', () => {
    const { query, variables } = buildMergedPullsQuery([A, B]);

    expect(query).toContain('$o0: GitObjectID!');
    expect(query).toContain('$o1: GitObjectID!');
    expect(query).toContain('c0: object(oid: $o0)');
    expect(query).toContain('c1: object(oid: $o1)');
    expect(variables.o0).toBe(A);
    expect(variables.o1).toBe(B);
});

test('SHAs never appear in the query text itself', () => {
    const { query } = buildMergedPullsQuery([A, B, C]);

    expect(query).not.toContain(A);
    expect(query).not.toContain(B);
    expect(query).not.toContain(C);
});

test('only merged PRs are kept, keyed by the SHA that asked', () => {
    const repository = {
        c0: {
            associatedPullRequests: {
                nodes: [
                    { number: 12, title: 'Add login', url: 'https://github.com/o/r/pull/12', merged: true },
                    { number: 13, title: 'Draft', url: 'https://github.com/o/r/pull/13', merged: false },
                ],
            },
        },
        c1: { associatedPullRequests: { nodes: [] } },
        c2: {
            associatedPullRequests: {
                nodes: [{ number: 9, title: 'Open PR', url: 'https://github.com/o/r/pull/9', merged: false }],
            },
        },
    };

    expect(parseMergedPulls(repository, [A, B, C])).toEqual({
        [A]: [{ number: 12, title: 'Add login', url: 'https://github.com/o/r/pull/12' }],
    });
});

test('a commit GitHub does not know about is skipped, not a crash', () => {
    expect(parseMergedPulls({ c0: null }, [A])).toEqual({});
    expect(parseMergedPulls(null, [A])).toEqual({});
});
