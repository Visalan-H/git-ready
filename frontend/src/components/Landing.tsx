import { useEffect } from 'react';
import { enterDemo } from '../lib/demo';
import { loginError, startLogin } from '../lib/auth';
import { loginErrorMessage } from '../lib/loginError';
import { Button } from './ui/button';

type Row = { sha: string; old?: string; next: string; removed?: boolean };

const ROWS: Row[] = [
    { sha: '9a1f02c', old: 'wip', next: 'feat(auth): add password login' },
    { sha: 'b7c1e9d', old: 'asdf', next: 'fix(api): redact tokens in logs' },
    { sha: 'e5f6a7b', old: 'Co-authored-by: Claude', next: 'removed', removed: true },
    { sha: '0b1c2d3', next: 'docs: explain the restore flow' },
];

function GitHubMark() {
    return (
        <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
            <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
            />
        </svg>
    );
}

function ProductWindow() {
    return (
        <figure className="w-full max-w-[860px] overflow-hidden rounded-xl border border-line2 bg-panel shadow-float font-mono">
            <div className="flex h-10 items-center gap-2 border-b border-line px-3 sm:px-4 text-[12.5px] text-mute">
                <span className="hidden sm:inline">visalan-h /</span>
                <b className="font-medium text-text">portfolio</b>
                <span className="ml-auto text-acc-txt">● 3 fixed</span>
            </div>
            {ROWS.map((r, i) => (
                <div
                    key={r.sha}
                    className={`flex items-center gap-2 sm:gap-3.5 h-12 sm:h-[54px] px-3 sm:px-[22px] text-[12px] sm:text-[13.5px] ${
                        i < ROWS.length - 1 ? 'border-b border-line' : ''
                    }`}
                >
                    <span className="w-14 sm:w-16 shrink-0 text-[11px] sm:text-xs text-faint">{r.sha}</span>
                    {r.old && (
                        <>
                            <span className="shrink-0 text-bad line-through opacity-80">{r.old}</span>
                            <span className="text-faint" aria-hidden="true">→</span>
                        </>
                    )}
                    <span className={`truncate ${r.removed || !r.old ? 'text-mute' : 'text-text'}`}>{r.next}</span>
                </div>
            ))}
            <figcaption className="sr-only">Example rewrite of three commits</figcaption>
        </figure>
    );
}

const LANDING_TITLE = 'GitReady: fix your GitHub commit history';

export function Landing() {
    const error = loginErrorMessage(loginError());

    useEffect(() => {
        document.title = LANDING_TITLE;
    }, []);

    return (
        <div className="w-full flex-1 px-3 sm:px-4 pb-3 sm:pb-4 flex">
            <section
                className="relative w-full overflow-hidden rounded-2xl border border-line flex flex-col items-center gap-8 sm:gap-8 px-4 pt-14 sm:pt-[clamp(2.5rem,8vh,6rem)] pb-8 sm:pb-8 bg-cover bg-[position:center_62%] text-hero-ink"
                style={{ backgroundImage: 'var(--art)' }}
            >
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent from-40% to-bg opacity-55"
                />

                <div className="relative z-10 flex flex-col items-center text-center">
                    <h1 style={{ '--i': 0 } as React.CSSProperties} className="motion-rise font-serif font-medium text-[38px] sm:text-[52px] lg:text-[62px] leading-[1.1] text-balance">
                        Rewrite history.
                        <br />
                        Like it never happened.
                    </h1>
                    <p style={{ '--i': 1 } as React.CSSProperties} className="motion-rise mt-4 text-base sm:text-lg opacity-85">
                        Fix vague messages, wrong emails and AI co-authors.
                    </p>

                    <div style={{ '--i': 2 } as React.CSSProperties} className="motion-rise mt-7 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
                        <Button size="md" onClick={startLogin} className="h-11 px-5 text-[15px] gap-2.5">
                            <GitHubMark />
                            Sign in with GitHub
                        </Button>
                        <Button
                            variant="secondary"
                            size="md"
                            onClick={enterDemo}
                            className="h-11 px-5 text-[15px] border-glass-line bg-glass text-hero-ink backdrop-blur-md hover:bg-glass-hover"
                        >
                            Try the demo
                        </Button>
                    </div>

                    {/* An error takes the notice's line, so the hero keeps its height. */}
                    {error ? (
                        <p role="alert" className="mt-3 flex items-center gap-1.5 text-xs font-medium">
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-bad" />
                            {error}
                        </p>
                    ) : (
                        <p className="mt-3 text-xs opacity-80">
                            GitHub will ask for full repo access. GitReady needs it to rewrite history.
                        </p>
                    )}
                </div>

                <div style={{ '--i': 4 } as React.CSSProperties} className="motion-rise relative z-10 w-full flex justify-center text-text">
                    <ProductWindow />
                </div>
            </section>
        </div>
    );
}
