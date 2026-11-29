import { useEffect, useState } from 'react';
import { fetchUser, logout, type User } from './lib/auth';
import { exitDemo, isDemo } from './lib/demo';
import { Landing } from './components/Landing';
import { RepoPicker } from './components/RepoPicker';
import { Workspace } from './components/Workspace';
import { Navbar } from './components/Navbar';
import type { Repo } from './lib/github';
import { Loader2 } from 'lucide-react';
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

    return (
        <div className="min-h-screen flex flex-col bg-bg text-text">
            <Navbar
                user={user}
                repo={repo}
                onSwitchRepo={() => guardLeave(() => setRepo(null))}
                onLogout={() => guardLeave(handleLogout)}
                transparent={status === 'loggedIn' && !repo}
            >
                {isDemo && (
                    <span className="flex items-center gap-1.5">
                        <span className="rounded-md border border-acc-line bg-acc-soft px-2 py-px text-xs font-medium text-acc-txt">
                            Demo
                        </span>
                        <Button variant="ghost" size="sm" onClick={() => guardLeave(exitDemo)}>
                            Exit demo
                        </Button>
                    </span>
                )}
            </Navbar>

            <Modal
                open={pendingLeave !== null}
                onClose={() => setPendingLeave(null)}
                maxWidth="md"
                title={jobRunning ? 'Leave while a job is running?' : 'Discard staged edits?'}
            >
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-mute">
                        {jobRunning
                            ? `A job is still running on ${repo?.full_name}. It finishes on GitHub without you.`
                            : `${editedCount} staged ${editedCount === 1 ? 'edit' : 'edits'} will be lost. Nothing is pushed.`}
                    </p>
                    <div className="flex items-center justify-end gap-2">
                        <Button variant="ghost" size="sm" onClick={() => setPendingLeave(null)}>
                            {jobRunning ? 'Stay' : 'Keep editing'}
                        </Button>
                        <Button
                            variant="danger"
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
                    status === 'loggedOut'
                        ? 'max-w-none px-0'
                        : status === 'loggedIn' && repo
                          ? 'items-stretch'
                          : status === 'loggedIn'
                            ? 'max-w-6xl px-4 sm:px-6'
                            : 'max-w-6xl px-4 sm:px-6 py-8'
                }`}
            >
                {status === 'loading' && (
                    <div className="py-32 flex flex-col items-center justify-center gap-3 text-faint text-xs">
                        <Loader2 className="w-6 h-6 animate-spin text-acc-txt" />
                        <span>Initializing GitReady...</span>
                    </div>
                )}

                {status === 'error' && (
                    <div className="py-32 px-4 flex flex-col items-center justify-center gap-3 text-xs text-center">
                        <p className="text-bad font-medium">
                            Could not reach GitReady. Your session may still be fine.
                        </p>
                        <Button
                            variant="secondary"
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

                {status === 'loggedOut' && <Landing />}

                {status === 'loggedIn' && user && (
                    <div className="w-full flex flex-1 flex-col items-center">
                        {repo ? (
                            <Workspace
                                repo={repo}
                                onEditedCountChange={setEditedCount}
                                onRunningChange={setJobRunning}
                            />
                        ) : (
                            <div className="flex w-full justify-center">
                                <RepoPicker onSelect={setRepo} />
                            </div>
                        )}
                    </div>
                )}
            </main>
        </div>
    );
}

export default App;
