/** The path that opens a repo, for example /r/octocat/gitready. */
export function repoPath(fullName: string): string {
    return `/r/${fullName.split('/').map(encodeURIComponent).join('/')}`;
}

/** The "owner/name" a path opens, or null for any other path. */
export function parseRepoPath(pathname: string): string | null {
    const match = /^\/r\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
    if (!match) return null;
    try {
        return `${decodeURIComponent(match[1])}/${decodeURIComponent(match[2])}`;
    } catch {
        return null;
    }
}

/** Moves the address bar without a reload and keeps the query string, so ?demo and ?mock survive. */
export function setPath(path: string, mode: 'push' | 'replace' = 'push') {
    const url = `${path}${window.location.search}`;
    if (url === `${window.location.pathname}${window.location.search}`) return;
    if (mode === 'push') window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
}
