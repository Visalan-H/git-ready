import { useEffect, useMemo, useState } from 'react';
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
import { Input } from './ui/input';
import { Card } from './ui/card';
import { Button } from './ui/button';

// One screen of repos. The full list still lives in memory so search stays instant;
// this only bounds how many rows hit the DOM at once, which is what an account with
// hundreds of repos actually needs.
const PAGE_SIZE = 8;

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

    useEffect(() => {
        function handleKey(e: KeyboardEvent) {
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
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [filtered, focusedIndex, onSelect]);

    // Focus the first row of the target page so keyboard and mouse stay in sync.
    const goToPage = (next: number) => {
        const clamped = Math.max(0, Math.min(next, pageCount - 1));
        setFocusedIndex(clamped * PAGE_SIZE);
    };

    if (error) {
        return (
            <Card className="w-full max-w-lg p-6 text-center flex flex-col items-center gap-3 border-rose-500/20 bg-rose-500/5">
                <AlertCircle className="w-6 h-6 text-rose-500" />
                <p className="text-sm text-rose-600 dark:text-rose-400 font-medium">Failed to load repositories.</p>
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
            </Card>
        );
    }

    if (!repos) {
        return (
            <div className="w-full max-w-lg py-16 flex flex-col items-center justify-center gap-3 text-ink-mute dark:text-on-dark-mute">
                <Loader2 className="w-5 h-5 animate-spin text-ink-faint dark:text-on-dark-faint" />
                <p className="text-xs">Fetching your GitHub repositories...</p>
            </div>
        );
    }

    if (repos.length === 0) {
        return (
            <Card className="w-full max-w-lg p-8 text-center flex flex-col items-center gap-2">
                <FolderGit2 className="w-8 h-8 text-ink-faint dark:text-on-dark-faint mb-1" />
                <p className="text-sm font-medium text-ink dark:text-on-primary">No repositories found</p>
                <p className="text-xs text-ink-mute dark:text-on-dark-mute max-w-xs">
                    Your GitHub account does not appear to have any repositories yet.
                </p>
            </Card>
        );
    }

    return (
        <div className="w-full max-w-lg flex flex-col gap-3 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="flex flex-col gap-1">
                <h1 className="text-heading-lg text-ink dark:text-on-primary">
                    Select a repository
                </h1>
                <p className="text-xs text-ink-mute dark:text-on-dark-mute">
                    Choose a project to audit, clean up timestamps, and rewrite commit messages.
                </p>
            </div>

            <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-faint dark:text-on-dark-faint" />
                <Input
                    type="text"
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        // A new search resets the result set, so start from the top of it.
                        setFocusedIndex(0);
                    }}
                    placeholder="Search repositories..."
                    className="pl-9 h-10 text-sm"
                    autoFocus
                />
            </div>

            <div className="rounded-lg border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel overflow-hidden shadow-sm">
                <div className="divide-y divide-hairline dark:divide-hairline-dark/60">
                    {filtered.length === 0 ? (
                        <div className="py-8 text-center text-xs text-ink-mute dark:text-on-dark-mute">
                            No repositories match "{query}"
                        </div>
                    ) : (
                        visible.map((repo, localIdx) => {
                            const idx = pageStart + localIdx;
                            const [owner, name] = repo.full_name.split('/');
                            const isFocused = idx === focusedIndex;

                            return (
                                <button
                                    key={repo.id}
                                    type="button"
                                    onClick={() => onSelect(repo)}
                                    onMouseEnter={() => setFocusedIndex(idx)}
                                    className={`w-full text-left px-4 py-3 flex items-center justify-between group transition-colors cursor-pointer ${
                                        isFocused
                                            ? 'bg-canvas-soft dark:bg-primary-deep'
                                            : 'hover:bg-canvas-soft/60 dark:hover:bg-primary-deep/60'
                                    }`}
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        <FolderGit2 className="w-4 h-4 text-ink-faint dark:text-on-dark-faint group-hover:text-ink-mute dark:group-hover:text-on-dark-mute shrink-0 transition-colors" />
                                        <div className="min-w-0 truncate font-mono text-xs">
                                            <span className="text-ink-mute dark:text-on-dark-mute">{owner} / </span>
                                            <span className="font-semibold text-ink dark:text-on-primary">
                                                {name}
                                            </span>
                                        </div>
                                        {repo.private && (
                                            <Lock className="w-3 h-3 text-ink-faint dark:text-on-dark-faint shrink-0" />
                                        )}
                                    </div>
                                    <ArrowRight
                                        className={`w-3.5 h-3.5 text-ink-faint dark:text-on-dark-faint transition-transform ${
                                            isFocused ? 'translate-x-0.5 text-ink dark:text-on-primary' : 'opacity-0 group-hover:opacity-100'
                                        }`}
                                    />
                                </button>
                            );
                        })
                    )}
                </div>
                <div className="px-3 py-2 bg-canvas-soft dark:bg-primary-deep border-t border-hairline dark:border-hairline-dark/60 flex items-center justify-between gap-3 text-[11px] text-ink-faint dark:text-on-dark-faint">
                    <span className="whitespace-nowrap">
                        {filtered.length} {filtered.length === 1 ? 'repo' : 'repos'}
                    </span>
                    {pageCount > 1 ? (
                        <div className="flex items-center gap-1.5">
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                onClick={() => goToPage(page - 1)}
                                disabled={page === 0}
                                aria-label="Previous page"
                            >
                                <ChevronLeft className="w-3.5 h-3.5" />
                            </Button>
                            <span className="tabular-nums whitespace-nowrap">
                                Page {page + 1} of {pageCount}
                            </span>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                onClick={() => goToPage(page + 1)}
                                disabled={page >= pageCount - 1}
                                aria-label="Next page"
                            >
                                <ChevronRight className="w-3.5 h-3.5" />
                            </Button>
                        </div>
                    ) : (
                        <span className="hidden sm:inline">↑↓ to navigate · Enter to select</span>
                    )}
                </div>
            </div>
        </div>
    );
}
