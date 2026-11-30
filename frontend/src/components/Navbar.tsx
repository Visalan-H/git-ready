import { lazy, Suspense } from 'react';
import type { User } from '../lib/auth';
import type { Repo } from '../lib/github';
import { Logo } from './Logo';
import { ThemeToggle } from './ui/theme-toggle';

// Only a signed-in user sees the account menu and the visibility toggle, so the popover
// code stays out of the landing page bundle.
const AccountMenu = lazy(() => import('./AccountMenu').then((m) => ({ default: m.AccountMenu })));
const VisibilityToggle = lazy(() => import('./VisibilityToggle').then((m) => ({ default: m.VisibilityToggle })));

export function Navbar({
    user,
    repo,
    onSwitchRepo,
    onLogout,
    onUserChange,
    onRepoChange,
    onDeleted,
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
    onDeleted: () => void;
    transparent?: boolean;
    borderless?: boolean;
    children?: React.ReactNode;
}) {
    return (
        <header
            className={`sticky top-0 z-40 w-full border-b ${transparent ? 'bg-transparent' : 'bg-bg'} ${transparent || borderless ? 'border-transparent' : 'border-line'}`}
        >
            <div className="flex min-h-[52px] flex-wrap items-center gap-y-1 py-1 gap-2.5 px-4 max-sm:gap-1.5 max-sm:px-3 sm:px-5 text-[13.5px]">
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
                        <span className="text-faint max-sm:hidden" aria-hidden="true">/</span>
                        <span className="min-w-0 truncate text-text" title={repo.name}>
                            {repo.name}
                        </span>
                        <span className="hidden sm:inline rounded-md border border-line2 px-[7px] py-px font-mono text-xs text-mute">
                            {repo.default_branch}
                        </span>
                        <Suspense fallback={null}>
                            <VisibilityToggle repo={repo} onChange={(isPrivate) => onRepoChange({ ...repo, private: isPrivate })} />
                        </Suspense>
                    </>
                )}

                <div className="ml-auto flex shrink-0 items-center gap-2 max-sm:gap-1 text-mute">
                    {children}
                    <span className="flex shrink-0 [&>button]:shrink-0 max-sm:[&>button]:size-10">
                        <ThemeToggle />
                    </span>
                    {user && (
                        <Suspense fallback={<span className="h-[26px] w-[26px] shrink-0 rounded-full bg-panel2" aria-hidden="true" />}>
                            <AccountMenu
                                user={user}
                                repo={repo}
                                onSwitchRepo={onSwitchRepo}
                                onLogout={onLogout}
                                onUserChange={onUserChange}
                                onDeleted={onDeleted}
                            />
                        </Suspense>
                    )}
                </div>
            </div>
        </header>
    );
}
