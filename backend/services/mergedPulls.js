// Pure halves of the merged-PR check: building the GraphQL query and reading its reply.
// The request itself lives in services/github.js, the one module that calls GitHub;
// these stay separate so tests can load them without the token-decryption setup.

// GraphQL caps a query's cost, not its alias count, and 100 commits with five PRs each
// sits far under it. Bigger scopes just take more than one request.
const PULLS_CHUNK = 100;

/**
 * One GraphQL query asking, for each commit, which pull requests it belongs to. Each
 * SHA rides in as a variable, never spliced into the query text, and the aliases are
 * positional so nothing user-supplied names a field.
 */
function buildMergedPullsQuery(shas) {
    const vars = shas.map((_, i) => `$o${i}: GitObjectID!`).join(', ');
    const fields = shas
        .map(
            (_, i) =>
                `c${i}: object(oid: $o${i}) { ... on Commit { associatedPullRequests(first: 5) { nodes { number title url merged } } } }`,
        )
        .join('\n');

    const variables = { owner: null, name: null };
    shas.forEach((sha, i) => {
        variables[`o${i}`] = sha;
    });

    return {
        query: `query($owner: String!, $name: String!, ${vars}) { repository(owner: $owner, name: $name) { ${fields} } }`,
        variables,
    };
}

/**
 * Maps a GraphQL reply back onto the SHAs that asked, keeping merged PRs only. A commit
 * that is in no merged PR is left out, so an empty object means nothing to warn about.
 */
function parseMergedPulls(repository, shas) {
    const result = {};

    shas.forEach((sha, i) => {
        const nodes = repository?.[`c${i}`]?.associatedPullRequests?.nodes ?? [];
        const merged = nodes
            .filter((pr) => pr.merged)
            .map((pr) => ({ number: pr.number, title: pr.title, url: pr.url }));

        if (merged.length) result[sha] = merged;
    });

    return result;
}

module.exports = { PULLS_CHUNK, buildMergedPullsQuery, parseMergedPulls };
