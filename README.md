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

**It audits first.** You don't have to know what's wrong. Connect a repo and Git-Ready scans your last 50 commits and ranks the problems:

| It finds | It tells you |
|---|---|
| Commits authored under an unlinked email | "23 commits aren't counting toward your contributions" |
| Vague messages | "12 commits say `wip`, `fix`, or `update`" |
| GitHub web-editor defaults | "4 commits say `Update README.md`" |
| Off-hours clustering | "9 commits are timestamped between 1–5 a.m." |
| Inconsistent author names | "You appear as `visalan`, `Visalan H`, and `vh`" |
| `fix` → `fix` → `fix again` chains | "6 consecutive commits touch only `index.js`" |

**Then it gives you a flow built for that one problem.**

- **Rewrite messages with the diff in front of you.** You don't remember what `wip` did — so the patch sits on the left, and a suggested Conventional Commit message sits on the right. Every suggestion needs your explicit accept. Your name goes on these messages.
- **Fix dates on a timeline, not in 50 date pickers.** Drag a commit. Box-select a cluster and shift it. Type `+5:30` to fix the classic IST misconfiguration in one move. Watch a live before/after contribution heatmap as you go.
- **Push it for you, or hand you the file.** Apply the rewrite as a leased force-push, or download the fixed history as a zip or a git bundle and push it yourself. The download path never touches GitHub.
- **Review as `git log`.** Before and after, side by side, in the format you already read faster than any table.

## Safety is the feature

Every rewrite is a force-push. Git-Ready is built as if you'll want it back:

- **The restore point lands in the same push as the rewrite** — `refs/backup/<branch>-<timestamp>`, in your repo. The push is atomic: both refs move or neither does, so there is no moment where your history has changed and the backup doesn't exist yet. Rolling back is one click.
- **Rolling back is itself undoable.** A restore saves the state it replaced as a new restore point before it moves anything, so changing your mind twice costs nothing.
- **Nothing applies until the last step.** The rewrite happens in a throwaway clone on the server; a failure or a closed tab leaves nothing half-applied and nothing to undo.
- **Head-moved detection.** If you pushed from your laptop while the tab sat open, the rewrite is rejected — Git-Ready pushes with `--force-with-lease`, so GitHub itself verifies your branch hasn't moved. It isn't a hopeful re-read that a race could slip through.
- **Your file contents are never touched.** Only message and timestamp fields are rebuilt; every commit keeps its original tree, so a rewrite provably cannot change a single line of your code.
- **Protected branches are respected.** It'll tell you the branch is protected. It will never offer to turn the rule off.
- **Your GitHub token never reaches your browser.** It's encrypted at rest and used only server-side; your browser holds nothing but a session cookie referencing it. Logging out ends the session. **Disconnect GitHub** goes further — it revokes the token at GitHub and deletes your account, so Git-Ready keeps no way to act on your behalf.
- **Restore points live in your repo, not ours.** The only thing Git-Ready stores about you is your GitHub account record and the encrypted token needed to act on your behalf. No commit content, no history, no analytics.

## What it won't do

Git-Ready corrects history. It doesn't manufacture it.

There's no empty-commit generator, no contribution-graph art, no "fill my gaps." Backdating commits that predate your GitHub account **is** supported — because migrating a real 2023 project from GitLab and preserving its real dates is accurate, and flattening them to the push date is the distortion. Inventing activity that never happened is not, and it's trivially detectable anyway: a repo's `created_at` can't be backdated.

Copy throughout says *fix*, *correct*, *clean up*. Never *boost* or *improve your graph*.

## Status

The v1 feature set is in. Connect a repo and Git-Ready audits the
last 50 commits, ranks what's wrong, and lets you rewrite a message with the diff in
mind, apply it as a leased force-push, and roll it back from the restore point cut in
that same push. Login, audit, edit, apply, and undo all run from the browser with a
live progress stream. Dates edit on a timeline with a live before/after heatmap, any
commit can pull an LLM-suggested message from its own diff, and you can rewrite author
identity, squash a run of commits, and stage the recommended fixes in one move. That is
the v1 feature set.

| Milestone | |
|---|---|
| **M0** — Auth: OAuth round-trip, session, logout, disconnect+revoke, repo list | ✅ done |
| **M1** — Read path, worker + dispatch, restore points, restore UI | ✅ done |
| **M2** — First safe write: edit one message, apply, review, undo | ✅ done |
| **M3** — Dates: timeline, drag, `+5:30`, live heatmap preview | ✅ done |
| **M4** — LLM message suggestions with the diff pane | ✅ done |
| **M5** — Squash, author rewrite, Portfolio Prep preset, keyboard map | ✅ done |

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
- A MongoDB connection string (Atlas free tier is fine) — needed by the API only.

Three services. The API and the worker share no configuration — the only thing that
has to match between them is `WORKER_SHARED_SECRET`.

```bash
# api — deploys to Vercel
cd backend && bun install
cp .env.example .env    # client id + secret, MONGODB_URI, JWT_SECRET, ENCRYPTION_KEY,
                        # ENCRYPTION_SALT, WORKER_URL, WORKER_SHARED_SECRET
bun run dev

# worker — runs on the Oracle box under Docker; plain bun is fine locally
cd worker && bun install
cp .env.example .env    # WORKER_SHARED_SECRET (same value as the API's), FRONTEND_URL
bun run dev

# frontend
cd frontend && bun install
echo "VITE_API_URL=http://localhost:3000" > .env
bun run dev
```

Open http://localhost:5173.

## Built with

React 19 · Vite · TypeScript · Tailwind v4 · Express 5 · Bun · MongoDB · git · Docker · Caddy

Architecture, auth flow, and the rewrite algorithm are documented in [PRD.md](./PRD.md).

---

Built by Visalan H.
