# GitReady architecture

This file explains how GitReady works and why it is built this way.

## The parts

| Part | Folder | Runs on | Job |
|---|---|---|---|
| Website | `frontend/` | Vercel, static files | Everything the user sees |
| API | `backend/` | Vercel, one serverless function | Sign-in, sessions, GitHub reads, starting jobs |
| Worker | `worker/` | An Azure VM in Docker, behind a Cloudflare Tunnel | Cloning, rewriting and pushing with real `git` |
| CLI | `cli/` | The user's machine | Lets a coding agent check and fix repos through the API |

```
browser ──► API (Vercel) ──► GitHub REST API     reads: repos, commits, emails, branch rules
   │            │
   │            └──► worker: POST /jobs           sends the edits and the user's token
   │
   └──────────► worker: GET /jobs/:id/events      live progress, straight from the worker

worker ──► github.com over git                     clone, then one push
```

**Reads use the GitHub REST API. Writes use git.** REST gives parsed commit data, diffs, branch rules and the user's verified emails. Git gives an atomic, leased push. That push is the core of the safety design.

**The API and the worker share no database and no config.** The only shared value is `WORKER_SHARED_SECRET`, which the worker checks on every request.

## How a push works

1. The website sends the staged edits to the API: `{ branch, edits }`. It sends no commit list, so the worker always works from the real history.
2. The API runs its checks:
   - Is the repo owned by the signed-in user?
   - Does GitHub block force pushes on this branch?
   - Is the repo small enough to clone?
3. The API decrypts the user's GitHub token and sends the job to the worker. It answers the browser with a job id and a stream URL.
4. The worker makes a bare clone of that one branch into a temp folder.
5. It walks the commits from oldest to newest. Each edited commit, and each commit whose parent changed, is rebuilt with `git commit-tree`. The message goes in on stdin, and names, emails and dates go in through environment variables.
6. It pushes once:

   ```
   git push --atomic \
     --force-with-lease=refs/heads/<branch>:<oldHead> \
     origin \
     <oldHead>:refs/backup/<branch>-<timestamp> \
     <newHead>:refs/heads/<branch>
   ```

7. It deletes the temp folder, on every exit path.

The browser watches each step on a Server-Sent Events stream: queued, cloning, rewriting, pushing, done.

If the push changes authors on the default branch, the review screen offers to refresh GitHub's contributors list. The box starts unticked. When ticked, the worker renames the branch away and back after the push, because GitHub rebuilds the list only on a rename. The branch is missing for about 20 seconds, so a push, CI run or deploy in that window can fail.

## Why it is safe

**File contents cannot change.** Every rebuilt commit reuses its original tree, so `git diff old new` is always empty. For the same reason, a rewrite can never cause a merge conflict.

**The backup and the rewrite land together.** `--atomic` moves both refs or neither. There is never a moment where history changed and the backup is missing.

**New work is never overwritten.** `--force-with-lease` with an explicit expected value makes GitHub refuse the push if the branch moved since the clone. This covers the common case: the user pushed from a laptop while the tab was open.

**Nothing is applied until the push.** Rebuilt commits exist only in the temp clone. A failure or a closed tab leaves GitHub untouched.

**Backups live in the user's repo.** A backup is a ref named `refs/backup/<branch>-<ms>`, or `<branch>-<ms>-restore` when a restore made it. GitReady stores none of the user's history. If GitReady's database disappeared, every user could still roll back.

**A restore is the same push in reverse.** The worker clones the branch, fetches the chosen backup and runs the same push code. So a restore also saves a backup first, and it is leased against the current tip.

**Backups on public repos are public.** Anyone can read a backup ref, and it keeps the old messages and emails. The review page and the public switch warn about this, and the Backups view can delete a backup. Two refs that point at the same commit show as one row, and Delete removes both.

## Sign-in and the token

GitReady uses a GitHub OAuth App with the `repo` scope.

- **The token never reaches the browser.** The browser holds a JWT session cookie only.
- **At rest**, the token is encrypted with AES-256-GCM. The key is in Vercel's environment, never in the database.
- **On its way to git**, the token goes through environment config as an `extraHeader`. It never appears in a remote URL, in `.git/config` or in the process list.
- **Logout** revokes the token at GitHub and ends every session on the account, CLI sign-ins included. If the server cannot end the sessions, the website says so and offers Retry. **Delete account**, in the account menu, revokes the token and deletes the user record with its encrypted GitHub token and Groq key. Repos and backups on GitHub stay.
- **The session cookie** is `SameSite=Lax`. The website and the API share `visalan.me`, so the cookie never needs to cross sites.

**Why an OAuth App and not a GitHub App:** a GitHub App gives per-repo access and short-lived tokens, which is safer. Its install flow costs much more UI and code for a one-person tool. The trade is accepted, and the token is guarded on the server instead.

**Why the API decrypts the token:** git must authenticate, so a usable token reaches the worker in either design. If the worker held the key, an attacker on that box would get every stored token. With the key on Vercel, they get only the tokens of jobs that run while they are there.

Other guards:

- CORS is pinned to the website's origin, and the API refuses writes sent from any other site.
- Rate limits are per account and stored in MongoDB: 20 rewrites an hour, 120 backup listings an hour, 300 username lookups an hour, 300 suggestions an hour, and 3 suggestions a day on the shared Groq key for users without their own. A free suggestion that fails gives its slot back.
- The worker runs at most 3 backup listings at once and refuses more than 6 waiting, so listings cannot pile up git processes.
- Repo names and commit ids are checked before they reach a GitHub URL.
- Username lookups in the author picker go through the API with the user's token, so they get GitHub's 5,000 an hour instead of 60 per IP.
- The website sends `frame-ancestors 'none'` as a header, so no other site can frame the push button. The build adds a full Content-Security-Policy as a meta tag, with `connect-src` taken from `VITE_API_URL` and `VITE_WORKER_URL`.
- A failed job shows a plain message. Git output and server paths stay in the worker's log.
- Login errors are fixed codes, never free text from the address bar.

## The CLI

`cli/` is a command-line tool for coding agents. Bun bundles it into one Node 20 file with no runtime dependencies. It imports the website's fix rules from `frontend/src/lib`, so "Fix all" and `gitready fix` choose the same commits.

**Sign-in is a device-code flow,** like `gh auth login`. The CLI asks the API for a login and prints an 8-character code. The user opens `/cli` on the website, signs in with GitHub if needed, types the code and clicks Allow. The CLI polls every 5 seconds and receives a JWT with `kind: 'cli'` that lasts 30 days.

- The user types the code. A link with the code filled in would let a stranger send someone a link that approves the stranger's terminal.
- The database stores a SHA-256 hash of the device code, never the code. A login expires after 10 minutes, and every query checks `expiresAt`, because the TTL monitor runs late.
- Approval, denial and redemption are each one atomic update, so a code is settled once and its token is handed out once.
- Approval stores the account's `sessionVersion`. A logout between approval and the next poll voids the login.
- Lookup, approve and deny require the website's exact `Origin`, and share a budget of 20 an hour per account. Login creation and polling are limited per IP.

**A CLI token can do less than a website session.** `requireAuth` stays cookie-only and refuses any JWT that carries a `kind`. `requireAuthOrCli` sits on six routes only: `me`, the repo list, audit, suggest, rewrite and the backup list. Through the CLI, those routes refuse repos the user does not own, and a rewrite may change messages only. The CLI cannot restore, delete backups, change visibility or touch the Groq key. Logout on the website bumps `sessionVersion` before it clears the cookie, so it ends every CLI sign-in too.

**A plan pins the branch tip.** `gitready fix` saves the new messages with the tip it audited. `gitready apply` deletes the plan, then sends it with `expectedHead`. The worker compares that SHA with the cloned tip before anything else and fails the job as `branch-moved` on a mismatch. The lease covers the clone-to-push gap as before. Deleting the plan first means a plan is never sent twice, even after a website restore puts the old tip back.

**The CLI never guesses an outcome.** The worker starts a job before it answers, so a 5xx or a dropped request reports `outcome-unknown` instead of retrying. The same goes for a failure during the push step.

## The audit

The audit reads the newest 100 commits of the default branch through REST, which is the same list the screen shows. It ranks findings by impact:

| Finding | How it is found |
|---|---|
| Wrong email | The author email is not one of the user's verified emails |
| Vague message | Every word of the subject is filler, such as `wip`, `fix` or `stuff` |
| Web editor default | The subject is `Update <filename>` |
| Name mismatch | One user appears under more than one name |
| Repeated message | Three or more commits in a row share a subject |
| No convention | Most subjects are not Conventional Commits |

The email and name checks skip every commit that GitHub links to a different account, so a collaborator or a bot is never flagged.

Suggestions run only when the user presses Suggest or "Fix all". Both buttons say that the diff goes to Groq. "Fix all" stages a suggested message for each vague commit and removes AI co-author trailers. A trailer counts as AI only by its bot email address, so a person named Devin keeps their credit. Suggestions come from Groq, built from the commit's own diff. Each user can paste their own Groq key in the account menu. The API checks it against Groq, stores it encrypted with its own key, separate from the one that locks GitHub tokens, and never sends it back to the browser. Users without a key get 3 a day on the shared key.

## Key decisions

**Local `git commit-tree`, not the GitHub Git Data API.** The REST route creates one commit per request, and GitHub caps that at 500 an hour. It also has no leased force-push, and it needs two calls for backup plus branch, with a gap between them. Local git has none of these limits.

**A plain full clone.** A blobless clone looked cheaper, but `git push` then fetches every blob back. In testing, the clone grew from 71 KB to 686 KB during the push. A shallow clone was never proven against GitHub's receive path. Disk is not the constraint, so the simple clone wins.

**No job queue.** A rewrite takes one clone plus milliseconds of work, so jobs run while the user watches. A queue would mean jobs running with nobody present, and that would put the encryption key on an always-on box.

**Owned repos only.** Force-pushing a repo that other people have pulled rewrites their history too. The API refuses a repo whose owner id is not the user's.

**The committer follows the author.** When a commit's author and committer were the same person, an author edit changes both. Otherwise an old email would survive as the committer.

**Picked dates use the browser's timezone.** GitHub's API returns dates in UTC. The date picker shows and takes times in the user's own zone and labels it, such as `UTC+5:30`. A picked date is written with the browser's offset, so the day the user picks is the day on the contribution graph. An edited commit therefore takes the user's zone, even if it was made in another one. Bulk shifts keep each commit's own offset, and a zone preset sets the zone the user picks.

**A download as a second output.** The same rewrite can stop before the push and produce a `.bundle` in a `.zip`. The zip includes `sign.sh`, which signs the rewritten commits with the user's own key, so they keep the Verified badge. The files stay on the worker for one hour. After that the buttons change to "Download again".

## Hosting

- **Website and API** are on Vercel. The API is one Express app and deploys with no config.
- **Worker** is on an Azure B2ats v2 VM (2 vCPU, 1 GB) with no public IP. A Cloudflare Tunnel serves it at `jobs.visalan.me`. Docker logs are capped at 3 files of 10 MB.
- **Database** is MongoDB Atlas. It holds user records and rate-limit counters only.
- **Analytics** is Vercel Web Analytics, which sets no cookies. Repo pages report as `/r/[repo]`, so private repo names never leave the browser.

The compose file also keeps an `oracle` profile for an Oracle Always Free VM. It adds Caddy for TLS and a memory ballast, because Oracle reclaims VMs that look idle.

## Known limits

- Pushed commits lose their Verified badge, because GitReady never holds a signing key. Use Download to keep it.
- GitHub reads are not throttled or retried yet.
- Sign-in does not use PKCE yet.
- The contribution graph preview counts days in UTC. A correct per-timezone preview needs dates read from a clone.
- A CLI sign-in cannot be revoked on its own. Logout on the website ends all of them at once.
- The CLI restores nothing. `gitready backups` links to the website for that.

## Run it locally

You need [Bun](https://bun.sh), `git` 2.32 or newer, `zip` for downloads, a MongoDB connection string, and a [GitHub OAuth App](https://github.com/settings/developers) with the callback `http://localhost:3000/api/auth/github/callback`.

```bash
# API
cd backend && bun install
cp .env.example .env    # OAuth client id and secret, MONGODB_URI, JWT_SECRET,
                        # ENCRYPTION_KEY, ENCRYPTION_SALT, GROQ_ENCRYPTION_KEY, WORKER_URL,
                        # WORKER_SHARED_SECRET, GROQ_API_KEY (optional)
bun run dev

# Worker
cd worker && bun install
cp .env.example .env    # WORKER_SHARED_SECRET (same as the API), FRONTEND_URL
bun run dev

# Website
cd frontend && bun install
echo "VITE_API_URL=http://localhost:3000" > .env
bun run dev
```

Open http://localhost:5173. Add `?demo` to use canned data with no backend.

To try the CLI against the local API:

```bash
cd cli && bun install && bun run build
GITREADY_API_URL=http://localhost:3000 node dist/gitready.js login
```

## Tests

Each part has its own suite, and none of them needs the network.

```bash
cd backend && bun test      # audit, GitHub and worker clients, controllers, auth
cd worker && bun run test   # job registry, git guards, HTTP layer, full pipeline on a
                            # local remote, then test/restore.sh
cd frontend && bun test     # dates, messages, trailers, undo, fix queue, job steps
cd cli && bun test          # every command against a stub API, plans, login, job streams
```

One extra test runs against real GitHub. It creates a private repo on your account and runs a rewrite, a download, a stale-lease rejection and a restore:

```bash
cd worker && GITHUB_TOKEN=$(gh auth token) bun run test:live
```

It leaves the repo in place so you can inspect it.
