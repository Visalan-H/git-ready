import { useEffect, useState } from 'react';
import { listRepos, type Repo } from '../lib/github';

export function RepoPicker({ onSelect }: { onSelect: (repo: Repo) => void }) {
    const [repos, setRepos] = useState<Repo[] | null>(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        listRepos().then(setRepos).catch(() => setError(true));
    }, []);

    if (error) return <p className="text-red-600">Failed to load repos.</p>;
    if (!repos) return <p className="text-gray-500">Loading repos...</p>;
    if (repos.length === 0) return <p className="text-gray-500">You don't own any repos yet.</p>;

    return (
        <ul className="w-80 divide-y divide-gray-200 border border-gray-200 rounded">
            {repos.map((repo) => (
                <li key={repo.id}>
                    <button
                        type="button"
                        onClick={() => onSelect(repo)}
                        className="w-full text-left px-4 py-2 hover:bg-gray-100"
                    >
                        {repo.full_name}
                    </button>
                </li>
            ))}
        </ul>
    );
}
