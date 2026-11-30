import { useState } from 'react';
import type { User } from '../lib/auth';
import type { Repo } from '../lib/github';
import { GroqKeyModal } from './GroqKeyModal';
import { Logo } from './Logo';
import { VisibilityToggle } from './VisibilityToggle';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { ThemeToggle } from './ui/theme-toggle';

function Avatar({ user }: { user: User }) {
    if (user.avatarUrl) {
        return <img src={user.avatarUrl} alt="" className="h-[26px] w-[26px] shrink-0 rounded-full object-cover" />;
    }
    return (
        <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-acc text-[10px] font-semibold text-acc-ink">
            {user.username.slice(0, 2).toUpperCase()}
        </span>
    );
}

function moveInMenu(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    if (items.length === 0) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : at <= 0 ? items.length - 1 : at - 1;
    items[next].focus();
}

export function Navbar({
    user,
    repo,
    onSwitchRepo,
    onLogout,
    onUserChange,
    onRepoChange,
    transparent,
    borderless,
    children,
}: {
    user: User | null;
    repo: Repo | null;
    onSwitchRepo: () => void;
    onLogout: () => void;
    onUserChange: (user: User) => void;
    onRepoChange: (repo: Repo) => void;
    transparent?: boolean;
    borderless?: boolean;
    children?: React.ReactNode;
}) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [keyOpen, setKeyOpen] = useState(false);
    const menuItem =
        'w-full text-left rounded-md px-2.5 py-2 text-sm text-text hover:bg-panel2 focus-visible:bg-panel2 outline-none cursor-pointer';

    return (
        <header
            className={`sticky top-0 z-40 w-full border-b ${transparent ? 'bg-transparent' : 'bg-bg'} ${transparent || borderless ? 'border-transparent' : 'border-line'}`}
        >
            <div className="flex h-[52px] items-center gap-2.5 px-4 sm:px-5 text-[13.5px]">
                <button
                    type="button"
                    onClick={onSwitchRepo}
                    className="inline-flex min-h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center"
                    aria-label="GitReady home"
                >
                    <Logo labelClassName={repo ? 'max-sm:sr-only' : undefined} />
                </button>

                {repo && (
                    <>
                        <span className="text-faint" aria-hidden="true">/</span>
                        <span className="min-w-0 truncate text-text" title={repo.name}>
                            {repo.name}
                        </span>
                        <span className="hidden sm:inline rounded-md border border-line2 px-[7px] py-px font-mono text-xs text-mute">
                            {repo.default_branch}
                        </span>
                        <VisibilityToggle repo={repo} onChange={(isPrivate) => onRepoChange({ ...repo, private: isPrivate })} />
                    </>
                )}

                <div className="ml-auto flex shrink-0 items-center gap-2 text-mute">
                    {children}
                    <span className="flex shrink-0 [&>button]:shrink-0 max-sm:[&>button]:size-10">
                        <ThemeToggle />
                    </span>
                    {user && (
                        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    aria-label={`Account menu for ${user.username}`}
                                    className="shrink-0 rounded-full cursor-pointer max-sm:-m-[7px] max-sm:p-[7px]"
                                >
                                    <Avatar user={user} />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent
                                align="end"
                                className="w-44 p-1"
                                role="menu"
                                aria-label="Account"
                                onKeyDown={moveInMenu}
                            >
                                <p role="presentation" className="px-2.5 py-1.5 font-mono text-xs text-faint truncate">
                                    {user.username}
                                </p>
                                {repo && (
                                    <button type="button" role="menuitem" onClick={onSwitchRepo} className={menuItem}>
                                        Switch repo
                                    </button>
                                )}
                                <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                        setMenuOpen(false);
                                        setKeyOpen(true);
                                    }}
                                    className={menuItem}
                                >
                                    Groq key{' '}
                                    <span className="ml-1 text-xs text-faint">{user.hasGroqKey ? 'Added' : 'Free trial'}</span>
                                </button>
                                <button type="button" role="menuitem" onClick={onLogout} className={menuItem}>
                                    Sign out
                                </button>
                            </PopoverContent>
                        </Popover>
                    )}
                    {user && (
                        <GroqKeyModal
                            open={keyOpen}
                            onClose={() => setKeyOpen(false)}
                            hasKey={Boolean(user.hasGroqKey)}
                            onChange={(hasGroqKey) => onUserChange({ ...user, hasGroqKey })}
                        />
                    )}
                </div>
            </div>
        </header>
    );
}
