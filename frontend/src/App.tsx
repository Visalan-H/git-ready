import { useEffect, useState } from 'react';
import { fetchUser, loginError, logout, startLogin, type User } from './lib/auth';
import { RepoPicker } from './components/RepoPicker';
import { RestorePanel } from './components/RestorePanel';
import type { Repo } from './lib/github';

type Status = 'loading' | 'loggedIn' | 'loggedOut';

function App() {
    const [status, setStatus] = useState<Status>('loading');
    const [user, setUser] = useState<User | null>(null);
    const [repo, setRepo] = useState<Repo | null>(null);

    useEffect(() => {
        fetchUser().then((found) => {
            setUser(found);
            setStatus(found ? 'loggedIn' : 'loggedOut');
        });
    }, []);

    async function handleLogout() {
        await logout();
        setUser(null);
        setRepo(null);
        setStatus('loggedOut');
    }

    const error = loginError();

    return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-4">
            {status === 'loading' && <p className="text-gray-500">Loading...</p>}

            {status === 'loggedOut' && (
                <>
                    {error && <p className="text-red-600">Login failed: {error}</p>}
                    <button
                        type="button"
                        onClick={startLogin}
                        className="px-4 py-2 rounded bg-black text-white hover:bg-gray-800"
                    >
                        Login with GitHub
                    </button>
                </>
            )}

            {status === 'loggedIn' && user && (
                <>
                    <div className="flex items-center gap-2">
                        {user.avatarUrl && (
                            <img src={user.avatarUrl} alt="" className="w-8 h-8 rounded-full" />
                        )}
                        <span className="text-gray-700">{user.username}</span>
                    </div>

                    {repo ? (
                        <>
                            <div className="flex items-center gap-2">
                                <p className="text-gray-700">{repo.full_name}</p>
                                <button
                                    type="button"
                                    onClick={() => setRepo(null)}
                                    className="text-sm text-gray-500 underline"
                                >
                                    Change
                                </button>
                            </div>

                            <RestorePanel repo={repo} />
                        </>
                    ) : (
                        <RepoPicker onSelect={setRepo} />
                    )}

                    <button
                        type="button"
                        onClick={handleLogout}
                        className="text-sm text-gray-500 underline"
                    >
                        Log out
                    </button>
                </>
            )}
        </div>
    );
}

export default App;
