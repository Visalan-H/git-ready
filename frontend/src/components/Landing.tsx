import { ArrowRight } from 'lucide-react';
import { startLogin } from '../lib/auth';
import { Button } from './ui/button';
import { buttonClasses } from './ui/button-classes';

type Row = { sign: '+' | '−' | '~' | '·'; sha: string; before?: string; message: string; label: string };

// A static example of the workspace, shown rising out of the hero.
const ROWS: Row[] = [
    { sign: '+', sha: '9a1f02c', before: 'asdf', message: 'feat(auth): add password login form', label: 'fixed' },
    { sign: '+', sha: 'b7c1e9d', before: 'more stuff', message: 'fix(api): stop leaking tokens in logs', label: 'fixed' },
    { sign: '−', sha: 'e5f6a7b', message: 'FINALLY WORKING', label: 'vague' },
    { sign: '~', sha: 'f6a7b8c', message: 'refactor: split the worker client', label: 'AI trailer' },
    { sign: '·', sha: '0b1c2d3', message: 'docs: explain the restore flow', label: 'clean' },
    { sign: '·', sha: '3e4f5a6', message: 'test: cover the restore lease', label: 'clean' },
];

const TONE: Record<Row['sign'], string> = {
    '+': 'text-accent-text',
    '−': 'text-danger',
    '~': 'text-warn',
    '·': 'text-faint',
};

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
        <figure className="relative z-10 mx-auto w-full max-w-[900px] overflow-hidden rounded-xl border border-line bg-surface font-mono shadow-[var(--shadow)]">
            <div className="flex h-11 items-center gap-2.5 border-b border-line px-4 text-[13px] text-mute">
                <span>you /</span>
                <b className="font-medium text-fg">portfolio</b>
                <span className="text-faint">main</span>
                <span className="ml-auto text-xs text-accent-text">● 2 fixes staged</span>
            </div>
            <ul className="px-4 py-2 sm:px-8 sm:py-3">
                {ROWS.map((row) => (
                    <li
                        key={row.sha}
                        className="grid min-h-14 grid-cols-[20px_1fr_auto] items-center gap-x-3 border-b border-line py-2 text-[13px] last:border-b-0 sm:grid-cols-[28px_80px_1fr_90px]"
                    >
                        <span className={row.sign === '+' ? 'text-add' : TONE[row.sign]} aria-hidden="true">
                            {row.sign}
                        </span>
                        <span className="hidden text-xs text-faint sm:inline">{row.sha}</span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                            {row.before && (
                                <s className="truncate text-[11.5px] text-del opacity-90">{row.before}</s>
                            )}
                            <span className={`truncate ${row.label === 'clean' ? 'text-mute' : 'text-fg'}`}>
                                {row.message}
                            </span>
                        </span>
                        <span className={`text-right text-[11.5px] ${TONE[row.sign]}`}>{row.label}</span>
                    </li>
                ))}
            </ul>
            <figcaption className="sr-only">An example commit log, cleaned up in GitReady</figcaption>
        </figure>
    );
}

const STEPS = [
    {
        id: 'how',
        tag: 'Audit',
        title: 'See what reads badly',
        text: 'Vague messages, stray emails and AI trailers, found in seconds.',
        panel: (
            <div className="font-mono text-[13px]">
                {[
                    ['vague messages', '7', 'text-danger'],
                    ['AI co-author trailers', '2', 'text-warn'],
                    ['unlinked emails', '1', 'text-warn'],
                ].map(([label, n, tone]) => (
                    <div key={label} className="flex justify-between border-b border-line py-3 last:border-b-0">
                        <span>{label}</span>
                        <span className={tone}>{n}</span>
                    </div>
                ))}
            </div>
        ),
    },
    {
        id: 'fix',
        tag: 'Fix',
        title: 'Fix it in one place',
        text: 'Edit each commit, or rewrite them all from their diffs.',
        panel: (
            <div className="font-mono text-[13px] leading-8">
                <s className="block text-del">fix again</s>
                <span>fix(auth): handle expired sessions</span>
            </div>
        ),
    },
    {
        id: 'safety',
        tag: 'Push',
        title: 'Push with a way back',
        text: 'Every push saves a restore point. Or download it and push yourself.',
        panel: (
            <div className="font-mono text-[13px] leading-8 text-mute">
                <span className="block truncate">refs/backup/main-1717500000000</span>
                <span className="text-accent-text">✓ restore available</span>
            </div>
        ),
    },
];

export function Landing({ error }: { error: string | null }) {
    return (
        <div className="w-full">
            <section className="px-3 sm:px-4" aria-labelledby="hero-title">
                <div className="hero-art relative overflow-hidden rounded-2xl border border-line">
                    <div className="relative z-10 px-5 pb-10 pt-16 text-center text-[var(--hero-ink)] sm:pt-28 lg:pt-32">
                        <h1
                            id="hero-title"
                            className="font-display-heading text-balance text-[40px] sm:text-[52px] lg:text-[62px] [text-shadow:0_2px_30px_rgb(0_0_0/0.25)]"
                        >
                            Ship a git history
                            <br className="hidden sm:inline" /> worth reading
                        </h1>
                        <p className="mx-auto mt-4 max-w-xl text-base opacity-90 sm:text-lg">
                            Fix vague commits, wrong authors and AI trailers. Undo anytime.
                        </p>
                        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                            <Button size="lg" onClick={startLogin}>
                                <GitHubMark />
                                Continue with GitHub
                                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </Button>
                            <a
                                href="#how"
                                className={buttonClasses({
                                    variant: 'secondary',
                                    size: 'lg',
                                    className:
                                        'border-white/20 bg-[rgb(10_10_14/0.55)] text-white backdrop-blur-md hover:bg-[rgb(10_10_14/0.7)]',
                                })}
                            >
                                How it works
                            </a>
                        </div>
                        {error && (
                            <p role="alert" className="mx-auto mt-4 w-fit rounded-md bg-[rgb(10_10_14/0.7)] px-3 py-1.5 text-sm text-white">
                                Login failed: {error}
                            </p>
                        )}
                    </div>
                    <div className="relative px-3 sm:px-10">
                        <div className="translate-y-6 sm:translate-y-10">
                            <ProductWindow />
                        </div>
                    </div>
                </div>
            </section>

            <div className="relative mx-auto max-w-[1100px] px-5 pt-20 sm:px-8 sm:pt-28">
                <div
                    aria-hidden="true"
                    className="absolute bottom-0 left-[26px] top-0 w-0.5 bg-[linear-gradient(180deg,transparent,var(--line)_6%,var(--line)_94%,transparent)] sm:left-[50px]"
                />
                {STEPS.map((step) => (
                    <section
                        key={step.id}
                        id={step.id}
                        aria-labelledby={`${step.id}-title`}
                        className="relative grid scroll-mt-20 items-center gap-8 pb-20 pl-10 sm:pb-28 sm:pl-24 md:grid-cols-2 md:gap-16"
                    >
                        <span
                            aria-hidden="true"
                            className="absolute left-[-1px] top-1.5 h-4 w-4 rounded-full border-2 border-accent-text bg-bg shadow-[0_0_0_6px_var(--bg)] sm:left-[11px]"
                        />
                        <div>
                            <span className="inline-block rounded-md bg-accent-soft px-2 py-1 text-xs text-accent-text">
                                {step.tag}
                            </span>
                            <h2
                                id={`${step.id}-title`}
                                className="font-display-heading mt-4 text-[32px] sm:text-[40px]"
                            >
                                {step.title}
                            </h2>
                            <p className="mt-3 max-w-md text-base leading-relaxed text-mute">{step.text}</p>
                        </div>
                        <div className="panel px-6 py-5">{step.panel}</div>
                    </section>
                ))}
                <section className="relative pb-24 pt-4 text-center sm:pb-32" aria-labelledby="end-title">
                    <h2 id="end-title" className="font-display-heading text-[34px] sm:text-[46px]">
                        Make the log match the work
                    </h2>
                    <div className="mt-8 flex justify-center">
                        <Button size="lg" onClick={startLogin}>
                            Clean up a repo
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                    </div>
                    <p className="mt-4 text-xs text-faint">
                        Read and write repo access. A restore point is saved before every push.
                    </p>
                </section>
            </div>

            <footer className="mx-auto flex max-w-[1100px] flex-col gap-2 border-t border-line px-5 py-7 text-[13px] text-faint sm:flex-row sm:justify-between sm:px-8">
                <span>GitReady</span>
                <span>Only repos you own · Nothing moves until you confirm</span>
            </footer>
        </div>
    );
}
