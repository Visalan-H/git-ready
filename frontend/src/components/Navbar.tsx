import type { User } from '../lib/auth';
import type { Repo } from '../lib/github';
import { ThemeToggle } from './ui/theme-toggle';
import { Badge } from './ui/badge';
import { Kbd } from './ui/kbd';

export function Navbar({
    user,
    repo,
    editedCount,
    onSwitchRepo,
    onOpenHelp,
    onLogout,
}: {
    user: User | null;
    repo: Repo | null;
    editedCount: number;
    onSwitchRepo: () => void;
    onOpenHelp: () => void;
    onLogout: () => void;
}) {
    return (
        <header className="sticky top-0 z-40 w-full border-b border-hairline dark:border-hairline-dark bg-canvas/80 dark:bg-primary-deep/80 backdrop-blur-md">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 sm:h-14 sm:py-0 flex flex-wrap items-center gap-x-4 gap-y-2 sm:flex-nowrap sm:justify-between">
                {/* Brand */}
                <span className="font-display text-base font-semibold tracking-tight text-ink dark:text-on-primary select-none">
                    gitready
                </span>

                {/* Repo info — its own full-width row on mobile so it can't collide with
                    the controls on the right; back to inline, sharing row 1, at sm+. */}
                {repo && (
                    <div className="order-3 sm:order-none basis-full sm:basis-auto flex items-center gap-2 sm:pl-2 sm:border-l border-hairline dark:border-hairline-dark text-xs min-w-0">
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-canvas-soft dark:bg-primary-deep border border-hairline dark:border-hairline-dark font-mono text-ink dark:text-on-dark-mute min-w-0 flex-1 sm:flex-none sm:max-w-xs truncate">
                            <span className="text-ink-faint dark:text-on-dark-faint text-[10px] select-none">repo:</span>
                            <span className="truncate">{repo.full_name}</span>
                        </div>
                        <button
                            type="button"
                            onClick={onSwitchRepo}
                            className="shrink-0 text-xs text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary underline decoration-ink-faint dark:decoration-on-dark-faint underline-offset-2 transition-colors cursor-pointer"
                        >
                            switch
                        </button>
                    </div>
                )}

                {/* Right controls */}
                <div className="order-2 sm:order-none ml-auto flex items-center gap-2 sm:gap-3 shrink-0">
                    {editedCount > 0 && (
                        <Badge variant="warning">
                            <span className="font-mono">{editedCount}</span> staged {editedCount === 1 ? 'edit' : 'edits'}
                        </Badge>
                    )}

                    <button
                        type="button"
                        onClick={onOpenHelp}
                        className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-ink-mute hover:text-ink dark:text-on-dark-mute dark:hover:text-on-primary hover:bg-canvas-soft dark:hover:bg-primary-deep transition-colors cursor-pointer"
                        title="Keyboard shortcuts"
                    >
                        <span>shortcuts</span>
                        <Kbd>?</Kbd>
                    </button>

                    <ThemeToggle />

                    {user && (
                        <div className="flex items-center gap-2 pl-2 border-l border-hairline dark:border-hairline-dark">
                            {user.avatarUrl ? (
                                <img
                                    src={user.avatarUrl}
                                    alt={user.username}
                                    className="w-6 h-6 rounded-full ring-1 ring-hairline dark:ring-hairline-dark object-cover"
                                />
                            ) : (
                                <div className="w-6 h-6 rounded-full bg-canvas-soft dark:bg-primary-deep flex items-center justify-center text-[10px] font-mono">
                                    {user.username.slice(0, 2).toUpperCase()}
                                </div>
                            )}
                            <span className="text-xs text-ink-mute dark:text-on-dark-mute font-mono hidden md:inline">
                                {user.username}
                            </span>
                            <button
                                type="button"
                                onClick={onLogout}
                                className="text-xs text-ink-faint hover:text-ink dark:hover:text-on-primary px-1.5 py-1 rounded-md hover:bg-canvas-soft dark:hover:bg-primary-deep transition-colors cursor-pointer"
                                title="Sign out"
                                aria-label="Sign out"
                            >
                                sign out
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </header>
    );
}
