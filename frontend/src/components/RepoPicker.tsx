import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { listRepos, type Repo } from '../lib/github';
import {
    Search,
    FolderGit2,
    ArrowRight,
    Loader2,
    AlertCircle,
    ChevronLeft,
    ChevronRight,
    Lock,
} from 'lucide-react';
import { Button } from './ui/button';

// One screen of repos. The full list still lives in memory so search stays instant;
// this only bounds how many rows hit the DOM at once, which is what an account with
// hundreds of repos actually needs.
const PAGE_SIZE = 8;

function Shell({ children }: { children: ReactNode }) {
    return (
        <div className="relative w-full">
            <div aria-hidden="true" className="band-art pointer-events-none absolute left-1/2 top-0 h-[420px] w-screen -translate-x-1/2" />
            <div className="relative mx-auto flex w-full max-w-[680px] flex-col items-center pt-14 text-center sm:pt-24">
                <h1 className="font-display-heading text-[34px] sm:text-[48px]">Pick a repo to clean up</h1>
                <p className="mt-3 text-base text-mute">Nothing changes on GitHub until you push.</p>
                <div className="mt-8 w-full text-left sm:mt-9">{children}</div>
            </div>
        </div>
    );
}


export function RepoPicker({ onSelect }: { onSelect: (repo: Repo) => void }) {
    const [repos, setRepos] = useState<Repo[] | null>(null);
    const [error, setError] = useState(false);
    const [query, setQuery] = useState('');
    // Index into the filtered list, not the page. It is the single source of truth:
    // the visible page is derived from it, so arrow keys cross page boundaries on
    // their own and Prev/Next just move it.
    const [focusedIndex, setFocusedIndex] = useState(0);

    useEffect(() => {
        listRepos()
            .then((data) => {
                setRepos(data);
                setError(false);
            })
            .catch(() => setError(true));
    }, []);

    const filtered = useMemo(() => {
        if (!repos) return [];
        const q = query.trim().toLowerCase();
        if (!q) return repos;
        return repos.filter((r) => r.full_name.toLowerCase().includes(q));
    }, [repos, query]);

    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const page = Math.min(Math.floor(focusedIndex / PAGE_SIZE), pageCount - 1);
    const pageStart = page * PAGE_SIZE;
    const visible = filtered.slice(pageStart, pageStart + PAGE_SIZE);

    // On the search box, not the window: a window listener would take Enter and the
    // arrow keys from every other control on the page, such as the navbar buttons.
    function handleKey(e: KeyboardEvent<HTMLInputElement>) {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setFocusedIndex((prev) => Math.min(prev + 1, filtered.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setFocusedIndex((prev) => Math.max(prev - 1, 0));
        } else if (e.key === 'Enter' && filtered[focusedIndex]) {
            e.preventDefault();
            onSelect(filtered[focusedIndex]);
        } else if (e.key === 'PageDown') {
            e.preventDefault();
            setFocusedIndex((prev) => Math.min(prev + PAGE_SIZE, filtered.length - 1));
        } else if (e.key === 'PageUp') {
            e.preventDefault();
            setFocusedIndex((prev) => Math.max(prev - PAGE_SIZE, 0));
        }
    }

    // Focus the first row of the target page so keyboard and mouse stay in sync.
    const goToPage = (next: number) => {
        const clamped = Math.max(0, Math.min(next, pageCount - 1));
        setFocusedIndex(clamped * PAGE_SIZE);
    };

    if (error) {
        return (
            <Shell>
                <div className="panel flex flex-col items-center gap-3 p-6 text-center" role="alert">
                    <AlertCircle className="h-6 w-6 text-danger" aria-hidden="true" />
                    <p className="text-sm font-medium text-danger">Could not load your repositories.</p>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            setError(false);
                            setRepos(null);
                            listRepos().then(setRepos).catch(() => setError(true));
                        }}
                    >
                        Retry
                    </Button>
                </div>
            </Shell>
        );
    }

    if (!repos) {
        return (
            <Shell>
                <div className="panel flex flex-col items-center justify-center gap-3 py-14 text-mute">
                    <Loader2 className="h-5 w-5 animate-spin text-faint" aria-hidden="true" />
                    <p className="text-sm">Loading your GitHub repos…</p>
                </div>
            </Shell>
        );
    }

    if (repos.length === 0) {
        return (
            <Shell>
                <div className="panel flex flex-col items-center gap-2 p-8 text-center">
                    <FolderGit2 className="mb-1 h-8 w-8 text-faint" aria-hidden="true" />
                    <p className="text-sm font-medium">No repos yet</p>
                    <p className="max-w-xs text-sm text-mute">Your GitHub account has no repositories to clean up.</p>
                </div>
            </Shell>
        );
    }

    const q = query.trim().toLowerCase();

    return (
        <Shell>
            <div className="overflow-hidden rounded-[14px] border border-line bg-surface shadow-[var(--shadow)]">
                <label className="flex h-14 items-center gap-3 border-b border-line px-4 focus-within:shadow-[inset_0_-2px_0_var(--accent-text)] sm:px-5">
                    <Search className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" />
                    <input
                        type="text"
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            // A new search resets the result set, so start from the top of it.
                            setFocusedIndex(0);
                        }}
                        onKeyDown={handleKey}
                        placeholder="Search your repos"
                        aria-label="Search repositories"
                        className="h-full min-w-0 flex-1 bg-transparent text-base text-fg placeholder:text-faint focus:outline-none focus-visible:outline-none"
                        autoFocus
                    />
                </label>

                <p className="px-5 pb-1 pt-3 text-[11px] uppercase tracking-[0.08em] text-faint">
                    {q ? 'Matches' : 'Your repos'}
                </p>

                <div className="px-2 pb-2">
                    {filtered.length === 0 ? (
                        <div className="py-8 text-center text-sm text-mute">No repos match "{query}"</div>
                    ) : (
                        visible.map((repo, localIdx) => {
                            const idx = pageStart + localIdx;
                            const [owner, name] = repo.full_name.split('/');
                            const isFocused = idx === focusedIndex;
                            const at = q ? name.toLowerCase().indexOf(q) : -1;

                            return (
                                <button
                                    key={repo.id}
                                    type="button"
                                    onClick={() => onSelect(repo)}
                                    onMouseEnter={() => setFocusedIndex(idx)}
                                    aria-current={isFocused ? 'true' : undefined}
                                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[9px] px-3 py-3 text-left ${
                                        isFocused ? 'bg-accent-soft shadow-[inset_0_0_0_1px_var(--accent-line)]' : 'hover:bg-surface-2'
                                    }`}
                                >
                                    <span className="flex min-w-0 items-center gap-2 font-mono text-sm">
                                        <span className="truncate">
                                            <span className="text-mute">{owner}/</span>
                                            {at >= 0 ? (
                                                <>
                                                    {name.slice(0, at)}
                                                    <b className="font-semibold text-accent-text">{name.slice(at, at + q.length)}</b>
                                                    {name.slice(at + q.length)}
                                                </>
                                            ) : (
                                                name
                                            )}
                                        </span>
                                        {repo.private && (
                                            <Lock className="h-3 w-3 shrink-0 text-faint" aria-label="Private" />
                                        )}
                                    </span>
                                    <span className="flex shrink-0 items-center gap-2">
                                        <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-mute">
                                            {repo.default_branch}
                                        </span>
                                        <ArrowRight
                                            className={`h-3.5 w-3.5 text-accent-text ${isFocused ? '' : 'invisible'}`}
                                            aria-hidden="true"
                                        />
                                    </span>
                                </button>
                            );
                        })
                    )}
                </div>

                <div className="flex items-center gap-4 border-t border-line px-5 py-3 text-xs text-faint">
                    <span className="hidden items-center gap-1.5 sm:flex">
                        <span className="kbd">↑</span>
                        <span className="kbd">↓</span> move
                    </span>
                    <span className="hidden items-center gap-1.5 sm:flex">
                        <span className="kbd">Enter</span> open
                    </span>
                    <span className="ml-auto whitespace-nowrap">
                        {filtered.length} {filtered.length === 1 ? 'repo' : 'repos'}
                    </span>
                    {pageCount > 1 && (
                        <div className="flex items-center gap-1.5">
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                onClick={() => goToPage(page - 1)}
                                disabled={page === 0}
                                aria-label="Previous page"
                            >
                                <ChevronLeft className="h-3.5 w-3.5" />
                            </Button>
                            <span className="tabular-nums whitespace-nowrap">
                                {page + 1} / {pageCount}
                            </span>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                onClick={() => goToPage(page + 1)}
                                disabled={page >= pageCount - 1}
                                aria-label="Next page"
                            >
                                <ChevronRight className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    )}
                </div>
            </div>
        </Shell>
    );
}
