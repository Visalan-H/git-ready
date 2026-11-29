<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/brand/gitready-logo-dark.png">
  <img alt="GitReady" src="frontend/public/brand/gitready-logo-light.png" width="480">
</picture>

# Git-Ready

**Clean up your commit history before a recruiter reads it.**

Your code is good. Your commit log says `asdf`, `fix`, `wip`, `fix again` — and half of it doesn't even count toward your contribution graph because it was authored under an old work email.

Git-Ready finds what's wrong and fixes it, from your browser, without a single `rebase -i`.

---

## The problem

You link three repos on your resume. This is what the hiring manager opens:

```
a3f9c21  asdf
7e21b04  fix
c1d0f8a  wip
9b4e2f1  Update README.md
2f8c194  fix again
```

Every commit at 2 a.m., authored as `vh@oldjob.com`, so your contribution graph is empty for the months you actually worked hardest.

Git makes the two most-regretted parts of a commit — its **message** and its **timestamp** — the hardest things to change afterward. The operations are mechanical. The tooling is not.

## What Git-Ready does

**It audits first.** You don't have to know what's wrong. Connect a repo and Git-Ready scans your last 100 commits and ranks the problems. The email and name checks skip every commit GitHub links to another account, so a collaborator's or a bot's linked commits are never flagged as yours:

| It finds | It tells you |
|---|---|
| Commits authored under an unlinked email | "23 commits aren't counting toward your contributions" |
| Vague messages | "12 commits say `wip`, `fix`, or `update`" |
| GitHub web-editor defaults | "4 commits keep GitHub's default message" |
| Inconsistent author names | "You appear as `visalan`, `Visalan H`, and `vh`" |
| Repeated messages | "6 consecutive commits repeat the same message" |
| No commit convention | "Messages do not follow a convention" |

**It starts with your messiest repo.** The repo picker scores your most recent repos in the background and puts an issue meter on each row. Red is messages, amber is authors and emails, and violet (blue in the light theme) is AI co-author trailers. Repos with work to do sit on top, clean ones below. Type to filter, or paste a GitHub link or `owner/name` and press Enter. Up and Down move, Enter opens.

**Then you work through a fix queue, one row per commit.** The workspace opens on "To fix" with a progress bar and a count of what is left. The sidebar lists each problem with how many you have fixed, and a click filters the list to it. A row opens in place when you click it or press Enter.

| Key | Action |
|---|---|
| J / K, or Down / Up | Move between rows |
| Enter | Open or close the row |
| Tab | Accept the suggestion |
| S | Squash |
| X | Select for bulk edit |
| Esc | Close the row |
| Ctrl/Cmd + Z | Undo the last change |

Keys stay quiet while you type in a field.

- **Rewrite messages with the diff a click away.** You don't remember what `wip` did, so each row opens its own diff and can ask for a suggested Conventional Commit message drawn from it. The suggestion shows as ghost text after what you typed, and Tab accepts it. It is never applied for you. Long messages fold to their subject line and open when you need the body.
- **Change the author on any commit.** Click the name on a row to pick an identity already in the history, type a GitHub username to fill in that account's name and noreply email, or type a name and email by hand. Select several rows to set one author on all of them, which is also how you merge `visalan`, `Visalan H`, and `vh` into one. The committer follows the author, so an old work email doesn't survive as the committer.
- **Fix dates in place or in bulk.** Each row has its own date picker. Select a set of commits to shift them by an hour or a day, or re-tag them into another timezone to fix the classic IST misconfiguration in one move. A contribution preview shows the graph before and after.
- **Fold `fix`, `fix`, `fix again` into one commit.** Squash folds a commit into its child and notes what it absorbed.
- **Fix all for me.** One button rewrites every vague message and strips AI co-author trailers like `Co-authored-by: Claude <noreply@anthropic.com>` while keeping the human ones. A trailer counts as AI only by its bot email address, so a person named Devin or Cursor keeps their credit. GitHub caches the contributors list until the default branch is renamed, so after any push that changes an author, squashes a commit, or strips an AI co-author, Git-Ready renames the branch, waits 10 seconds, and renames it back. The review page says so before it happens.
- **Undo any change.** Every staged change is one step on an undo stack. Press Ctrl+Z or use the Undo button on the toast that appears after each change. Pushing, restoring or switching repo clears the stack.
- **Review on a full page.** "Before and after" shows your history now beside your history after the push. Changed rows are tinted, unchanged rows are faint, and squashed rows say so. A side card lists up to four short facts about the push, each with a "?" for the detail, and a Verified-badge count when the push would drop any.
- **Hold to push.** A force-push needs a deliberate hold: keep the button pressed, or hold Space or Enter, for one second. Once it starts, the card turns into a live list of steps (backup saved, cloned, rewriting, push, refresh contributors) with the time each took, and it tells you it is safe to leave the page. When it finishes, **Undo push** opens that push's backup, ready to restore.
- **Or hand you the file.** "Download instead" builds the fixed history as a zip or a git bundle for you to push yourself. The download path never touches GitHub, and its zip includes a script that signs the rewritten commits with your own key, so they stay Verified.

## Safety is the feature

Every rewrite is a force-push. Git-Ready is built as if you'll want it back:

- **The restore point lands in the same push as the rewrite** — `refs/backup/<branch>-<timestamp>`, in your repo, or `<branch>-<timestamp>-restore` when a restore cut it. The push is atomic: both refs move or neither does, so there is no moment where your history has changed and the backup doesn't exist yet. Rolling back is one click.
- **Rolling back is itself undoable.** The Backups view is a timeline: "Live on GitHub" on top, then one node per restore point. Pick one and hold "Hold to restore" for a second. A restore saves the state it replaced as a new restore point before it moves anything, so changing your mind twice costs nothing.
- **Backups on a public repo are public.** Anyone can list and download a backup ref, and it keeps your old messages and emails reachable. The review page warns about this, and the Backups view has a Delete button on each backup.
- **Nothing applies until the last step.** The rewrite happens in a throwaway clone on the server; a failure or a closed tab leaves nothing half-applied and nothing to undo.
- **Head-moved detection.** If you pushed from your laptop while the tab sat open, the rewrite is rejected — Git-Ready pushes with `--force-with-lease`, so GitHub itself verifies your branch hasn't moved. It isn't a hopeful re-read that a race could slip through.
- **Your file contents are never touched.** Only messages, authors, and dates are rebuilt; every commit keeps its original tree, so a rewrite provably cannot change a single line of your code.
- **Protected branches are respected.** Before a push or a restore, Git-Ready asks GitHub whether the branch blocks force pushes, through classic protection or a ruleset, and stops with a plain message if it does. It will never offer to turn the rule off.
- **Your GitHub token never reaches your browser.** It's encrypted at rest and used only server-side; your browser holds nothing but a session cookie referencing it. Logging out ends every session on your account and revokes the token at GitHub; signing in again mints a new one. **Disconnect GitHub** goes further: it also deletes your account, so Git-Ready keeps no way to act on your behalf.
- **Restore points live in your repo, not ours.** The only thing Git-Ready stores about you is your GitHub account record and the encrypted token needed to act on your behalf. No commit content, no history, no analytics.

## Try it without signing in

"Try a demo repo" on the landing page opens the whole app on canned data. No login, no GitHub, and no request leaves the page. Pushes and restores are simulated and finish at once. A "Demo" chip in the top bar has an exit back to the landing page. The same mode is at `?demo` on any build.

## Look and feel

Two themes share one set of colors. **Railway** is the dark theme, violet on near-black. **Paper** is the light theme, terracotta on warm cream. The sun and moon button in the top bar switches them, and the new theme washes in from the top-left corner. The art behind the landing page and the repo picker is one lake scene, under a sun by day and a moon by night, so the switch reads as the hour changing. The choice is remembered. Headings are IBM Plex Serif, text is Inter, and code, shas and commit messages are JetBrains Mono, all served from the app itself. On a phone the sidebar becomes a row of pills under the top bar.

## What it won't do

Git-Ready corrects history. It doesn't manufacture it.

There's no empty-commit generator, no contribution-graph art, no "fill my gaps." Backdating commits that predate your GitHub account **is** supported — because migrating a real 2023 project from GitLab and preserving its real dates is accurate, and flattening them to the push date is the distortion. Inventing activity that never happened is not, and it's trivially detectable anyway: a repo's `created_at` can't be backdated.

Copy throughout says *fix*, *correct*, *clean up*. Never *boost* or *improve your graph*.

## Status

The v1 feature set is in. Connect a repo and Git-Ready audits the
last 100 commits, ranks what's wrong, and lets you rewrite a message with the diff in
mind, apply it as a leased force-push, and roll it back from the restore point cut in
that same push. Login, audit, edit, apply, and undo all run from the browser with a
live progress stream. Dates edit per commit or in bulk with a before/after
contribution preview, any commit can pull an LLM-suggested message from its own diff,
and you can change the author on any commit, squash a run of commits, and stage the
recommended fixes in one move. That is the v1 feature set.

The full write path, including the clone, the leased push, restore points, and a real
stale-lease rejection, has been run end to end against a live GitHub repository. See
[Testing](#testing).

| Milestone | |
|---|---|
| **M0** — Auth: OAuth round-trip, session, logout, disconnect+revoke, repo list | ✅ done |
| **M1** — Read path, worker + dispatch, restore points, restore UI | ✅ done |
| **M2** — First safe write: edit one message, apply, review, undo | ✅ done |
| **M3** — Dates: per-commit picker, bulk shift and timezone re-tag, heatmap preview | ✅ done |
| **M4** — LLM message suggestions with the diff pane | ✅ done |
| **M5** — Squash, per-commit and bulk author edits, Portfolio Prep preset | ✅ done |

Numbering matches [PRD.md](./PRD.md) §7, which is the source of truth for milestone
status — this table is the same roadmap, just in plainer language.

M1 shipped before M2, always: shipping edit before undo is how you earn a bug report
titled "it deleted my history." M2 was the one that mattered most after that. It
proves the whole spine, read through rollback, on the simplest possible edit.
Everything after it is widening.

## Running it locally

Requires [Bun](https://bun.sh) and a [GitHub OAuth App](https://github.com/settings/developers) with the callback URL `http://localhost:3000/api/auth/github/callback`.

Also requires:

- **`git` 2.32 or newer on the worker's PATH.** Rewrites run as real git commands against a temporary clone, and the worker checks for it at boot and refuses to start without it. The API never shells out to git at all.
- **`zip` on the worker's PATH** for download mode. The Docker image installs it.
- A MongoDB connection string (Atlas free tier is fine) — needed by the API only.

Three services. The API and the worker share no configuration — the only thing that
has to match between them is `WORKER_SHARED_SECRET`.

```bash
# api — deploys to Vercel
cd backend && bun install
cp .env.example .env    # client id + secret, MONGODB_URI, JWT_SECRET, ENCRYPTION_KEY,
                        # ENCRYPTION_SALT, WORKER_URL, WORKER_SHARED_SECRET,
                        # and GROQ_API_KEY (optional; without it suggestions are off)
bun run dev

# worker — runs on a VM under Docker: `docker compose --profile cloudflare up -d`
# on Azure, `--profile oracle` on Oracle; plain bun is fine locally
cd worker && bun install
cp .env.example .env    # WORKER_SHARED_SECRET (same value as the API's), FRONTEND_URL
bun run dev

# frontend — deploys to Vercel; vercel.json serves index.html on every path
cd frontend && bun install
echo "VITE_API_URL=http://localhost:3000" > .env
bun run dev
```

Open http://localhost:5173. Add `?demo` to the URL to load the workspace with canned data and no backend. In dev, `?mock` does the same, and `?mock=stuck` or `?mock=forbidden` previews the contributors notices.

## Testing

Each package runs its own suite with `bun test`, and none of them need the network.

```bash
cd backend && bun test     # audit, suggestions, GitHub and worker clients, every controller, auth
cd worker && bun run test  # job registry, git guards, HTTP layer, full pipeline on a local remote,
                           # then test/restore.sh for the raw push and restore semantics
cd frontend && bun test    # dates, message folding, authors, AI trailers, undo history, picker meters,
                           # fix queue, job steps, hold timing
```

The worker's pipeline tests clone, rewrite, push, and restore against a local bare
repository. A local remote can't show how GitHub itself behaves, so a separate live run
does that. It creates a private repo on the token owner's account, then runs a rewrite,
a download, a real stale-lease rejection, and a restore:

```bash
cd worker && GITHUB_TOKEN=$(gh auth token) bun run test:live
```

It leaves the repo in place and prints its name, so you can inspect it and delete it by hand.

## Built with

React 19 · Vite · TypeScript · Tailwind v4 · IBM Plex Serif, Inter and JetBrains Mono (fontsource) · Express 5 · Bun · MongoDB · git · Docker · Caddy

Architecture, auth flow, and the rewrite algorithm are documented in [PRD.md](./PRD.md).

---

Built by Visalan H.
