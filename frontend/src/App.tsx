import { useEffect, useState } from 'react';
import { fetchUser, loginError, logout, startLogin, type User } from './lib/auth';
import { RepoPicker } from './components/RepoPicker';
import { Workspace } from './components/Workspace';
import { Navbar } from './components/Navbar';
import type { Repo } from './lib/github';
import { ArrowRight, Loader2, Check } from 'lucide-react';
import { Button } from './components/ui/button';
import { Modal } from './components/ui/modal';

type Status = 'loading' | 'loggedIn' | 'loggedOut' | 'error';

// The product's whole thesis in one frame: a messy log on the left, the same
// history cleaned on the right. Static, decorative, and marked as an example.
const REWRITES: { sha: string; before: string; after: string }[] = [
    { sha: 'a1b2c3d', before: 'wip', after: 'feat(auth): add password login form' },
    { sha: 'c3d4e5f', before: 'asdf', after: 'fix(api): stop leaking tokens in logs' },
    { sha: 'e5f6a7b', before: 'FINALLY WORKING', after: 'test: cover the rewrite pipeline' },
    { sha: 'f6a7b8c', before: 'Update README.md', after: 'docs: document the audit flow' },
];

function BeforeAfter() {
    return (
        <figure className="w-full max-w-2xl">
            <div className="overflow-hidden rounded-xl border border-hairline bg-canvas shadow-sm dark:border-hairline-dark dark:bg-primary-panel">
                <div className="flex items-center justify-between border-b border-hairline px-4 lg:px-5 py-2 lg:py-3 dark:border-hairline-dark">
                    <span className="font-mono text-[11px] lg:text-xs text-ink-faint dark:text-on-dark-faint">
                        git log --oneline
                    </span>
                    <span className="rounded-full border border-hairline px-2 py-0.5 font-mono text-[10px] lg:text-[11px] text-ink-mute dark:border-hairline-dark dark:text-on-dark-mute">
                        main
                    </span>
                </div>

                <div className="grid grid-cols-1 gap-px bg-hairline dark:bg-hairline-dark sm:grid-cols-2">
                    <div className="bg-canvas p-4 lg:p-6 dark:bg-primary-panel">
                        <p className="section-eyebrow mb-3 text-ink-faint dark:text-on-dark-faint">Before</p>
                        <ul className="flex flex-col gap-2.5 lg:gap-3">
                            {REWRITES.map((r) => (
                                <li key={r.sha} className="flex items-baseline gap-2 font-mono text-xs lg:text-sm">
                                    <span className="text-ink-faint/70 dark:text-on-dark-faint">{r.sha}</span>
                                    <span className="truncate text-ink-mute line-through decoration-ink-faint/40 dark:text-on-dark-mute">
                                        {r.before}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    <div className="bg-canvas p-4 lg:p-6 dark:bg-primary-panel">
                        <p className="section-eyebrow mb-3 text-teal-mid dark:text-teal-bright">After</p>
                        <ul className="flex flex-col gap-2.5 lg:gap-3">
                            {REWRITES.map((r) => (
                                <li key={r.sha} className="flex items-baseline gap-2 font-mono text-xs lg:text-sm">
                                    <Check className="w-3 h-3 lg:w-3.5 lg:h-3.5 shrink-0 translate-y-0.5 text-teal-mid dark:text-teal-bright" />
                                    <span className="truncate text-ink dark:text-on-primary">{r.after}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>
            </div>
            <figcaption className="mt-2 text-center text-[11px] lg:text-xs text-ink-faint dark:text-on-dark-faint">
                Example rewrite · your commits, cleaned before you publish them
            </figcaption>
        </figure>
    );
}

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
        <div className="min-h-screen flex flex-col bg-canvas-soft dark:bg-primary-deep text-ink dark:text-on-primary transition-colors duration-200">
            <Navbar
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
                        <p className="text-xs text-ink-mute dark:text-on-dark-mute leading-relaxed">
                            A push or restore is still running on{' '}
                            <span className="font-mono text-ink dark:text-on-primary">{repo?.full_name}</span>.
                            It keeps going on GitHub if you leave, but you won't see whether it worked.
                        </p>
                    ) : (
                        <p className="text-xs text-ink-mute dark:text-on-dark-mute leading-relaxed">
                            You have {editedCount} staged {editedCount === 1 ? 'edit' : 'edits'} on{' '}
                            <span className="font-mono text-ink dark:text-on-primary">{repo?.full_name}</span>.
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
                    status === 'loggedOut' ? 'max-w-4xl px-6 sm:px-10' : 'max-w-6xl px-4 sm:px-6 py-8'
                }`}
            >
                {status === 'loading' && (
                    <div className="py-32 flex flex-col items-center justify-center gap-3 text-ink-faint dark:text-on-dark-faint text-xs">
                        <Loader2 className="w-6 h-6 animate-spin text-teal-mid dark:text-teal-bright" />
                        <span>Initializing GitReady...</span>
                    </div>
                )}

                {status === 'error' && (
                    <div className="py-32 flex flex-col items-center justify-center gap-3 text-xs">
                        <p className="text-rose-600 dark:text-rose-400 font-medium">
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

                {status === 'loggedOut' && (
                    <div className="w-full min-h-[calc(100vh-3.5rem)] flex flex-col items-center justify-center gap-12 lg:gap-14 py-16 animate-in fade-in slide-in-from-bottom-3 duration-300">
                        {/* Hero */}
                        <div className="flex flex-col items-center gap-5 text-center">
                            <h1 className="font-display-heading text-[36px] sm:text-[48px] lg:text-[62px] leading-[1.06] tracking-[-0.03em] text-ink dark:text-on-primary text-balance">
                                Make your git history worth reading
                            </h1>
                            <p className="text-sm sm:text-base lg:text-lg text-ink-mute dark:text-on-dark-mute max-w-md lg:max-w-xl leading-relaxed">
                                Rewrite vague messages, fix author emails, and correct timestamps
                                before a recruiter ever opens your commits.
                            </p>

                            <div className="flex flex-col items-center gap-3 mt-1">
                                {error && (
                                    <p className="text-xs text-rose-500 font-medium">Login failed: {error}</p>
                                )}
                                <Button
                                    size="lg"
                                    onClick={startLogin}
                                    className="h-11 lg:h-12 px-6 lg:px-7 text-sm lg:text-base font-medium gap-2.5"
                                >
                                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                                        <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                                    </svg>
                                    <span>Continue with GitHub</span>
                                    <ArrowRight className="w-4 h-4 ml-1 opacity-60" />
                                </Button>
                                <span className="text-[11px] lg:text-xs text-ink-faint dark:text-on-dark-faint">
                                    Read/write repository scope · a restore point is cut before every push
                                </span>
                            </div>
                        </div>

                        {/* The thesis: before → after */}
                        <BeforeAfter />
                    </div>
                )}

                {status === 'loggedIn' && user && (
                    <div className="w-full flex flex-col items-center">
                        {repo ? (
                            <Workspace
                                repo={repo}
                                onEditedCountChange={setEditedCount}
                                onRunningChange={setJobRunning}
                            />
                        ) : (
                            <div className="w-full py-6 flex justify-center">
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
