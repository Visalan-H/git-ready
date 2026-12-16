import { useEffect, useState } from 'react';
import { startCliLogin, type User } from '../lib/auth';
import {
    CLI_POWERS,
    cliFailureMessage,
    failureStatus,
    formatUserCode,
    isCompleteCode,
    lookupCliCode,
    settleCliCode,
    type CliRequest,
} from '../lib/cliLogin';
import { Button } from './ui/button';
import { Input } from './ui/input';

type Stage =
    | { name: 'code' }
    | { name: 'review'; request: CliRequest }
    | { name: 'done'; result: 'approved' | 'denied' };

function Card({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div className="w-full flex-1 flex justify-center px-4 py-12 sm:py-16">
            <section className="motion-rise h-fit w-full max-w-md rounded-xl border border-line bg-panel p-6 sm:p-7 flex flex-col gap-5">
                <h1 className="font-serif text-2xl text-text">{title}</h1>
                {children}
            </section>
        </div>
    );
}

/** The page where a signed-in user types the code from `gitready login` and allows or denies that terminal. */
export function CliApproval({ user }: { user: User | null }) {
    const [stage, setStage] = useState<Stage>({ name: 'code' });
    const [typed, setTyped] = useState('');
    const [busy, setBusy] = useState<'lookup' | 'approve' | 'deny' | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        document.title = 'Approve the GitReady CLI';
    }, []);

    if (!user) {
        return (
            <Card title="Sign in to approve the CLI">
                <p className="text-sm text-mute">
                    Sign in with GitHub, then come back here to enter the code your terminal shows.
                </p>
                <Button size="md" onClick={startCliLogin}>
                    Sign in with GitHub
                </Button>
            </Card>
        );
    }

    async function lookup(e: React.FormEvent) {
        e.preventDefault();
        setBusy('lookup');
        setError(null);
        try {
            setStage({ name: 'review', request: await lookupCliCode(typed) });
        } catch (err) {
            setError(cliFailureMessage(failureStatus(err)));
        } finally {
            setBusy(null);
        }
    }

    async function settle(action: 'approve' | 'deny', request: CliRequest) {
        setBusy(action);
        setError(null);
        try {
            await settleCliCode(action, request, typed);
            setStage({ name: 'done', result: action === 'approve' ? 'approved' : 'denied' });
        } catch (err) {
            setError(cliFailureMessage(failureStatus(err)));
        } finally {
            setBusy(null);
        }
    }

    if (stage.name === 'done') {
        return stage.result === 'approved' ? (
            <Card title="CLI approved">
                <p className="text-sm text-mute">Return to your terminal. It finishes signing in on its own.</p>
            </Card>
        ) : (
            <Card title="Login denied">
                <p className="text-sm text-mute">That terminal was not signed in. You can close this page.</p>
            </Card>
        );
    }

    if (stage.name === 'review') {
        const { request } = stage;
        return (
            <Card title="Allow this terminal?">
                <p className="text-sm text-mute">
                    A terminal named <span className="font-mono text-xs text-text">{request.device}</span> wants to sign in as{' '}
                    <span className="text-text">{user.username}</span>. It will be allowed to:
                </p>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-text">
                    {CLI_POWERS.map((power) => (
                        <li key={power}>{power}</li>
                    ))}
                </ul>
                <p className="text-sm text-mute">
                    Deny any code you did not start yourself. The sign-in lasts 30 days, or until you log out of the website.
                </p>
                {error && (
                    <p role="alert" className="text-xs text-bad">
                        {error}
                    </p>
                )}
                <div className="flex items-center justify-end gap-2">
                    <Button
                        variant="ghost"
                        size="md"
                        onClick={() => void settle('deny', request)}
                        isLoading={busy === 'deny'}
                        disabled={busy !== null}
                    >
                        Deny
                    </Button>
                    <Button size="md" onClick={() => void settle('approve', request)} isLoading={busy === 'approve'} disabled={busy !== null}>
                        Allow
                    </Button>
                </div>
            </Card>
        );
    }

    return (
        <Card title="Approve the CLI">
            <p className="text-sm text-mute">
                Signed in as <span className="text-text">{user.username}</span>. Type the code your terminal shows.
            </p>
            <form onSubmit={lookup} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1.5 text-xs text-mute">
                    Code
                    <Input
                        isMono
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        placeholder="ABCD-EFGH"
                        value={typed}
                        onChange={(e) => setTyped(formatUserCode(e.target.value))}
                        data-autofocus
                    />
                </label>
                {error && (
                    <p role="alert" className="text-xs text-bad">
                        {error}
                    </p>
                )}
                <Button type="submit" size="md" isLoading={busy === 'lookup'} disabled={busy !== null || !isCompleteCode(typed)}>
                    Continue
                </Button>
            </form>
        </Card>
    );
}
