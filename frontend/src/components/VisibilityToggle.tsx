import { Globe, Lock } from 'lucide-react';
import { useState } from 'react';
import { apiError, setRepoPrivate, type Repo } from '../lib/github';
import { HoldButton } from './ui/hold-button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

/** The repo's public or private state, with a held confirm to flip it on GitHub. */
export function VisibilityToggle({ repo, onChange }: { repo: Repo; onChange: (isPrivate: boolean) => void }) {
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [announced, setAnnounced] = useState('');

    const next = !repo.private;
    const Icon = repo.private ? Lock : Globe;

    async function flip() {
        setSaving(true);
        setError(null);
        try {
            const isPrivate = await setRepoPrivate(repo.full_name, next);
            onChange(isPrivate);
            setAnnounced(`${repo.name} is now ${isPrivate ? 'private' : 'public'}.`);
            setOpen(false);
        } catch (err) {
            setError(apiError(err));
        } finally {
            setSaving(false);
        }
    }

    return (
        <>
            <span role="status" className="sr-only">
                {announced}
            </span>
            <Popover
                open={open}
                onOpenChange={(value) => {
                    setOpen(value);
                    if (!value) setError(null);
                }}
            >
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        aria-label={`${repo.private ? 'Private' : 'Public'} repository. Change visibility`}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-line2 px-[7px] py-px text-xs text-mute hover:bg-panel2 hover:text-text max-sm:size-10 max-sm:justify-center max-sm:border-transparent max-sm:p-0"
                    >
                        <Icon className="size-3.5 max-sm:size-4" aria-hidden="true" />
                        <span className="max-sm:sr-only">{repo.private ? 'Private' : 'Public'}</span>
                    </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72 p-4">
                    <p className="text-sm font-medium text-text">Make this repo {next ? 'private' : 'public'}?</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-mute">
                        {next
                            ? 'GitHub removes its stars and watchers for good. Public forks stay public.'
                            : 'Anyone can read the code and every commit in its history. Run the audit first.'}
                    </p>
                    {!next && (
                        <p className="mt-2 text-xs leading-relaxed text-warn">
                            Backups of old history, with the old emails and messages, will be public too. Deleting a backup removes it from the branch list, but GitHub may keep its commits reachable by link for a while.
                        </p>
                    )}
                    {error && (
                        <p role="alert" className="mt-2 text-xs text-bad">
                            {error}
                        </p>
                    )}
                    <HoldButton
                        confirmTitle={`Make this repo ${next ? 'private' : 'public'}?`}
                        confirmText={
                            next
                                ? 'GitHub removes its stars and watchers for good. Public forks stay public.'
                                : 'Anyone can read the code, every commit and every backup of old history.'
                        }
                        label={saving ? 'Saving' : `Hold to make ${next ? 'private' : 'public'}`}
                        onConfirm={() => void flip()}
                        hint="Press and hold, or hold Enter or Space, to confirm"
                        variant={next ? 'secondary' : 'primary'}
                        size="sm"
                        disabled={saving}
                        className="mt-3 w-full"
                    />
                </PopoverContent>
            </Popover>
        </>
    );
}
