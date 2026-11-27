import { useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { EMAIL, sameIdentity, type Identity } from '../lib/authors';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Button } from './ui/button';
import { Input } from './ui/input';

/**
 * Picks an author for one commit or a selection. Identities already in the history
 * come first, since reassigning to someone who's already there is the common case.
 * A new identity goes in through the form underneath.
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

    const emailValid = EMAIL.test(email.trim());
    const ready = name.trim() !== '' && emailValid;

    function pick(who: Identity) {
        onPick(who);
        setOpen(false);
    }

    function submit(e: React.FormEvent) {
        e.preventDefault();
        if (!ready) return;
        pick({ name: name.trim(), email: email.trim().toLowerCase() });
        setName('');
        setEmail('');
    }

    return (
        <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-0">
                <div className="flex flex-col max-h-56 overflow-y-auto p-1.5">
                    {identities.map((who) => {
                        const isCurrent = current !== undefined && sameIdentity(who, current);
                        return (
                            <button
                                key={`${who.name} <${who.email.toLowerCase()}>`}
                                type="button"
                                onClick={() => pick(who)}
                                className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left cursor-pointer transition-colors ${
                                    isCurrent
                                        ? 'bg-teal-mid/10'
                                        : 'hover:bg-canvas-soft dark:hover:bg-primary-deep'
                                }`}
                            >
                                <span className="w-3.5 shrink-0">
                                    {isCurrent && <Check className="w-3.5 h-3.5 text-teal-mid dark:text-teal-bright" />}
                                </span>
                                <span className="flex flex-col min-w-0 flex-1">
                                    <span className="text-xs font-medium text-ink dark:text-on-primary truncate">
                                        {who.name}
                                    </span>
                                    <span className="text-[11px] font-mono text-ink-faint dark:text-on-dark-faint truncate">
                                        {who.email}
                                    </span>
                                </span>
                                {who.count > 0 && (
                                    <span className="text-[10px] tabular-nums text-ink-faint dark:text-on-dark-faint">
                                        {who.count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                <form
                    onSubmit={submit}
                    className="flex flex-col gap-2 p-3 border-t border-hairline dark:border-hairline-dark"
                >
                    <span className="text-[11px] font-medium text-ink-mute dark:text-on-dark-mute">
                        Someone else
                    </span>
                    <Input
                        value={name}
                        placeholder="Name"
                        onChange={(e) => setName(e.target.value)}
                        className="h-8 text-xs"
                    />
                    <Input
                        value={email}
                        placeholder="email@example.com"
                        onChange={(e) => setEmail(e.target.value)}
                        className={`h-8 text-xs font-mono ${email.trim() && !emailValid ? 'border-rose-400' : ''}`}
                    />
                    <div className="flex items-center justify-between gap-2">
                        {onRevert ? (
                            <button
                                type="button"
                                onClick={() => {
                                    onRevert();
                                    setOpen(false);
                                }}
                                className="text-[11px] text-ink-faint hover:text-ink dark:text-on-dark-faint dark:hover:text-on-primary underline cursor-pointer"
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
