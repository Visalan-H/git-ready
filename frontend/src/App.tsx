import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { fetchUser, logout, onSignedOut, type User } from './lib/auth';
import { enterDemo, exitDemo, isDemo } from './lib/demo';
import { CliApproval } from './components/CliApproval';
import { isCliPath } from './lib/cliLogin';
import { Landing } from './components/Landing';
import { Navbar } from './components/Navbar';
import { findRepo, type Repo } from './lib/github';
import { parseRepoPath, repoPath, setPath } from './lib/route';
import { Loader2, LogOut, WifiOff } from 'lucide-react';
import { Button } from './components/ui/button';
import { Modal } from './components/ui/modal';
import { Toast } from './components/ui/toast';

// Only a signed-in user opens a repo, so the date picker and the rest of the workspace
// stay out of the landing page bundle.
const RepoPicker = lazy(() => import('./components/RepoPicker').then((m) => ({ default: m.RepoPicker })));
const Workspace = lazy(() => import('./components/Workspace').then((m) => ({ default: m.Workspace })));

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
    const [logoutFailed, setLogoutFailed] = useState(false);
    // State, not a read of the address bar, so leaving /cli re-renders even when repo stays null.
    const [onCli, setOnCli] = useState(() => isCliPath(window.location.pathname));

    function guardLeave(leave: () => void) {
        if (editedCount > 0 || jobRunning) setPendingLeave(() => leave);
        else leave();
    }

    const onArt = status === 'loggedIn' && !repo && !onCli;

    const dirty = editedCount > 0 || jobRunning;
    const guard = useRef({ dirty, repo });
    useEffect(() => {
        guard.current = { dirty, repo };
    }, [dirty, repo]);

    function checkSession() {
        fetchUser()
            .then(async (found) => {
                // A reload on /r/owner/name goes back into that repo.
                const wanted = found ? parseRepoPath(window.location.pathname) : null;
                if (wanted) {
                    const opened = await findRepo(wanted);
                    setRepo(opened);
                    if (!opened) setPath('/', 'replace');
                }
                setUser(found);
                setStatus(found ? 'loggedIn' : 'loggedOut');
            })
            .catch(() => setStatus('error'));
    }

    useEffect(checkSession, []);

    useEffect(
        () =>
            onSignedOut(() => {
                setUser(null);
                setRepo(null);
                setEditedCount(0);
                setPendingLeave(null);
                window.history.replaceState(null, '', '/?error=ended');
                setOnCli(false);
                setStatus('loggedOut');
            }),
        [],
    );

    function openRepo(next: Repo) {
        setRepo(next);
        setPath(repoPath(next.full_name));
    }

    function closeRepo() {
        setRepo(null);
        setOnCli(false);
        setPath('/');
    }

    // The back and forward buttons follow the path. Leaving a repo with staged edits or a
    // running job pushes the repo's address back as a new entry, so the entry the user left keeps
    // its own address, and asks first, like the other ways out.
    useEffect(() => {
        function onPop() {
            const target = window.location.pathname;
            setOnCli(isCliPath(target));
            const wanted = parseRepoPath(target);
            const { dirty: guarded, repo: current } = guard.current;

            const follow = async () => {
                const next = wanted ? await findRepo(wanted) : null;
                setRepo(next);
                if (wanted && !next) setPath('/', 'replace');
            };

            if (guarded && current && wanted !== current.full_name) {
                setPath(repoPath(current.full_name));
                setPendingLeave(() => () => {
                    void follow();
                    setPath(target, 'replace');
                });
            } else {
                void follow();
            }
        }

        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, []);

    async function handleLogout() {
        try {
            await logout();
        } catch {
            setLogoutFailed(true);
            return;
        }
        setUser(null);
        setRepo(null);
        setOnCli(false);
        setPath('/', 'replace');
        setStatus('loggedOut');
    }

    function handleDeleted() {
        setUser(null);
        setRepo(null);
        setEditedCount(0);
        setPath('/', 'replace');
        setStatus('loggedOut');
    }

    return (
        <div className="min-h-screen flex flex-col bg-bg text-text">
            <Navbar
                user={user}
                repo={repo}
                onSwitchRepo={() => guardLeave(closeRepo)}
                onLogout={() => guardLeave(handleLogout)}
                onUserChange={setUser}
                onRepoChange={setRepo}
                onDeleted={handleDeleted}
                transparent={onArt}
                borderless={status === 'loggedOut'}
            >
                {isDemo && (
                    <span
                        className={`flex items-center gap-1.5 ${
                            onArt ? 'rounded-lg border border-glass-line bg-glass p-0.5 pl-1.5 backdrop-blur-md' : ''
                        }`}
                    >
                        <span className="rounded-md border border-acc-line bg-acc-soft px-2 py-px text-xs font-medium text-acc-txt">
                            Demo
                        </span>
                        <Button
                            variant="ghost"
                            size="sm"
                            title="Exit demo"
                            onClick={() => guardLeave(exitDemo)}
                            className="max-sm:size-10 max-sm:px-0"
                        >
                            <LogOut className="size-4 sm:hidden" aria-hidden="true" />
                            <span className="max-sm:sr-only">Exit demo</span>
                        </Button>
                    </span>
                )}
            </Navbar>

            {logoutFailed && (
                <Toast
                    message="Could not log out. Your sign-ins are still active."
                    actionLabel="Retry"
                    onAction={() => {
                        setLogoutFailed(false);
                        void handleLogout();
                    }}
                    onDismiss={() => setLogoutFailed(false)}
                />
            )}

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
                        <span>Loading…</span>
                    </div>
                )}

                {status === 'error' && (
                    <div role="alert" className="motion-fade flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
                        <WifiOff className="size-7 text-faint" aria-hidden="true" />
                        <div className="flex flex-col gap-1">
                            <h1 className="font-serif text-2xl text-text">Could not reach GitReady</h1>
                            <p className="max-w-sm text-sm text-mute">
                                The server is not answering. Your session may still be fine.
                            </p>
                        </div>
                        <div className="flex flex-col items-stretch gap-2.5 sm:flex-row">
                            {!isDemo && (
                                <Button size="md" onClick={enterDemo}>
                                    Try the demo
                                </Button>
                            )}
                            <Button
                                size="md"
                                variant={isDemo ? 'primary' : 'secondary'}
                                onClick={() => {
                                    setStatus('loading');
                                    checkSession();
                                }}
                            >
                                Try again
                            </Button>
                        </div>
                    </div>
                )}

                {status === 'loggedOut' && (onCli ? <CliApproval user={null} /> : <Landing />)}

                {status === 'loggedIn' && user && onCli && <CliApproval user={user} />}

                {status === 'loggedIn' && user && !onCli && (
                    <div className="w-full flex flex-1 flex-col items-center">
                        {repo ? (
                            <Suspense fallback={null}>
                                <Workspace
                                    key={repo.full_name}
                                    repo={repo}
                                    onEditedCountChange={setEditedCount}
                                    onRunningChange={setJobRunning}
                                />
                            </Suspense>
                        ) : (
                            <div className="flex w-full justify-center">
                                <Suspense fallback={null}>
                                    <RepoPicker onSelect={openRepo} />
                                </Suspense>
                            </div>
                        )}
                    </div>
                )}
            </main>
        </div>
    );
}

export default App;
