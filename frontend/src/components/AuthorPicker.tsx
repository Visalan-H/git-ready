import { useEffect, useState, type ReactNode } from 'react';
import { AtSign, Check, Loader2 } from 'lucide-react';
import { EMAIL, sameIdentity, type Identity } from '../lib/authors';
import { cleanLogin, lookupGithubUser, type LookupResult } from '../lib/githubUser';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Button } from './ui/button';
import { Input } from './ui/input';

/**
 * Picks an author for one commit or a selection. Identities already in the history
 * come first, since reassigning to someone who's already there is the common case.
 * A GitHub username fills in a new identity; the name and email form covers anyone else.
 */
export function AuthorPicker({
    trigger,
    identities,
    current,
    onPick,
    onRevert,
    revertLabel,
    disabled,
}: {
    trigger: ReactNode;
    identities: Array<Identity & { count: number }>;
    /** Highlights the matching identity. Omit for a mixed selection. */
    current?: Identity;
    onPick: (who: Identity) => void;
    onRevert?: () => void;
    revertLabel?: string;
    disabled?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [emailTouched, setEmailTouched] = useState(false);
    const [username, setUsername] = useState('');
    const [lookup, setLookup] = useState<{ login: string; result: LookupResult } | null>(null);
    // Bumps when the text changes after a failed lookup, so the same name is asked again.
    const [attempt, setAttempt] = useState(0);

    const login = cleanLogin(username);
    const result = login && lookup?.login === login ? lookup.result : null;
    const searching = login !== null && result === null;

    useEffect(() => {
        if (!login) return;
        const controller = new AbortController();
        const timer = setTimeout(() => {
            lookupGithubUser(login, controller.signal)
                .then((found) => setLookup({ login, result: found }))
                .catch(() => {
                    if (controller.signal.aborted) return;
                    setLookup({ login, result: { status: 'error', message: 'Could not reach GitHub. Try again.' } });
                });
        }, 450);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [login, attempt]);

    function editUsername(next: string) {
        setUsername(next);
        if (lookup?.result.status === 'error') {
            setLookup(null);
            setAttempt((n) => n + 1);
        }
    }

    const emailValid = EMAIL.test(email.trim());
    const ready = name.trim() !== '' && emailValid;
    const emailInvalid = emailTouched && email.trim() !== '' && !emailValid;

    function pick(who: Identity) {
        onPick(who);
        setOpen(false);
        setUsername('');
    }

    function submitUsername(e: React.FormEvent) {
        e.preventDefault();
        if (result?.status === 'found') pick({ name: result.user.name, email: result.user.email });
    }

    function submit(e: React.FormEvent) {
        e.preventDefault();
        if (!ready) {
            setEmailTouched(true);
            return;
        }
        pick({ name: name.trim(), email: email.trim().toLowerCase() });
        setName('');
        setEmail('');
        setEmailTouched(false);
    }

    return (
        <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            <PopoverContent
                collisionPadding={16}
                aria-label="Choose an author"
                className="max-h-[var(--radix-popover-content-available-height)] w-[calc(100vw-2rem)] sm:w-80 overflow-y-auto p-0"
            >
                <div
                    role="listbox"
                    aria-label="Authors in this history"
                    className="flex flex-col max-h-40 sm:max-h-56 overflow-y-auto p-1.5"
                >
                    {identities.map((who) => {
                        const isCurrent = current !== undefined && sameIdentity(who, current);
                        return (
                            <button
                                key={`${who.name} <${who.email.toLowerCase()}>`}
                                type="button"
                                role="option"
                                aria-selected={current !== undefined ? isCurrent : undefined}
                                onClick={() => pick(who)}
                                className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left cursor-pointer transition-colors ${
                                    isCurrent
                                        ? 'bg-acc/10'
                                        : 'hover:bg-panel2'
                                }`}
                            >
                                {current !== undefined && (
                                    <span className="w-3.5 shrink-0">
                                        {isCurrent && <Check className="w-3.5 h-3.5 text-acc-txt" />}
                                    </span>
                                )}
                                <span className="flex flex-col min-w-0 flex-1">
                                    <span className="text-xs font-medium text-text truncate">
                                        {who.name}
                                    </span>
                                    <span className="text-[11px] font-mono text-faint truncate">
                                        {who.email}
                                    </span>
                                </span>
                                {who.count > 0 && (
                                    <span className="text-[10px] tabular-nums text-faint">
                                        {who.count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                <form onSubmit={submitUsername} className="flex flex-col gap-2 p-3 border-t border-line">
                    <label htmlFor="author-gh-login" className="text-[11px] font-medium text-mute">
                        GitHub username
                    </label>
                    <div className="relative">
                        <AtSign className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-faint" />
                        <Input
                            id="author-gh-login"
                            value={username}
                            placeholder="octocat"
                            autoComplete="off"
                            spellCheck={false}
                            onChange={(e) => editUsername(e.target.value)}
                            className="h-8 pl-7 pr-7 text-xs font-mono"
                        />
                        {searching && (
                            <Loader2 className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-faint animate-spin" />
                        )}
                    </div>
                    <div aria-live="polite" className="empty:hidden">
                        {username.trim() !== '' && login === null && (
                            <p className="text-[11px] text-faint">That is not a valid GitHub username.</p>
                        )}
                        {result?.status === 'missing' && (
                            <p className="text-[11px] text-faint">No GitHub account is called {login}.</p>
                        )}
                        {result?.status === 'error' && <p className="text-[11px] text-bad">{result.message}</p>}
                        {result?.status === 'found' && (
                            <button
                                type="submit"
                                className="motion-fade flex w-full items-center gap-2.5 rounded-md border border-line bg-panel2/60 px-2 py-1.5 text-left cursor-pointer transition-colors hover:border-acc/50 hover:bg-acc/5"
                            >
                                <img
                                    src={`${result.user.avatarUrl}&s=64`}
                                    alt=""
                                    width={24}
                                    height={24}
                                    className="w-6 h-6 shrink-0 rounded-full bg-panel"
                                />
                                <span className="flex flex-col min-w-0 flex-1">
                                    <span className="text-xs font-medium text-text truncate">{result.user.name}</span>
                                    <span className="text-[11px] font-mono text-faint truncate" title={result.user.email}>{result.user.email}</span>
                                </span>
                                <span className="text-[11px] font-medium text-acc-txt">Use</span>
                            </button>
                        )}
                    </div>
                </form>

                <form
                    onSubmit={submit}
                    className="flex flex-col gap-2 p-3 border-t border-line"
                >
                    <span className="text-[11px] font-medium text-mute">
                        Or type a name and email
                    </span>
                    <Input
                        value={name}
                        placeholder="Name"
                        aria-label="Author name"
                        onChange={(e) => setName(e.target.value)}
                        className="h-8 text-xs"
                    />
                    <Input
                        value={email}
                        type="email"
                        placeholder="email@example.com"
                        aria-label="Author email"
                        onChange={(e) => setEmail(e.target.value)}
                        onBlur={() => setEmailTouched(true)}
                        aria-invalid={emailInvalid || undefined}
                        aria-describedby={emailInvalid ? 'author-email-error' : undefined}
                        className={`h-8 text-xs font-mono ${emailInvalid ? 'border-bad/40' : ''}`}
                    />
                    {emailInvalid && (
                        <p id="author-email-error" className="motion-fade text-[11px] text-bad">
                            Enter a valid email
                        </p>
                    )}
                    <div className="flex items-center justify-between gap-2">
                        {onRevert ? (
                            <button
                                type="button"
                                onClick={() => {
                                    onRevert();
                                    setOpen(false);
                                }}
                                className="text-[11px] text-faint hover:text-text underline cursor-pointer"
                            >
                                {revertLabel ?? 'Revert author'}
                            </button>
                        ) : (
                            <span />
                        )}
                        <Button type="submit" size="sm" disabled={!ready} className="h-8 text-xs cursor-pointer">
                            Set author
                        </Button>
                    </div>
                </form>
            </PopoverContent>
        </Popover>
    );
}
