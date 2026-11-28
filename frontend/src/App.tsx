import { useEffect, useState } from 'react';
import { fetchUser, loginError, logout, type User } from './lib/auth';
import { RepoPicker } from './components/RepoPicker';
import { Workspace } from './components/Workspace';
import { Navbar } from './components/Navbar';
import type { Repo } from './lib/github';
import { Loader2 } from 'lucide-react';
import { Landing } from './components/Landing';
import { Button } from './components/ui/button';
import { Modal } from './components/ui/modal';

type Status = 'loading' | 'loggedIn' | 'loggedOut' | 'error';

function App() {
    const [status, setStatus] = useState<Status>('loading');
    const [user, setUser] = useState<User | null>(null);
    const [repo, setRepo] = useState<Repo | null>(null);
    const [editedCount, setEditedCount] = useState(0);
    const [jobRunning, setJobRunning] = useState(false);
    // Leaving a repo drops its staged edits and stops following any running job, so
    // park the leave action until the user confirms.
    const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);

    function guardLeave(leave: () => void) {
        if (editedCount > 0 || jobRunning) setPendingLeave(() => leave);
        else leave();
    }

    function checkSession() {
        fetchUser()
            .then((found) => {
                setUser(found);
                setStatus(found ? 'loggedIn' : 'loggedOut');
            })
            .catch(() => setStatus('error'));
    }

    useEffect(checkSession, []);

    async function handleLogout() {
        await logout();
        setUser(null);
        setRepo(null);
        setStatus('loggedOut');
    }

    const error = loginError();

    return (
        <div className="min-h-screen flex flex-col overflow-x-clip bg-bg text-fg">
            <Navbar
                signedOut={status === 'loggedOut'}
                user={user}
                repo={repo}
                editedCount={editedCount}
                onSwitchRepo={() => guardLeave(() => setRepo(null))}
                onLogout={() => guardLeave(handleLogout)}
            />

            <Modal
                open={pendingLeave !== null}
                onClose={() => setPendingLeave(null)}
                maxWidth="md"
                title={jobRunning ? 'Leave while a job is running?' : 'Discard staged edits?'}
            >
                <div className="flex flex-col gap-4">
                    {jobRunning ? (
                        <p className="text-sm text-mute leading-relaxed">
                            A push or restore is still running on{' '}
                            <span className="font-mono text-fg">{repo?.full_name}</span>.
                            It keeps going on GitHub if you leave, but you won't see whether it worked.
                        </p>
                    ) : (
                        <p className="text-sm text-mute leading-relaxed">
                            You have {editedCount} staged {editedCount === 1 ? 'edit' : 'edits'} on{' '}
                            <span className="font-mono text-fg">{repo?.full_name}</span>.
                            Leaving this repo throws them away. Nothing has been pushed to GitHub.
                        </p>
                    )}
                    <div className="flex items-center justify-end gap-2">
                        <Button variant="ghost" size="sm" onClick={() => setPendingLeave(null)}>
                            {jobRunning ? 'Stay' : 'Keep editing'}
                        </Button>
                        <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                                pendingLeave?.();
                                setPendingLeave(null);
                            }}
                        >
                            {jobRunning ? 'Leave anyway' : 'Discard edits'}
                        </Button>
                    </div>
                </div>
            </Modal>

            <main
                className={`flex-1 w-full mx-auto flex flex-col items-center ${
                    status === 'loggedOut' ? '' : 'max-w-[1400px] px-4 sm:px-6 pb-8'
                }`}
            >
                {status === 'loading' && (
                    <div className="py-32 flex flex-col items-center justify-center gap-3 text-faint text-xs">
                        <Loader2 className="w-6 h-6 animate-spin text-accent-text" />
                        <span>Initializing GitReady...</span>
                    </div>
                )}

                {status === 'error' && (
                    <div className="py-32 flex flex-col items-center justify-center gap-3 text-xs">
                        <p className="text-danger font-medium" role="alert">
                            Could not reach GitReady. Your session may still be fine.
                        </p>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                setStatus('loading');
                                checkSession();
                            }}
                        >
                            Try again
                        </Button>
                    </div>
                )}

                {status === 'loggedOut' && <Landing error={error} />}

                {status === 'loggedIn' && user && (
                    <div className="w-full flex flex-col items-center">
                        {repo ? (
                            <Workspace
                                repo={repo}
                                onEditedCountChange={setEditedCount}
                                onRunningChange={setJobRunning}
                            />
                        ) : (
                            <RepoPicker onSelect={setRepo} />
                        )}
                    </div>
                )}
            </main>
        </div>
    );
}

export default App;
