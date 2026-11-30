import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Loader2, Search } from 'lucide-react';
import { isDemo } from '../lib/demo';
import { fetchAudit, listRepos, type Repo } from '../lib/github';
import {
    cacheScore,
    cachedScore,
    groupRepos,
    matchRepos,
    meterOf,
    relativeTime,
    scoreOf,
    type Score,
    type Segment,
} from '../lib/picker';
import { Button } from './ui/button';
import { Kbd } from './ui/kbd';

const SCORED_REPOS = 10;
const SCORE_CONCURRENCY = 3;
const PAGE_STEP = 8;
const MAX_STAGGER = 8;
const PASTED_LINK = /^(https?:\/\/|www\.|github\.com\/)/i;
type Scores = Record<string, Score | null>;

const SEGMENT_CLASS: Record<Segment, string> = {
    bad: 'bg-bad',
    warn: 'bg-warn',
    ai: 'bg-ai',
    empty: 'bg-line2',
};

function Meter({ segments, pulse }: { segments: Segment[]; pulse?: boolean }) {
    return (
        <span className={`flex h-1.5 w-[84px] gap-[3px] sm:w-[150px] ${pulse ? 'animate-pulse' : ''}`} aria-hidden>
            {segments.map((s, i) => (
                <i key={i} className={`flex-1 rounded-[3px] ${SEGMENT_CLASS[s]}`} />
            ))}
        </span>
    );
}

const EMPTY_METER: Segment[] = Array(6).fill('empty');

function LegendDot({ className, label }: { className: string; label: string }) {
    return (
        <span className="inline-flex items-center gap-1.5">
            <i className={`size-1.5 rounded-full ${className}`} />
            {label}
        </span>
    );
}

export function RepoPicker({ onSelect }: { onSelect: (repo: Repo) => void }) {
    const [repos, setRepos] = useState<Repo[] | null>(null);
    const [error, setError] = useState(false);
    const [query, setQuery] = useState('');
    const [focusedIndex, setFocusedIndex] = useState(0);
    const [fresh, setFresh] = useState<Scores>({});
    const [intro, setIntro] = useState(true);
    const keyMoved = useRef(false);
    const listRef = useRef<HTMLDivElement>(null);
    const listId = useId();
    const optionId = (idx: number) => `${listId}-opt-${idx}`;

    useEffect(() => {
        document.title = 'Pick a repository · GitReady';
    }, []);

    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        listRepos()
            .then(setRepos)
            .catch(() => setError(true));
    }, [attempt]);

    const retry = () => {
        setError(false);
        setRepos(null);
        setAttempt((n) => n + 1);
    };

    const cached = useMemo(() => {
        const hits: Scores = {};
        for (const r of repos ?? []) {
            const hit = cachedScore(r.full_name);
            if (hit) hits[r.full_name] = hit;
        }
        return hits;
    }, [repos]);
    const scores = useMemo(() => ({ ...cached, ...fresh }), [cached, fresh]);

    useEffect(() => {
        if (!repos) return;
        let cancelled = false;
        const queue: Repo[] = [];
        repos.forEach((r, i) => {
            if (i < SCORED_REPOS && !cachedScore(r.full_name)) queue.push(r);
        });

        async function worker() {
            for (let r = queue.shift(); r && !cancelled; r = queue.shift()) {
                let score: Score | null = null;
                try {
                    score = scoreOf(await fetchAudit(r.full_name));
                    cacheScore(r.full_name, score);
                } catch {
                    score = null;
                }
                if (!cancelled) setFresh((prev) => ({ ...prev, [r.full_name]: score }));
            }
        }
        for (let i = 0; i < SCORE_CONCURRENCY; i += 1) void worker();

        return () => {
            cancelled = true;
        };
    }, [repos]);

    const groups = useMemo(() => {
        if (!repos) return { needsWork: [], clean: [] };
        return groupRepos(matchRepos(repos, query), scores);
    }, [repos, query, scores]);

    useEffect(() => {
        if (!repos) return;
        const t = setTimeout(() => setIntro(false), 900);
        return () => clearTimeout(t);
    }, [repos]);

    const flat = useMemo(() => [...groups.needsWork, ...groups.clean], [groups]);
    const focused = Math.min(focusedIndex, Math.max(0, flat.length - 1));

    useEffect(() => {
        if (!keyMoved.current) return;
        keyMoved.current = false;
        listRef.current?.querySelector('[data-focused="true"]')?.scrollIntoView({ block: 'nearest' });
    }, [focused]);

    function move(next: number) {
        keyMoved.current = true;
        setFocusedIndex(Math.max(0, Math.min(next, flat.length - 1)));
    }

    function handleKey(e: KeyboardEvent<HTMLInputElement>) {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            move(focused + 1);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            move(focused - 1);
        } else if (e.key === 'PageDown') {
            e.preventDefault();
            move(focused + PAGE_STEP);
        } else if (e.key === 'PageUp') {
            e.preventDefault();
            move(focused - PAGE_STEP);
        } else if (e.key === 'Enter' && flat[focused]) {
            e.preventDefault();
            onSelect(flat[focused]);
        }
    }

    function renderRow(repo: Repo, idx: number) {
        const [owner] = repo.full_name.split('/');
        const score = scores[repo.full_name];
        const failed = score === null;
        const scored = !!score;
        const pending = !scored && !failed && repos!.indexOf(repo) < SCORED_REPOS;
        const clean = scored && score.total === 0;
        const isFocused = idx === focused;
        const time = relativeTime(repo.pushed_at);

        return (
            <div
                key={repo.id}
                id={optionId(idx)}
                role="option"
                aria-selected={isFocused}
                data-focused={isFocused}
                onClick={() => onSelect(repo)}
                onMouseEnter={() => setFocusedIndex(idx)}
                style={intro ? ({ '--i': Math.min(idx, MAX_STAGGER) } as React.CSSProperties) : undefined}
                className={`${intro ? 'motion-rise ' : ''}mx-1.5 flex h-[54px] w-[calc(100%-0.75rem)] cursor-pointer items-center gap-3 rounded-[9px] px-3 text-left text-sm sm:px-[18px] ${
                    isFocused ? 'bg-acc-soft ring-1 ring-inset ring-acc-line' : ''
                } ${clean ? 'text-mute' : 'text-text'}`}
            >
                <span className="flex min-w-0 flex-1 flex-col gap-px">
                    <span className="truncate">{repo.name}</span>
                    <small className="truncate text-xs text-faint">
                        {[owner, repo.default_branch, repo.private ? 'private' : null].filter(Boolean).join(' · ')}
                    </small>
                </span>
                <Meter segments={scored ? meterOf(score) : EMPTY_METER} pulse={pending} />
                <span
                    className={`w-8 text-right tabular-nums sm:w-[54px] ${
                        clean ? 'font-medium text-acc-txt' : 'font-semibold'
                    }`}
                >
                    {scored ? (clean ? '✓' : score.total) : failed ? '—' : pending ? '…' : ''}
                </span>
                <span className="w-7 text-right text-xs text-faint sm:w-10">{time}</span>
            </div>
        );
    }

    let body;
    if (error) {
        body = (
            <div className="flex items-center justify-between gap-3 px-[18px] py-5 text-sm">
                <span className="text-bad">Could not load your repositories.</span>
                <Button variant="secondary" size="sm" onClick={retry}>
                    Retry
                </Button>
            </div>
        );
    } else if (!repos) {
        body = (
            <div className="flex items-center gap-2.5 px-[18px] py-5 text-sm text-mute">
                <Loader2 className="size-4 animate-spin text-faint" />
                Fetching your repositories…
            </div>
        );
    } else if (repos.length === 0) {
        body = <p className="px-[18px] py-5 text-sm text-mute">No repositories on this account yet.</p>;
    } else if (flat.length === 0) {
        const pasted = isDemo && PASTED_LINK.test(query.trim());
        body = (
            <div className="motion-fade flex min-h-[200px] flex-col items-center justify-center gap-1 px-[18px] py-8 text-center">
                <p className="text-[15px] text-text">
                    {pasted ? 'Opening other repos is not available in the demo' : <>No repo matches &ldquo;{query.trim()}&rdquo;</>}
                </p>
                <p className="text-sm text-mute">
                    {pasted ? 'Pick one of the sample repos, or clear the search.' : 'Check the spelling, or paste a full GitHub link.'}
                </p>
            </div>
        );
    } else {
        body = (
            <div
                ref={listRef}
                id={listId}
                role="listbox"
                aria-label="Repositories"
                className="no-scrollbar max-h-[min(52vh,430px)] overflow-y-auto pb-2"
            >
                {groups.needsWork.length > 0 && (
                    <>
                        <div role="presentation" className="flex justify-between px-[18px] pb-1.5 pt-3 text-[11.5px] uppercase tracking-[0.06em] text-faint">
                            <span>Needs work</span>
                            <span>Issues</span>
                        </div>
                        {groups.needsWork.map((r, i) => renderRow(r, i))}
                    </>
                )}
                {groups.clean.length > 0 && (
                    <>
                        <div role="presentation" className="px-[18px] pb-1.5 pt-4 text-[11.5px] uppercase tracking-[0.06em] text-faint">
                            Clean
                        </div>
                        {groups.clean.map((r, i) => renderRow(r, groups.needsWork.length + i))}
                    </>
                )}
            </div>
        );
    }

    return (
        <>
            <div
                aria-hidden
                className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[520px] bg-cover bg-[center_58%] opacity-[var(--art-opacity)][-webkit-mask-image:linear-gradient(180deg,#000_10%,transparent)] [mask-image:linear-gradient(180deg,#000_10%,transparent)]"
                style={{ backgroundImage: 'var(--art)' }}
            />
            <div className="relative z-10 flex w-full max-w-[680px] flex-col pb-10 pt-8 sm:pt-[72px] motion-rise">
                <h1 className="mb-6 text-center font-serif text-[34px] leading-tight text-text sm:mb-[26px] sm:text-[42px]">
                    Pick a repo to clean up
                </h1>
                <div className="overflow-hidden rounded-[14px] border border-line2 bg-panel shadow-float">
                    <label className="flex h-14 items-center gap-3 border-b border-line px-[18px] text-[15px] focus-within:bg-acc-soft focus-within:shadow-[inset_0_-2px_0_var(--acc)]">
                        <Search className="size-4 shrink-0 text-faint" />
                        <input
                            type="text"
                            role="combobox"
                            aria-expanded={flat.length > 0}
                            aria-controls={flat.length > 0 ? listId : undefined}
                            aria-activedescendant={flat.length > 0 ? optionId(focused) : undefined}
                            aria-autocomplete="list"
                            value={query}
                            onChange={(e) => {
                                setQuery(e.target.value);
                                setFocusedIndex(0);
                            }}
                            onKeyDown={handleKey}
                            placeholder="Search, or paste a GitHub link"
                            aria-label="Search repositories"
                            className="h-full min-w-0 flex-1 bg-transparent text-text caret-acc outline-none placeholder:text-faint"
                            autoFocus
                            autoComplete="off"
                            spellCheck={false}
                        />
                    </label>
                    {body}
                    <div className="flex items-center justify-between gap-3 border-t border-line px-[18px] py-3 text-xs text-faint">
                        <span className="hidden items-center gap-1.5 [@media(hover:hover)_and_(pointer:fine)]:flex">
                            <Kbd>↑</Kbd>
                            <Kbd>↓</Kbd>
                            move
                            <Kbd className="ml-2">↵</Kbd>
                            open
                        </span>
                        <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                            <LegendDot className="bg-bad" label="messages" />
                            <LegendDot className="bg-warn" label="authors" />
                            <LegendDot className="bg-ai" label="AI trailers" />
                        </span>
                    </div>
                </div>
            </div>
        </>
    );
}
