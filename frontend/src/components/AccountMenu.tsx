import { useState } from 'react';
import { deleteAccount, type User } from '../lib/auth';
import { isDemo } from '../lib/demo';
import { apiError } from '../lib/github';
import type { Repo } from '../lib/github';
import { GroqKeyModal } from './GroqKeyModal';
import { Button } from './ui/button';
import { Modal } from './ui/modal';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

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

export function AccountMenu({
    user,
    repo,
    onSwitchRepo,
    onLogout,
    onUserChange,
    onDeleted,
}: {
    user: User;
    repo: Repo | null;
    onSwitchRepo: () => void;
    onLogout: () => void;
    onUserChange: (user: User) => void;
    onDeleted: () => void;
}) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [keyOpen, setKeyOpen] = useState(false);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const menuItem =
        'w-full text-left rounded-md px-2.5 py-2 text-sm text-text hover:bg-panel2 focus-visible:bg-panel2 outline-none cursor-pointer';

    function closeDelete() {
        if (deleting) return;
        setDeleteOpen(false);
        setDeleteError(null);
    }

    async function confirmDelete() {
        setDeleting(true);
        setDeleteError(null);
        try {
            await deleteAccount();
            setDeleteOpen(false);
            onDeleted();
        } catch (err) {
            setDeleteError(apiError(err));
        } finally {
            setDeleting(false);
        }
    }

    return (
        <>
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
                <PopoverContent align="end" className="w-44 p-1" role="menu" aria-label="Account" onKeyDown={moveInMenu}>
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
                        Groq key <span className="ml-1 text-xs text-faint">{user.hasGroqKey ? 'Added' : 'Free trial'}</span>
                    </button>
                    <button type="button" role="menuitem" onClick={onLogout} className={menuItem}>
                        Sign out
                    </button>
                    <button
                        type="button"
                        role="menuitem"
                        aria-disabled={isDemo || undefined}
                        title={isDemo ? 'Not available in the demo' : undefined}
                        onClick={() => {
                            if (isDemo) return;
                            setMenuOpen(false);
                            setDeleteOpen(true);
                        }}
                        className={`${menuItem} ${isDemo ? 'cursor-not-allowed opacity-60' : 'text-bad'}`}
                    >
                        Delete account
                        {isDemo && <span className="block text-xs text-faint">Not in the demo</span>}
                    </button>
                </PopoverContent>
            </Popover>

            <GroqKeyModal
                open={keyOpen}
                onClose={() => setKeyOpen(false)}
                hasKey={Boolean(user.hasGroqKey)}
                onChange={(hasGroqKey) => onUserChange({ ...user, hasGroqKey })}
            />

            <Modal open={deleteOpen} onClose={closeDelete} maxWidth="md" title="Delete your account?">
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-mute">
                        GitReady forgets you. We delete your saved GitHub sign-in, your Groq key and your settings,
                        and we revoke GitReady's access on GitHub.
                    </p>
                    <p className="text-sm text-mute">
                        Your repos and your backups on GitHub are not touched. You can sign in again any time.
                    </p>
                    {deleteError && (
                        <p role="alert" className="text-xs text-bad">
                            {deleteError.replace(/\.$/, '')}. Nothing was deleted.
                        </p>
                    )}
                    <div className="flex items-center justify-end gap-2">
                        <Button variant="ghost" size="sm" onClick={closeDelete} disabled={deleting} data-autofocus>
                            Keep my account
                        </Button>
                        <Button variant="danger" size="sm" onClick={() => void confirmDelete()} isLoading={deleting}>
                            Delete account
                        </Button>
                    </div>
                </div>
            </Modal>
        </>
    );
}
