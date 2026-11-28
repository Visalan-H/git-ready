import type { User } from '../lib/auth';
import type { Repo } from '../lib/github';
import { ThemeToggle } from './ui/theme-toggle';
import { Badge } from './ui/badge';

export function Navbar({
    user,
    repo,
    editedCount,
    onSwitchRepo,
    onLogout,
}: {
    user: User | null;
    repo: Repo | null;
    editedCount: number;
    onSwitchRepo: () => void;
    onLogout: () => void;
}) {
    return (
        <header className="sticky top-0 z-40 w-full border-b border-line bg-surface/80 backdrop-blur-md">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 sm:h-14 sm:py-0 flex flex-wrap items-center gap-x-4 gap-y-2 sm:flex-nowrap sm:justify-between">
                {/* Brand */}
                <button
                    type="button"
                    onClick={onSwitchRepo}
                    className="font-display text-base font-semibold tracking-tight text-fg select-none cursor-pointer"
                    aria-label="gitready home"
                >
                    gitready
                </button>

                {/* Repo info — its own full-width row on mobile so it can't collide with
                    the controls on the right; back to inline, sharing row 1, at sm+. */}
                {repo && (
                    <div className="order-3 sm:order-none basis-full sm:basis-auto flex items-center gap-2 sm:pl-2 sm:border-l border-line text-xs min-w-0">
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-2 border border-line font-mono text-fg min-w-0 flex-1 sm:flex-none sm:max-w-xs truncate">
                            <span className="text-faint text-[10px] select-none">repo:</span>
                            <span className="truncate">{repo.full_name}</span>
                        </div>
                        <button
                            type="button"
                            onClick={onSwitchRepo}
                            className="shrink-0 text-xs text-mute hover:text-fg underline decoration-faint underline-offset-2 transition-colors cursor-pointer"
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

                    <ThemeToggle />

                    {user && (
                        <div className="flex items-center gap-2 pl-2 border-l border-line">
                            {user.avatarUrl ? (
                                <img
                                    src={user.avatarUrl}
                                    alt={user.username}
                                    className="w-6 h-6 rounded-full ring-1 ring-line object-cover"
                                />
                            ) : (
                                <div className="w-6 h-6 rounded-full bg-surface-2 flex items-center justify-center text-[10px] font-mono">
                                    {user.username.slice(0, 2).toUpperCase()}
                                </div>
                            )}
                            <span className="text-xs text-mute font-mono hidden md:inline">
                                {user.username}
                            </span>
                            <button
                                type="button"
                                onClick={onLogout}
                                className="text-xs text-faint hover:text-fg px-1.5 py-1 rounded-md hover:bg-surface-2 transition-colors cursor-pointer"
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
