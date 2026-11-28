import { startLogin, type User } from '../lib/auth';
import type { Repo } from '../lib/github';
import { ThemeToggle } from './ui/theme-toggle';
import { Badge } from './ui/badge';

export function Logo({ size = 20 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" className="shrink-0">
            <circle cx="5" cy="4.5" r="2.4" className="fill-accent-text" />
            <circle cx="5" cy="15.5" r="2.4" className="fill-fg" />
            <circle cx="15" cy="10" r="2.4" className="fill-fg" />
            <path d="M5 7v6M5 8.5c0 1.6 3.6 1.5 7.6 1.5" strokeWidth="1.5" fill="none" className="stroke-fg" />
        </svg>
    );
}

export function Navbar({
    signedOut,
    user,
    repo,
    editedCount,
    onSwitchRepo,
    onLogout,
}: {
    signedOut: boolean;
    user: User | null;
    repo: Repo | null;
    editedCount: number;
    onSwitchRepo: () => void;
    onLogout: () => void;
}) {
    if (!user && signedOut) {
        return (
            <header className="mx-auto flex h-16 w-full max-w-[1100px] items-center justify-between gap-4 px-5 text-sm sm:px-8">
                <span className="flex items-center gap-2.5 text-[17px] font-semibold">
                    <Logo />
                    GitReady
                </span>
                <nav aria-label="Page sections" className="hidden items-center gap-8 text-mute md:flex">
                    <a href="#how" className="hover:text-fg">How it works</a>
                    <a href="#fix" className="hover:text-fg">Fix</a>
                    <a href="#safety" className="hover:text-fg">Safety</a>
                </nav>
                <div className="flex items-center gap-3">
                    <ThemeToggle />
                    <button
                        type="button"
                        onClick={startLogin}
                        className="cursor-pointer rounded-md px-2 py-1 font-medium hover:bg-surface-2"
                    >
                        Sign in
                    </button>
                </div>
            </header>
        );
    }

    if (!user) {
        return (
            <header className="mx-auto flex h-16 w-full max-w-[1100px] items-center justify-between px-5 text-sm sm:px-8">
                <span className="flex items-center gap-2.5 text-[17px] font-semibold">
                    <Logo />
                    GitReady
                </span>
                <ThemeToggle />
            </header>
        );
    }

    const [owner, name] = repo ? repo.full_name.split('/') : [];

    return (
        <header className="sticky top-0 z-40 w-full border-b border-line bg-bg/85 backdrop-blur-md">
            <div className="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-[13.5px] sm:flex-nowrap sm:px-5 sm:py-0">
                <button
                    type="button"
                    onClick={onSwitchRepo}
                    className="flex cursor-pointer items-center gap-2 rounded-md py-1 font-semibold"
                    aria-label="GitReady home"
                >
                    <Logo size={18} />
                    {!repo && <span>GitReady</span>}
                </button>

                {repo && (
                    <div className="order-3 flex min-w-0 basis-full items-center gap-2 sm:order-none sm:basis-auto">
                        <span className="text-faint" aria-hidden="true">/</span>
                        <span className="truncate text-mute">{owner}</span>
                        <span className="text-faint" aria-hidden="true">/</span>
                        <b className="truncate font-semibold">{name}</b>
                        <button
                            type="button"
                            onClick={onSwitchRepo}
                            className="ml-1 shrink-0 cursor-pointer rounded-md border border-line px-2 py-0.5 text-xs text-mute hover:border-line-strong hover:text-fg"
                        >
                            Switch repo
                        </button>
                    </div>
                )}

                <div className="order-2 ml-auto flex shrink-0 items-center gap-2 sm:order-none sm:gap-3">
                    {editedCount > 0 && (
                        <Badge variant="purple">
                            <span className="font-mono">{editedCount}</span> staged {editedCount === 1 ? 'edit' : 'edits'}
                        </Badge>
                    )}

                    <ThemeToggle />

                    <div className="flex items-center gap-2 border-l border-line pl-3">
                        {user.avatarUrl ? (
                            <img
                                src={user.avatarUrl}
                                alt=""
                                className="h-6 w-6 rounded-full object-cover ring-1 ring-line"
                            />
                        ) : (
                            <div aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-[10px] font-mono text-on-accent">
                                {user.username.slice(0, 2).toUpperCase()}
                            </div>
                        )}
                        <span className="sr-only font-mono text-xs text-mute md:not-sr-only">{user.username}</span>
                        <button
                            type="button"
                            onClick={onLogout}
                            className="cursor-pointer rounded-md px-1.5 py-1 text-xs text-mute hover:bg-surface-2 hover:text-fg"
                        >
                            Sign out
                        </button>
                    </div>
                </div>
            </div>
        </header>
    );
}
