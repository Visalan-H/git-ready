// `?demo` (any build) or `?mock` (dev only) answers every API call with canned data,
// so the workspace runs with no backend.
import type { AxiosInstance } from 'axios';
import type { Audit, Backup, Commit, Repo } from './github';
import type { User } from './auth';
import { stripAiTrailers } from './trailers';
import { applyEdits } from './mockEdits';

const user: User = {
    id: 'u1',
    githubId: '1',
    username: 'octocat',
    email: 'octocat@github.com',
    avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
    createdAt: '2021-01-01T00:00:00Z',
};

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const repos: Repo[] = [
    { id: 1, name: 'gitready', full_name: 'octocat/gitready', default_branch: 'main', private: false, pushed_at: ago(2) },
    { id: 2, name: 'portfolio-site', full_name: 'octocat/portfolio-site', default_branch: 'main', private: false, pushed_at: ago(48) },
    { id: 3, name: 'side-quest', full_name: 'octocat/side-quest', default_branch: 'master', private: true, pushed_at: ago(24 * 5) },
    { id: 4, name: 'tag-parter', full_name: 'octocat/tag-parter', default_branch: 'master', private: false, pushed_at: ago(24 * 21) },
    { id: 5, name: 'dotfiles', full_name: 'octocat/dotfiles', default_branch: 'main', private: false, pushed_at: ago(24 * 65) },
];

function commit(
    sha: string,
    message: string,
    date: string,
    name = 'octocat',
    email = 'octocat@github.com',
    parent?: string,
): Commit {
    return {
        sha,
        parents: parent ? [{ sha: parent }] : [],
        commit: {
            tree: { sha: `t${sha}` },
            message,
            author: { name, email, date },
            committer: { name, email, date },
        },
    };
}

// A messy but plausible history: vague messages, a 3am spree, a wrong-email commit,
// a timezone jump, an all-caps shout. Enough to light up every finding and every tab.
const commits: Commit[] = [
    commit('a1b2c3d', 'wip', '2024-04-08T09:12:00+05:30', 'octocat', 'octocat@github.com'),
    commit('b2c3d4e', 'fix', '2024-04-15T14:40:00+05:30', 'octocat', 'octocat@github.com', 'a1b2c3d'),
    commit('c3d4e5f', 'asdf', '2024-04-22T03:14:00+05:30', 'octocat', 'octocat@github.com', 'b2c3d4e'),
    commit('d4e5f6a', 'more stuff', '2024-04-22T03:41:00+05:30', 'octocat', 'octocat@github.com', 'c3d4e5f'),
    commit('e5f6a7b', 'FINALLY WORKING', '2024-04-22T04:02:00+05:30', 'octocat', 'octocat@github.com', 'd4e5f6a'),
    commit('f6a7b8c', 'Update README.md', '2024-05-02T11:20:00+05:30', 'C. Octo', 'personal@gmail.com', 'e5f6a7b'),
    commit('a7b8c9d', 'add login form', '2024-05-13T10:05:00+05:30', 'octocat', 'octocat@github.com', 'f6a7b8c'),
    commit('b8c9d0e', 'tweak', '2024-05-13T10:18:00+05:30', 'octocat', 'octocat@github.com', 'a7b8c9d'),
    commit('c9d0e1f', 'tweak again', '2024-05-20T10:31:00+05:30', 'octocat', 'octocat@github.com', 'b8c9d0e'),
    commit('d0e1f2a', 'refactor auth so it stops leaking tokens into the log stream\n\nThe request logger serialized the whole headers object, so bearer\ntokens landed in plain text in every log line. Redact the\nAuthorization and Cookie headers before logging, and move token\nparsing into its own module so the logger never sees raw values.\n\nCo-authored-by: Claude <noreply@anthropic.com>', '2024-05-28T16:44:00-07:00', 'octocat', 'octocat@github.com', 'c9d0e1f'),
    commit('e1f2a3b', 'bugfix', '2024-06-06T22:10:00+05:30', 'octocat', 'octocat@github.com', 'd0e1f2a'),
    commit('f2a3b4c', 'add tests for the rewrite pipeline\n\nCo-authored-by: Cursor Agent <cursor@anysphere.co>\nCo-authored-by: Jane Dev <jane@example.com>', '2024-06-14T13:02:00+05:30', 'octocat', 'octocat@github.com', 'e1f2a3b'),
];

// Ids and severities match backend/services/audit.js, where 1 is the worst.
const findings: Audit['findings'] = [
    {
        id: 'unlinked-email',
        title: '1 commit is not counting toward your contributions',
        detail: 'It was authored as personal@gmail.com, which is not an address verified on your account.',
        severity: 1,
        shas: ['f6a7b8c'],
        count: 1,
    },
    {
        id: 'vague-message',
        title: '7 commits say "wip", "fix", "asdf"',
        detail: 'A reader cannot tell what changed without opening the diff. These are the ones worth rewriting first.',
        severity: 2,
        shas: ['a1b2c3d', 'b2c3d4e', 'c3d4e5f', 'd4e5f6a', 'b8c9d0e', 'c9d0e1f', 'e1f2a3b'],
        count: 7,
    },
    {
        id: 'inconsistent-name',
        title: 'You appear as "octocat", "C. Octo"',
        detail: 'Same person, several names. It reads as several contributors, both in the log and in the contributor list.',
        severity: 4,
        shas: ['f6a7b8c'],
        count: 1,
    },
];

// The two newest commits are signed, so the push dialog has Verified badges to count.
const SIGNED = ['e1f2a3b', 'f2a3b4c'];

// Newest first, the order the real audit returns.
const audit: Audit = {
    branch: 'main',
    commits: [...commits].reverse().map((c) => ({ ...c, verified: SIGNED.includes(c.sha) })),
    window: 12,
    findings,
};

// Counts vary by repo so the picker shows a spread of meters. Other repos are clean.
function baseAudit(name: string): Audit {
    const withoutAi: Audit = {
        ...audit,
        commits: audit.commits.map((c) => ({ ...c, commit: { ...c.commit, message: stripAiTrailers(c.commit.message) } })),
    };
    if (name === 'gitready') return audit;
    if (name === 'portfolio-site') {
        const keep = findings
            .filter((f) => f.id !== 'unlinked-email')
            .map((f) => ({ ...f, shas: f.shas.slice(0, 3), count: 3 }));
        return { ...audit, findings: keep };
    }
    if (name === 'side-quest') {
        return { ...withoutAi, findings: findings.filter((f) => f.id === 'unlinked-email') };
    }
    return { ...withoutAi, findings: [] };
}

// What each repo's history looks like right now. A push edits it and a restore puts a
// backup's version back. In memory only, so a page reload starts over.
const live = new Map<string, Audit>();
const snapshots = new Map<string, Audit>();

const repoName = (url: string) => url.split('/')[4];
const auditFor = (url: string): Audit => live.get(repoName(url)) ?? baseAudit(repoName(url));

const backups: Backup[] = [
    { ref: 'refs/backup/main-1717500000000', sha: 'aa11bb22', branch: 'main', kind: 'push', createdAt: 1717500000000 },
    { ref: 'refs/backup/main-1717400000000', sha: 'cc33dd44', branch: 'main', kind: 'push', createdAt: 1717400000000 },
    { ref: 'refs/backup/main-1717300000000', sha: 'cc33dd44', branch: 'main', kind: 'push', createdAt: 1717300000000 },
];

function reply(data: unknown, config: unknown) {
    return Promise.resolve({
        data,
        status: 200,
        statusText: 'OK',
        headers: {},
        config: config as never,
    });
}

// A job stream that delivers one terminal event and ends. EventSource reads a data:
// URL like any other, so the preview can finish a job with no worker behind it.
function stream(event: { type: string; [key: string]: unknown }): string {
    const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    return `data:text/event-stream,${encodeURIComponent(frame)}`;
}

// One suggestion per vague commit, so "Fix all" reads like a real history.
const SUGGESTIONS: Record<string, string> = {
    a1b2c3d: 'feat(auth): add email and password login',
    b2c3d4e: 'fix(auth): reject empty passwords on sign up',
    c3d4e5f: 'fix(api): stop logging request bodies',
    d4e5f6a: 'feat(auth): keep the session in a 7 day cookie',
    b8c9d0e: 'style(login): align the form fields',
    c9d0e1f: 'fix(login): show the error under the password field',
    e1f2a3b: 'fix(auth): refresh the token before it expires',
};

// Match the small set of routes the UI reads. Writes (rewrite/restore) return a fake
// job handle whose stream reports done straight away. A rewrite adds the backup it would cut.
export function installMock(api: AxiosInstance) {
    api.defaults.adapter = (config) => {
        const url = config.url ?? '';
        const method = (config.method ?? 'get').toLowerCase();

        if (url === '/api/auth/me') return reply(user, config);
        if (url === '/api/auth/logout') return reply({}, config);
        if (url === '/api/auth/groq-key') {
            user.hasGroqKey = method === 'put';
            return reply({ hasGroqKey: user.hasGroqKey }, config);
        }
        if (method === 'post' && url.endsWith('/visibility')) {
            const { private: isPrivate } = JSON.parse(String(config.data ?? '{}')) as { private?: boolean };
            const found = repos.find((r) => url === `/api/repos/${r.full_name}/visibility`);
            if (found) found.private = Boolean(isPrivate);
            return reply({ private: Boolean(isPrivate) }, config);
        }
        if (url.startsWith('/api/users/')) {
            const login = decodeURIComponent(url.slice('/api/users/'.length));
            if (login.toLowerCase().startsWith('nobody')) {
                // The lookup accepts 404 as an answer, so it resolves like a real response.
                return Promise.resolve({
                    data: { error: 'No such GitHub user.' },
                    status: 404,
                    statusText: 'Not Found',
                    headers: {},
                    config: config as never,
                });
            }
            const id = 1000 + [...login].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
            return reply({ id, login, name: null, avatarUrl: `https://avatars.githubusercontent.com/u/${id}?v=4` }, config);
        }
        if (url === '/api/cli/login/lookup') {
            return reply({ requestId: 'mock', device: 'mock-laptop', createdAt: new Date().toISOString() }, config);
        }
        if (url === '/api/cli/login/approve' || url === '/api/cli/login/deny') return reply({}, config);
        if (url === '/api/repos') return reply(repos, config);
        if (url.endsWith('/audit')) return reply(auditFor(url), config);
        if (url.endsWith('/backups')) return reply(backups, config);
        if (method === 'post' && url.endsWith('/backups/delete')) {
            const { backupRef } = JSON.parse(String(config.data ?? '{}')) as { backupRef?: string };
            const at = backups.findIndex((b) => b.ref === backupRef);
            if (at === -1) {
                const response = { status: 404, data: { error: 'That backup is already gone.' } };
                return Promise.reject(Object.assign(new Error('mock: gone'), { response }));
            }
            backups.splice(at, 1);
            return reply(null, config);
        }

        if (url.endsWith('/suggest')) {
            let sha = '';
            try {
                sha = (JSON.parse(String(config.data)) as { sha?: string }).sha ?? '';
            } catch {
                // A body that is not JSON names no commit.
            }
            return reply({ message: SUGGESTIONS[sha] ?? 'chore: tidy up', source: 'diff' }, config);
        }
        if (url.endsWith('/patch')) {
            return reply(
                {
                    patch: 'diff --git a/src/auth.ts b/src/auth.ts\n@@ -1,3 +1,8 @@\n+export function login() {\n+  // ...\n+}\n',
                    filenames: ['src/auth.ts', 'src/components/LoginForm.tsx'],
                },
                config,
            );
        }
        if (method === 'post' && url.endsWith('/rewrite')) {
            // `?mock=stuck` or `?mock=forbidden` previews the notices for a rename
            // round trip that went wrong. Plain `?mock` previews the one that worked.
            const outcome = new URLSearchParams(window.location.search).get('mock');
            const body = JSON.parse(String(config.data ?? '{}'));
            const contributors = !body.refreshContributors
                ? undefined
                : outcome === 'stuck'
                  ? { status: 'stuck', branch: 'gitready-refresh-1717600000000' }
                  : outcome === 'forbidden'
                    ? { status: 'forbidden' }
                    : { status: 'refreshed' };

            const createdAt = Date.now();
            const ref = `refs/backup/main-${createdAt}`;
            backups.unshift({ ref, sha: 'ee55ff66', branch: 'main', kind: 'push', createdAt });
            if (body.output !== 'download') {
                snapshots.set(ref, auditFor(url));
                live.set(repoName(url), applyEdits(auditFor(url), body.edits ?? {}));
            }
            return reply(
                { jobId: 'job1', streamUrl: stream({ type: 'done', backupRef: backups[0].ref, contributors }) },
                config,
            );
        }
        if (method === 'post' && url.endsWith('/restore')) {
            const body = JSON.parse(String(config.data ?? '{}'));
            const createdAt = Date.now();
            const restoreRef = `refs/backup/main-${createdAt}-restore`;
            backups.unshift({ ref: restoreRef, sha: 'ee55ff66', branch: body.branch ?? 'main', kind: 'restore', createdAt });
            // A backup this session cut brings back its own history. The seeded ones bring back the original.
            const back = snapshots.get(body.backupRef) ?? baseAudit(repoName(url));
            snapshots.set(restoreRef, auditFor(url));
            live.set(repoName(url), back);
            return reply({ jobId: 'job1', streamUrl: stream({ type: 'done', restoredFrom: body.backupRef }) }, config);
        }

        return Promise.reject(new Error(`mock: unhandled ${method} ${url}`));
    };
}
