import type { User } from '../lib/auth';
import type { Repo } from '../lib/github';
import { Logo } from './Logo';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { ThemeToggle } from './ui/theme-toggle';

function Avatar({ user }: { user: User }) {
    if (user.avatarUrl) {
        return <img src={user.avatarUrl} alt="" className="h-[26px] w-[26px] rounded-full object-cover" />;
    }
    return (
        <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-acc text-[10px] font-semibold text-acc-ink">
            {user.username.slice(0, 2).toUpperCase()}
        </span>
    );
}

export function Navbar({
    user,
    repo,
    onSwitchRepo,
    onLogout,
    transparent,
    children,
}: {
    user: User | null;
    repo: Repo | null;
    onSwitchRepo: () => void;
    onLogout: () => void;
    transparent?: boolean;
    children?: React.ReactNode;
}) {
    const menuItem =
        'w-full text-left rounded-md px-2.5 py-1.5 text-sm text-text hover:bg-panel2 cursor-pointer';

    return (
        <header
            className={`sticky top-0 z-40 w-full border-b ${transparent ? 'border-transparent bg-transparent' : 'border-line bg-bg'}`}
        >
            <div className="flex h-[52px] items-center gap-2.5 px-4 sm:px-5 text-[13.5px]">
                <button
                    type="button"
                    onClick={onSwitchRepo}
                    className="cursor-pointer shrink-0"
                    aria-label="GitReady home"
                >
                    <Logo />
                </button>

                {repo && (
                    <>
                        <span className="text-faint" aria-hidden="true">/</span>
                        <span className="min-w-0 truncate text-text">{repo.name}</span>
                        <span className="hidden sm:inline rounded-md border border-line2 px-[7px] py-px font-mono text-xs text-mute">
                            {repo.default_branch}
                        </span>
                    </>
                )}

                <div className="ml-auto flex items-center gap-2 text-mute">
                    {children}
                    <ThemeToggle />
                    {user && (
                        <Popover>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    aria-label={`Account menu for ${user.username}`}
                                    className="rounded-full cursor-pointer"
                                >
                                    <Avatar user={user} />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-44 p-1">
                                <p className="px-2.5 py-1.5 font-mono text-xs text-faint truncate">{user.username}</p>
                                {repo && (
                                    <button type="button" onClick={onSwitchRepo} className={menuItem}>
                                        Switch repo
                                    </button>
                                )}
                                <button type="button" onClick={onLogout} className={menuItem}>
                                    Sign out
                                </button>
                            </PopoverContent>
                        </Popover>
                    )}
                </div>
            </div>
        </header>
    );
}
