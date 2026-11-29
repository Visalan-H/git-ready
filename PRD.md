# Git-Ready — Technical Design

Architecture and implementation reference. Product positioning lives in [README.md](./README.md).

**Owner:** Visalan H
**Status:** M0 through M5 done, v1 complete

---

## 1. Constraints that shape the design

These are properties of git and GitHub, not choices. Every one of them shows up in the architecture below.

1. **Commits are immutable.** A SHA hashes `tree + parents + message + author + committer + both dates`. Change any field and you get a new commit — and every descendant's SHA changes too. Every edit therefore ends in a force-push.
2. **Signatures cannot survive a rewrite.** Re-signing needs a private key this app will never hold. Verified commits become unverified when the app pushes. The download path is the way to keep the badge: the zip ships `sign.sh`, which signs the rewritten commits on the user's machine with the user's own key before they push. The review page counts the badges a push would drop.
3. **Protected branches reject force-pushes.** Detect and explain; never offer to disable the rule.
4. **Old commits persist** in existing clones and forks, reachable by direct SHA URL until GitHub garbage-collects. A backup ref keeps them reachable for as long as it exists, and on a public repo anyone can read it. The Backups view deletes a backup through `DELETE /repos/:o/:r/git/refs/backup/...`. This is not a deletion tool.
5. **The contribution graph is cached.** Updates take minutes, sometimes up to 24 hours.
6. **GitHub caps content-creating requests at 80/minute and 500/hour**, separate from the 5000/hr quota. `POST /git/commits` counts against it, so a REST-based rewrite could never exceed ~500 commits/hour. **This is why the rewrite is not built on the Git Data API** (§4). It still binds the read path, which is why Octokit throttling is not optional (§3.4).
7. **`git push` from a partial clone faults in the blobs the filter skipped.** A `--filter=blob:none` clone does contain every commit and tree and no blobs, and a metadata rewrite genuinely never reads one — but push performs a connectivity check that pulls them all back. Measured: a test repo cloned blobless at 71 KB against 670 KB full, then **grew to 686 KB during the push**. Partial clone is a pessimization here — larger than a full clone, over two round trips. The clone is therefore a plain full one (§4.1).
8. **The contribution graph buckets by author date.** GitHub documents it, though not on the contributions page: "On your profile page, the author date is used to calculate when a commit was made. Whereas, in a repository, the commit date is used to calculate when a commit was made in the repository." So the profile reads `%aI` and a repo's commit list reads `%cI`, and M3's timeline edits the author date. The committer date still moves with it (§4.1) to keep the repo view consistent with the profile.

---

## 2. System architecture

The rewrite runs **server-side, against a local clone**. The GitHub access token never reaches the browser: it is encrypted at rest in MongoDB, and the browser holds only a JWT session cookie that references the user record.

**The server is two services.** A stateless API on Vercel owns everything that needs the database — OAuth, sessions, REST reads — and a single always-on worker on an Azure VM owns everything that needs a disk and a subprocess. They share no configuration and no database; the API dispatches a job over HTTPS and the browser watches its progress on a stream from the worker directly. See §2.2 for why the boundary is where it is.

**Decision: server-side over browser-side.** The browser-side alternative — hand the token to JS and drive Octokit from the tab — needs no database and spends the user's own rate limit, but an OAuth App token never expires (§3), so anything that leaks one grants permanent force-push on every repo the user owns, with no way to revoke short of the user noticing. A session pointer into the database is revocable: delete the record and the session dies. That single property decides it. The cost is accepted deliberately: the database becomes the highest-value asset in the system, and §3.2 hardens accordingly. A local-git rewrite also *requires* a server — there is no clone in a browser tab — so this decision and §4 now reinforce each other.

```
React (Vite, TS, Tailwind)          Vercel — Express (Bun) + MongoDB
  │                                    │
  │  GET  /api/auth/github/url ───────►│  redirect to github.com/login/oauth/authorize
  │                                    │
  │  ◄──── redirect ───── GET /api/auth/github/callback
  │                                    │  exchange code (needs client secret)
  │                                    │  upsert User { githubId, encrypted accessToken }
  │                                    │  set httpOnly JWT cookie
  │                                    │
  │  GET  /api/auth/me ───────────────►│  JWT ──► User (token stays server-side)
  │  POST /api/auth/logout ───────────►│  revoke at GitHub, end every session, clear cookie
  │  POST /api/auth/disconnect ───────►│  revoke at GitHub, delete User, clear cookie
  │  GET  /api/repos ─────────────────►│
  │  GET  /api/repos/:o/:r/commits ───►│  for the UI only; the rewrite reads its
  │                                    │  own clone, not this
  │  POST /api/repos/:o/:r/rewrite ───►│  pre-flight, then dispatch (§2.2)
  │                                    │  body: { branch, edits }  ← no commit list
  │                                    │  202 { jobId, streamUrl }
  │  GET  /api/repos/:o/:r/backups ───►│  restore points, newest first
  │  POST /api/repos/:o/:r/restore ───►│  roll the branch back to one (§4.5)
  │                                    │  202 { jobId, streamUrl }
  │                                    │
  │                                    ├── Octokit (reads) ──────► api.github.com
  │                                    │     GET /user/repos               (repo picker)
  │                                    │     GET /repos/:o/:r              (size pre-flight)
  │                                    │     GET /repos/:o/:r/commits      (the window)
  │                                    │     GET /repos/:o/:r/commits/:sha (patch, for suggestions)
  │                                    │     GET /repos/:o/:r/branches/:b/protection + /rules/branches/:b  (force-push pre-flight)
  │                                    │     GET /user/emails              (the email audit check)
  │                                    │
  │                                    ├── POST /jobs ───────────► the worker, below
  │                                    │     POST /restores  (roll back)
  │                                    │     POST /backups   (list; no clone)
  │                                    │     bearer: WORKER_SHARED_SECRET
  │                                    │     body carries the decrypted token
  │                                    │
  │                                    └── message suggestions ──► Groq (key never ships)


                                    Oracle A1 — worker (Docker), jobs.visalan.me
  │                                    │
  │  GET /jobs/:id/events?token= ─────►│  SSE progress. Straight from the browser:
  │  ◄───── phase events ──────────────┤  no Vercel hop in the live path
  │                                    │
  │                                    └── git (writes) ─────────► github.com over HTTPS
  │                                          ls-remote refs/backup/*  (list, no clone)
  │                                          clone --bare --single-branch --no-tags
  │                                          commit-tree × N        (local, no network)
  │                                          push --atomic --force-with-lease
```

**Reads go over REST, writes go over git.** REST is the better read API — it returns parsed commit metadata, patches, branch protection, and verified-email lists that git does not expose. Git is the better write path, for the reasons in §4.

### 2.1 Hosting

**Production runs the worker on an Azure VM behind a Cloudflare Tunnel**, at `jobs.visalan.me`. The Oracle analysis below is why the worker is built to run on one small always-on box. It stays because the compose `oracle` profile still works.

**Oracle Cloud Always Free** — Ampere A1, **2 OCPU / 12 GB**, 200 GB block storage, 10 TB/month outbound. Inbound is unmetered, which is the direction clones travel.

⚠️ **Oracle halved the A1 allowance on 15 June 2026** — it was 4 OCPU / 24 GB — with no public announcement. Reporting also indicates that a terminated instance cannot be recreated above the new limit, so an over-limit instance that stops for any reason is permanently capped. Sourcing on whether there is a hard termination deadline is contradictory: some accounts report emails naming 18 August 2026, while InfoQ reports Oracle gave no formal deadline at all. Treat 2/12 as the real ceiling and verify the running shape against it directly.

**The worker is the only thing on this box.** The API moved to Vercel, which is free, stateless, and a better fit for OAuth round-trips than a VM that has to be kept alive artificially. What is left here is exactly the workload that justified the hardware: clone, rewrite, push. Nothing on this box reads the database or holds an encryption key (§2.2).

**The API deploys to Vercel with no configuration at all.** Vercel recognises `server.js` as an Express entry point and turns the whole app into one function: no `api/` directory, no `vercel.json`, and no split between an app module and a boot module. The entry file may either export the app or simply call `app.listen`, and it calls `listen` — so one unguarded line serves both the deployment and `bun server.js`, and there is nothing to branch on.

Two platform behaviours follow from being one function: `express.static()` is ignored (static assets must live in `public/`, and none do), and an error reaching Express's default handler leaves the function in an undefined state instead of letting Vercel discard and reset it — hence the terminal error middleware at the bottom of `server.js`.

**A1 is arm64**, which constrains the image, not the design: every container in `worker/docker-compose.yml` must resolve for `linux/arm64`. Building on the instance itself avoids the question; cross-building from an x86 machine needs `--platform linux/arm64`.

**Decision: Oracle over a managed free tier.** Once the rewrite is a local git operation, hosting stops being a question of failure modes and becomes a question of hardware. The workload clones repositories, writes objects, and pushes — it wants CPU, RAM, and disk. Render's free tier offers 0.1 CPU / 512 MB with a 15-minute spin-down and a 30–60s cold start on the next request; that is roughly a tenth of a core for the one thing this app actually does, plus a minute of dead air before every session. Fly.io and Railway land closer on hardware but not on price. Even after the halving, 2 OCPU / 12 GB is roughly twenty times the compute and twenty times the memory, with real disk attached — the decision is not close enough for the cut to change it.

**Disk is the only constraint the rewrite actually spends**, and it is not scarce: 200 GB total, of which ~150 GB is free once a 50 GB boot volume is taken. Against that, two concurrent jobs at the 512 MB repo cap peak at 1 GB. This is what settles the clone strategy in §4.1 — there is nothing to optimize for. Outbound transfer is irrelevant here too: the push sends only new commit objects, and the clone is inbound.

Three consequences to design around:

| | |
|---|---|
| **Idle reclamation** | Handled, see below. |
| **Single VM** | No failover. The box is a single point of failure, and TLS, patching, supervision, log rotation, and backups are now owned. |
| **Disk is now stateful during a job** | Temp clones must be quota-checked, concurrency-capped, and removed on every exit path including failure (§4.3). |

**Idle reclamation.** Oracle deems an Always Free instance idle only if, over a 7-day window, **all three** hold: CPU p95 < 20%, network < 20%, and memory < 20% (the memory criterion applies to A1 shapes only). The conditions are ANDed, so only one has to be broken.

**Decision: break the memory criterion, not the CPU one.** A resident-memory ballast of ~2.5 GB against the 12 GB allocation holds memory utilization above 20% permanently at **zero CPU cost**. The widely-circulated alternative — a cron job burning CPU — has to sustain roughly 0.8 OCPU continuously to move a 7-day 95th percentile, forever, to achieve the same thing. The ballast must be *touched*, not merely allocated, or it will not show as resident, and the Oracle Cloud Agent monitoring plugin must be enabled for the metric to be reported at all.

This is an inference from Oracle's documented criteria rather than an Oracle-endorsed technique, so treat it as load-bearing-but-unwarranted: monitor the instance's reported metrics rather than assuming the ballast is working.

The ballast and Caddy run only under the compose `oracle` profile (`docker compose --profile oracle up -d`). Other hosts do not reclaim idle VMs, and a small one would run out of memory under the ballast.

**Azure alternative.** The worker also runs on an Azure for Students B2ats v2 VM (2 vCPU, 1 GB) with a 64 GB P6 disk, both on the 12-month free list. The VM has no public IP, because Azure bills a static IP even while the VM is off. A Cloudflare Tunnel (`docker compose --profile cloudflare up -d`) dials out to Cloudflare, which serves `jobs.visalan.me` and forwards to the worker. Outbound traffic uses the subnet's default outbound access, set explicitly to on. Admin work goes through `az vm run-command`, since there is no SSH path.

**Upgrading to Pay As You Go was considered and rejected.** It is widely reported to exempt an account from idle reclamation entirely, but Oracle's Always Free documentation does not actually say so — the page addresses only billing after upgrade. Adopting it would mean putting a card on file against an undocumented benefit, with real overage-billing exposure if anything ever drifts past the Always Free limits. The ballast achieves the same outcome with no billing relationship. Revisit if the ballast proves unreliable.

Separately, accounts idle 30+ days are eligible for suspension independent of instance reclamation.

### 2.2 Synchronous, across two boxes

**M1–M5 run synchronously** in the sense that matters: the user is present, progress streams, no work is queued, and nothing executes while the tab is closed. What changed is *where* — the job runs on the worker rather than inside the API request, because the API is now serverless and has neither the disk nor the duration for a clone.

The local rewrite removed the reason a queue was ever on the roadmap. There is no 80/min pacing, no `Retry-After` backoff, no 500/hour ceiling, and therefore no job that must be spread across hours. A metadata rewrite is a clone plus one `commit-tree` invocation per rebuilt commit plus one push — the clone dominates, and the rewrite itself is milliseconds. There is no execution-time limit to escape on the worker, and holding the user present through a force-push matches the product's safety posture: the `beforeunload` guard and the live progress view both depend on the tab being open.

The handoff is deliberately thin:

```
POST /api/repos/:o/:r/rewrite      →  Vercel: size pre-flight, decrypt the token,
                                       POST /jobs { branch, edits }
                                    ←  202 { jobId, streamUrl }
GET  jobs.visalan.me/jobs/:id/events   →  the browser streams from the worker directly
```

**Decision: the API decrypts, and sends the plaintext token in the job payload.** The alternative — give the worker `ENCRYPTION_KEY` and let it decrypt, or read Mongo itself — sounds safer and is not. Either way a usable token reaches the box, because `git push` has to authenticate; the only question is what an attacker who owns the box also gets. With the key there, they get every token in the database, past and future, and the recovery is a key rotation that makes every stored token undecryptable and logs out every user. Without it, they get the tokens of users who happen to run a job during the intrusion, and eviction ends it. Encrypting the payload buys nothing when the key travels to the same destination — and TLS already covers the wire.

**This is what unblocks the split.** The reason a queue was previously deferred was that *"a queue means jobs execute with the user absent, which requires the encryption key to sit on an always-on worker capable of force-pushing to every repo of every user unsupervised."* Both halves of that are answered rather than accepted: the key never leaves Vercel, and jobs still only run with the user present. A queue — jobs executing unattended — remains deferred on exactly the original grounds.

**The clone is still the latency floor**, and it is front-loaded. The worker publishes `cloning` before the clone starts, not after (or `queued` first when every clone slot is busy), and the browser replays any events it missed when it attaches. A fast clone must not finish before anyone is listening.

### 2.3 Repository layout

```
backend/                          → Vercel, zero config. Stateless, no disk, no subprocess.
  server.js                       the whole app, and the Vercel entry point; one listen serves both
  db.js                           one cached mongoose connection per warm instance
  env.js                          boot-time env validation, called first by server.js
  routes/                         URL → controller mapping only
  controllers/                    request/response handling
  middleware/auth.js              JWT → User, populates req.user
  middleware/originMiddleware.js  refuses writes that another site's page sent
  middleware/rateLimitMiddleware.js  per-account caps, counted in MongoDB
  models/User.js                  the user and their encrypted token
  models/RateLimit.js             one counter per account, route and window; TTL-expired
  services/crypto.js              encrypt/decrypt of the access token
  services/github.js              every authenticated call to api.github.com
  services/worker.js              every call to the worker; the only other decrypt() site
  utils/githubOAuth.js            every outbound call to GitHub's OAuth endpoints
  utils/cookies.js                one definition of the cookie flags

worker/                           → a VM under Docker (Oracle A1 or Azure). Disk and subprocesses.
  env.js                          two vars, and the shortness is the invariant
  src/server.js                   POST /jobs, GET /jobs/:id/events (SSE), boot checks
  src/git.js                      every git subprocess: clone, commit-tree, push
  src/jobs.js                     in-memory job registry: create/publish/subscribe
  src/run.js                      drives one rewrite or restore, publishing phase events
  src/contributors.js             renames the default branch away, waits, and back so GitHub rebuilds contributors
  src/sign.sh                     ships in the download zip; signs rewritten commits with the user's key
  ballast.js                      holds RSS above Oracle's idle-reclamation floor (§2.1)
  Caddyfile                       TLS termination; flush_interval -1 for SSE
  docker-compose.yml              worker; caddy + ballast under oracle, tunnel under cloudflare

frontend/                 → Vercel, static. vercel.json serves index.html on every path,
                            so the OAuth redirect to /dashboard loads the app, not a 404
frontend/src/
  App.tsx                 session state machine, leave guard
  components/             Landing, RepoPicker, Workspace, Navbar, and the commit row pieces
  components/views/       CommitsView, ReviewView, JobView, BackupsView
  components/workspace/   Sidebar and Dock
  components/ui/          Button, HoldButton, InfoTip, Toast, Kbd, Modal and the pickers
  hooks/                  theme, quick fixes, job timeline
  lib/auth.ts             session lifecycle
  lib/github.ts           calls to this app's API — never to api.github.com
  lib/jobs.ts             one EventSource per job; straight to the worker
  lib/mock.ts             canned data for ?demo and, in dev, ?mock
  lib/*.ts                pure helpers with tests: history, queue, picker, steps, hold, review
```

### 2.4 Frontend flow

The frontend is a static single page. It keeps no state on the server beyond the session, and all of its logic over history is in small pure modules under `lib/` with tests next to them.

**Landing.** A framed hero, "Rewrite history. Like it never happened.", with "Sign in with GitHub" and "Try the demo", and a product window showing three example rewrites.

**Demo mode.** "Try the demo" loads the page with `?demo`. The mock adapter is installed on the shared axios instance before the first request, the user is a demo user, and no real API call goes out. Pushes and restores answer with a job stream that finishes at once. A "Demo" chip in the top bar links back to the landing page. `?mock` does the same in dev builds only, plus `?mock=stuck` and `?mock=forbidden` for the contributors notices.

**Repo picker.** One request lists the repos, now with `pushed_at`. The first ten are audited lazily through the existing audit endpoint, three at a time, and each result is cached in `sessionStorage` per repo. `lib/picker.ts` turns an audit into a six-segment meter (red for messages, amber for authors and emails, violet in dark and blue in light for AI trailers) and sorts repos into "Needs work" by issue count and "Clean", each by last push. A failed audit shows a dash and never blocks opening the repo. Up and Down move, Enter opens, and a pasted GitHub URL or `owner/name` filters to that repo.

**Workspace.** `Workspace` owns the data: the audit, the staged edits and the job. It renders a sidebar, one main view and a dock. The view is `commits`, `review`, `job` or `backups`. The sidebar filters the commit list to "To fix", "Fixed", "All commits" or one finding. The dock floats at the bottom while edits are staged, with Download and "Review & push".

**Fix queue.** Commits show on a git rail: a hollow red node needs a fix, a filled node is fixed, a small dot is clean. A row opens in place into a card with the message field, the author, date, diff and squash controls. A suggestion is always offered as ghost text after the typed subject, and Tab accepts it, so nothing is ever applied over what the user typed. Keys are J and K or the arrows, Enter, Tab, S, X, Esc and Ctrl/Cmd+Z, and they stay quiet while a field has focus. "Fix all N" runs the quick fixes: suggested messages for vague commits, one at a time and stopping on a 429, and removal of AI co-author trailers.

**Author picker.** The picker lists identities already in the history, most used first. A GitHub username field looks the account up on the public `api.github.com/users/{login}` endpoint, 350 ms after typing stops, and offers `name <id+login@users.noreply.github.com>`, the address GitHub links to that account. A pasted `@login` or profile link works too. A name and email form covers anyone without a GitHub account.

**Motion.** `index.css` holds a small set of motion classes: popovers pop, dialogs and toasts animate in and out, the edit card and bulk bar open with a grid-rows height reveal, and views fade on switch. A theme change washes the new theme in from the top-left corner over 1.3 seconds with a view transition, or fades colours where view transitions are missing. `prefers-reduced-motion` cuts every animation to 1 ms.

**Undo.** `lib/history.ts` keeps a stack of edit snapshots, capped at 100. A change with the same key inside one second folds into the previous step, so typing and a bulk nudge undo as one. A squash and the note lines it adds to the commit above are one step. Ctrl/Cmd+Z and the toast's Undo button pop it. Pushing, restoring and switching repo clear it.

**Review and push.** Review is a page, not a dialog. A table shows each commit as it is now and after the push, and a card shows the branch diagram and up to four facts, each with a "?" popover for the detail: the backup is saved first, the push can be undone, how many Verified badges are lost, and whether the contributors list refreshes. The push button is a `HoldButton`: one second of pointer press or Space or Enter, with a progress fill. It cancels on release or leave. With `prefers-reduced-motion` the fill jumps, but the hold time stays. "Download instead" starts the download job.

**Pushing.** `lib/steps.ts` maps the job's phases to steps: backup saved, cloned, rewriting N commits, push and refresh contributors. The page stamps the time each phase arrives, because the worker sends no clock, and shows each step as done, active or pending with its elapsed time. A finished push offers "View on GitHub" and "Undo push", which opens the backup that push made in the Backups view. Lease rejected, failed and no-op show as one line with Retry or Back.

**Backups.** A timeline with "Live on GitHub" on top and one node per restore point. Choosing one expands it, with the count of commits that go back and a note that the live history is backed up first. "Hold to restore" confirms, and staged edits are discarded. The view stays mounted while hidden, because a running restore streams its progress into it.

**Leave guard.** Switching repo or signing out with staged edits or a running job opens a one-line modal, and `beforeunload` warns on reload.

**Themes and type.** Two themes share one set of CSS variables, mapped to Tailwind colors, so a component uses one class set with no `dark:` pairs. Railway (dark) is the default: `index.html` sets the `.dark` class on `html` before first paint unless the visitor chose Paper (light), which lives in `:root`. The toggle is a plain icon button and the choice lives in `localStorage`. The landing and picker art is one scene in two times of day, `public/day.webp` and `public/night.webp`, with the sun and the moon at the same spot. Both are rendered from the SVG sources in `frontend/art/` at 3200x2000. A phone redraws the SVG grain filter on every frame of the theme wipe, so the page serves the images, not the SVGs. Headings are IBM Plex Serif 500, text is Inter, code is JetBrains Mono and the GitReady wordmark is Inter Tight 600, all self-hosted through fontsource. No theme color is green.

**Brand and sharing.** The mark is a solid circle with three lines cut out of it that merge into a commit ring. It has one color, `currentColor`, so it follows the text color in both themes. The source is `public/brand/gitready-mark.svg`, and the lockup PNGs there are for the README. The favicon switches between dark and white with the OS theme. `index.html` carries the description, canonical URL, Open Graph and Twitter tags and WebApplication JSON-LD. Links shared anywhere show `public/og.png`, a 1200x630 card. `robots.txt` hides the static design preview from crawlers, and `sitemap.xml` lists the one public page.

The rules:

- **No call to `api.github.com` outside `services/github.js`**, and none to GitHub's OAuth endpoints outside `utils/githubOAuth.js`. Both handle the token or the client secret.
- **No `res.cookie` outside `utils/cookies.js`.**
- **No `decrypt()` outside `services/github.js` and `services/worker.js`.** These are the only two modules that spend the token.
- **No `git` subprocess outside `worker/src/git.js`**, and every one of them spawned with an argument array — never a shell string (§4.3). `backend/` requires `child_process` nowhere at all, which is the check worth running.
- **Nothing under `worker/` may require mongoose, jsonwebtoken, or `crypto.js`**, or read `MONGODB_URI` / `ENCRYPTION_KEY`. The worker's `env.js` is the enforcement point: if either name ever appears in its `REQUIRED`, §2.2's argument has quietly stopped holding.
- **Never log the axios error object in `services/worker.js`.** Its `config.data` is the job payload, and the job payload holds a decrypted token. Same rule as `githubOAuth.js` (§3.3), same reason.
- **The frontend never sends the token to `api.github.com`.** The one direct call is the author picker's anonymous lookup of a public profile. Everything else goes through the backend.

---

## 3. Authentication

**Decision: GitHub OAuth App**, web application flow.

The alternative — a GitHub App — grants per-repository access with 8-hour tokens and refresh tokens, which is the stronger security posture. It was rejected because the installation flow (`/apps/<slug>/installations/new`, then reconciling installations against repos) is a significant amount of UX and code for a single-user tool. The tradeoffs accepted:

| | Consequence | Mitigation |
|---|---|---|
| Scope is `repo` | Read + force-push on **every** repo the user owns | Repo picker lists owned repos only; `public_repo` is a one-line change for a public-only build |
| Tokens never expire | A leaked token is valid forever | Token never leaves the server; encrypted at rest; disconnect revokes at GitHub and deletes the record |
| No refresh token | Nothing to rotate | n/a — the token itself is long-lived |

### 3.1 Flow

```
1. GET /api/auth/github/url
     crypto.randomBytes(16) → state
     state → httpOnly cookie (10 min)
     302 → github.com/login/oauth/authorize?client_id&redirect_uri&scope&state

2. GET /api/auth/github/callback?code&state
     compare state against the cookie, then clear it   ← CSRF check
     POST github.com/login/oauth/access_token          ← needs client secret
     GET  api.github.com/user                          ← profile
     upsert User { githubId, username, encrypt(access_token) }
     jwt.sign({ userId, sessionVersion }) → httpOnly cookie (7d)
     302 → FRONTEND_URL/dashboard

3. GET /api/auth/me
     JWT → User, sessionVersion must match → public profile fields. Never the token.

4. POST /api/auth/logout
     DELETE /applications/{client_id}/token at GitHub   ← best effort
     bump User.sessionVersion                          ← every session ends
     clear cookie

5. POST /api/auth/disconnect
     DELETE /applications/{client_id}/token at GitHub   ← first: see §3.2
     (HTTP Basic: client_id as username, client_secret as password)
     delete the User record, then clear cookie
```

### 3.2 Token handling

| Where | How |
|---|---|
| At rest | `aes-256-gcm` in MongoDB, `select: false` on the field. Key derived by `scryptSync` from `ENCRYPTION_KEY` + `ENCRYPTION_SALT`, held in env — **never in the database it protects** |
| In transit to the browser | It isn't. `/api/auth/me` returns profile fields only |
| In transit to the worker | Decrypted by the API and sent in the job payload over HTTPS. The worker holds it in memory for the life of one job and never writes it anywhere (§2.2) |
| In transit to git | Via an `http.<url>.extraHeader` config passed through the environment, never in the remote URL and never in `.git/config` (§4.3) |
| Browser | Holds a JWT session cookie: httpOnly, `SameSite=None; Secure` in production, 7d |
| Revocation | `disconnect` calls `DELETE /applications/{client_id}/token` at GitHub first, authenticated with **HTTP Basic** (client_id / client_secret); only once that succeeds does it delete the User record. Revoke-then-delete, not the other way: a record whose token failed to revoke can be retried, a deleted record holding a live credential cannot |
| `logout` vs `disconnect` | `logout` revokes the token at GitHub, bumps `sessionVersion` so every session on the account ends, and clears the cookie. The revoke is best effort: a GitHub failure must not trap the user in a session they asked to leave. The account record survives, and signing in again mints a fresh token. Revoking here costs nothing, because the next sign-in replaces the token anyway, and it means a stolen database row from a logged-out user is a dead credential. `disconnect` is the deliberate version: revoke, then delete the account. Deleting the record also ends every session, because each one then finds no user and gets a 403 |

The token is deliberately never put in the redirect URL — it would land in browser history, the Referer header, and any proxy log along the way.

**Why this is the stronger posture:** an XSS on this origin steals a session, not a credential. Sessions are revocable server-side; an OAuth App token is not revocable by us short of calling GitHub, and it never expires on its own.

**Second known exposure, accepted:** a compromise of the worker yields the tokens of users whose jobs run during the intrusion. This is bounded and ends with eviction, which is precisely why the encryption key stays on Vercel — see §2.2 for why the seemingly-safer alternative is worse.

**Known exposure, accepted:** the database now holds long-lived `repo`-scope tokens for every user, which is force-push authority over every repo they own. It is the highest-value asset in the system and must be treated as such — GCM over CBC so tampering fails loudly, the key never co-located with the data, and disconnect genuinely revoking rather than just clearing a cookie. A stale record is a standing liability, so tokens are deleted on disconnect rather than left to rot.

### 3.3 Other hardening

- **CORS** is pinned to `FRONTEND_URL` with `credentials: true`. Verified to fail closed: if the env var is missing, Express emits no `Access-Control-Allow-Origin` header at all rather than falling back to `*`.
- **Same-origin check on writes.** The production cookie is `SameSite=None`, so the browser sends it on any cross-site request, and CORS only stops the other site reading the answer. A plain form POST needs no preflight. `requireSameOrigin` refuses any write whose `Origin` header names a site other than `FRONTEND_URL`. A request with no `Origin` did not come from a page, so it carries no victim's cookie and falls through to the normal auth check.
- **Per-account rate limits.** Rewrites are capped at 20 an hour. Suggestions are capped at 300 an hour and 1,000 a day, which bounds the LLM bill. The counts live in MongoDB, because each serverless instance would keep its own tally in memory. The limiter fails closed: if MongoDB is down, the request errors instead of passing.
- **Repo names are checked** in the routes against `^(?!\.\.?$)[A-Za-z0-9._][A-Za-z0-9._-]*$`, because Express decodes `%2F` into a param and the name lands in a GitHub URL.
- **The login page shows only fixed messages.** The OAuth callback redirects with a code (`cancelled`, `state`, `github`, `server`), never with free text a link could forge.
- **Every call to GitHub has a timeout**: 15 seconds for the OAuth calls and for the worker's contributors rename.
- **The website cannot be framed.** `frontend/vercel.json` sends `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`, so another site cannot trick a user into holding the push button.
- **The worker refuses a blank message and a malformed email**, and ignores backup refs dated more than 5 minutes in the future.
- **Boot-time env validation** in `server.js` throws on any missing var. Added after a stale-env process silently built a `/auth/github/undefined` redirect.
- **Never log an axios error object** from `githubOAuth.js`. `err.config` carries both the Basic-auth credentials and the request body. Log `err.message` only.
- **Never log a git subprocess's argv or environment** for the same reason.
- **Cookies are `SameSite=Lax` in dev, `SameSite=None; Secure` in production**, because the frontend and API are served from different origins. `localhost:5173` and `localhost:3000` are same-site in dev (ports don't affect same-site), so `Lax` holds there.
- **`app.set('trust proxy', 1)` is required** behind the production reverse proxy, or `req.ip` is the proxy's address and any IP-based rate limiting is worthless. `server.js` sets it when `NODE_ENV` is `production`.

### 3.4 Not implemented

- **PKCE** (`code_challenge` / `code_verifier`). GitHub now strongly recommends it for the web flow. Worth adding.
- Rate limiting on the auth routes.
- **Octokit.** `services/github.js` uses raw axios, with no throttling and no retry. `@octokit/plugin-throttling` is not optional against an 80/min cap. `/user/repos` pages up to 1,000 repos; the picker now filters what it has loaded, but it cannot search past them.

**Verified on 2026-10-01: an end-to-end rewrite against a real repository.** `worker/test/live-github.js` drives the worker's own job code against a fresh private repo on GitHub. Every check passed:

- **Rewrite.** One rewrite carried a message, an author, and a date edit, and the clone authenticated with the token header. GitHub accepted the atomic leased push, kept every tree SHA, and kept `refs/backup/*`.
- **Download.** Download mode left the remote untouched.
- **Stale lease.** A push made between our clone and our push was rejected, and `isLeaseRejection` matched GitHub's own wording.
- **Restore.** It put the branch back on the original head and cut a restore point of its own.

Run it with `GITHUB_TOKEN=$(gh auth token) bun run test:live` from `worker/`.

---

## 4. Rewrite algorithm

Walk oldest → newest, rebuilding each commit that was edited or whose parent moved. **Reuse the existing tree SHA** — file content never changes, so no blob is read, written, or fetched.

**Decision: local `git commit-tree` over the Git Data API.** The previous design ran this same loop over `POST /repos/:o/:r/git/commits`. The algorithm is identical; only the executor changed. Four reasons it moved local:

| | REST (`POST /git/commits`) | Local (`git commit-tree`) |
|---|---|---|
| Rate limit | One content-creating request per commit, hard-capped at 500/hour (§1.6) | None. Local object writes |
| Lease on the force-push | `PATCH /git/refs` has no `--force-with-lease` equivalent — re-GET the head and hope | `--force-with-lease`, checked atomically server-side |
| Backup + branch move | Two calls, with a window in between | One `--atomic` push: both refs land or neither does |
| Cost model | One round-trip per rewritten commit | One clone, then the rewrite is instant |

The lease point is the one that matters most for a product whose pitch is that safety is the feature. Re-reading the head and hoping nothing lands in the gap is a race you cannot close over REST. `--force-with-lease` closes it.

**`git-filter-repo` was considered for this path and rejected** — see §8. It is the right tool for tree-changing rewrites and the wrong tool for metadata.

### 4.1 The loop

```
1. Pre-flight (§4.4), then:

2. git clone --bare --single-branch --no-tags --branch <branch> <url> <tmp>

   --bare          no working tree; we never need one
   --single-branch only the branch being rewritten
   --no-tags       nothing here reads or moves a tag

3. Read the scope:   git rev-list --reverse <branch>            (find oldest edited)
                     git log --reverse <branch> --not <oldest>^@  (that commit → head)

4. For each commit, oldest first:
     e        = edits[oldSha]
     parents  = commit.parents.map(p => map[p] ?? p)
     moved    = parents differ from the originals

     if (!e && !moved) { map[oldSha] = oldSha; continue }

     newSha = git commit-tree <commit.tree> -p <parents...>
              stdin: message                        ← never argv
              env:   GIT_AUTHOR_NAME / _EMAIL / _DATE
                     GIT_COMMITTER_NAME / _EMAIL / _DATE
     map[oldSha] = newSha

     The committer follows an author edit when the original commit had the same
     author and committer, so an old email can't survive as the committer. A
     distinct committer, like GitHub's web-flow, keeps its recorded identity. The
     committer date follows committerDate, then authorDate, then the original.

5. Apply (§4.2).

6. rm -rf <tmp>   — in a finally, on every exit path
```

**Decision: a plain full clone.** Two optimizations were tried and both dropped. `--filter=blob:none` is a pessimization (§1.7). `--depth=<window+1>` is sound in principle — the parent of the oldest commit in the window is never rewritten, so nothing deeper is needed — and shallow push did succeed in testing, but only over `file://`; GitHub's receive path was never verified. Neither buys anything that matters: the constraint is disk, and disk is not close (§2.1). A repo big enough for the download to hurt is already refused by the size pre-flight (§4.4). Simplicity wins by default when the thing it is trading against is not scarce.

**Sequential by necessity** — each commit needs its parent's new SHA. Unlike the REST path, sequence no longer implies latency: fifty `commit-tree` calls are milliseconds, not seconds.

**The tree SHA is the whole trick.** Because it is reused verbatim, the rewrite is provably content-preserving: `git diff <oldSha> <newSha>` is empty by construction for every rewritten commit. **Verified end-to-end** on a seeded repo — after rewriting all three commits' messages, authors, and dates, the rewritten head's tree SHA was byte-identical to the backup ref's and `git diff` between them was empty. It is also why **a metadata rewrite cannot produce a merge conflict, ever.**

**Nothing is applied until the push.** `commit-tree` writes detached objects into the temp clone. A mid-loop failure discards a directory. There is no half-applied state and nothing to reconcile — and consequently no need for the persisted SHA map and resumable-cursor machinery the REST path required.

### 4.2 Applying: one atomic, leased push

```
git push --atomic \
  --force-with-lease=refs/heads/<branch>:<oldHead> \
  origin \
  <oldHead>:refs/backup/<branch>-<timestamp> \
  <newHead>:refs/heads/<branch>
```

Three properties in one command:

- **`--atomic`** — the backup ref and the branch move land together or not at all. No window in which history has moved but the restore point does not exist.
- **`--force-with-lease=<ref>:<expect>`** — the branch moves only if its remote value is still exactly `<oldHead>`, checked by the server as part of the update. This catches the realistic case: the user pushed from their laptop while the tab sat open. The explicit `<ref>:<expect>` form is required — the bare `--force-with-lease` relies on remote-tracking refs, which a freshly-created temp clone cannot meaningfully vouch for.
- **Backup ref creation is not a force** — it is a create, so it needs no lease of its own.

Restore points live in the user's own repo, never in ours — so nothing about the user's history is stored here, and a total loss of this app's database costs no user their ability to roll back. Listed newest-first in a first-class undo panel, not a buried menu.

### 4.3 Operational hardening

The rewrite now spawns subprocesses and writes to disk. Four things that follow:

**Never build a git invocation as a shell string.** Commit messages, author names, and branch names are user-controlled. Every git call is spawned with an argument array, and **the commit message goes in over stdin**, never argv — which sidesteps argv length limits as well as quoting.

**Keep the token out of `.git/config` and out of `ps`.** The obvious `https://x-access-token:TOKEN@github.com/...` remote writes the token to disk and exposes it in the process list. Instead: a plain remote URL, and the credential goes in as an `http.https://github.com/.extraHeader` carrying `Authorization: Basic base64(x-access-token:TOKEN)`, supplied through `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_n` / `GIT_CONFIG_VALUE_n`. That is config git reads from the environment, so it never lands in a file and never appears in argv. `GIT_TERMINAL_PROMPT=0` stops any interactive fallback, and because `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_SYSTEM` already point at the null device, no system credential helper exists to cache it.

The residue is honest rather than zero: the token is in the subprocess's environment, readable through `/proc/<pid>/environ` by the same uid. That is a strictly smaller surface than argv (world-readable via `ps`) or `.git/config` (persisted to disk), and it is why the container runs the worker as a non-root user with nothing else on the box.

**Temp clones are quota-managed.** A per-job directory under a dedicated path, removed in a `finally` on every exit path including crash and abort; a startup sweep for orphans left by a hard kill; a concurrency cap on simultaneous clones; and a size pre-flight (§4.4) that refuses before cloning rather than filling the disk and finding out.

**Clone hygiene.** `--bare` (no working tree), `--single-branch`, `--no-tags`. The rewrite is read-only with respect to the remote until step 5.

**The host's own git config must not apply.** `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_SYSTEM` point at the null device on every invocation, so the box's `user.name`, credential helpers, and `insteadOf` rewrites cannot leak into a user's commits. This is not theoretical — an early test run that omitted the author environment variables silently stamped the *host's* identity onto the rewritten commits. Because those variables are ignored rather than rejected by git older than 2.32, the server asserts the version at boot.

### 4.4 Window and pre-flight

**No fixed window. Rewrite scope is derived from edit depth.** Editing one commit 400 deep rewrites 400 commits; editing only the newest rewrites one. The worker computes that range itself — `git rev-list --reverse <branch>` to find the oldest edited SHA, then `git log --reverse <branch> --not <oldest>^@` for the commits from there to the head. The `^@` form means "all parents of", so excluding it yields an inclusive range that degrades correctly when the oldest edit is a root commit.

The 50-commit cap this replaced existed for a reason that no longer applies: the REST rewrite spent one content-creating request per commit against a 500/hour ceiling (§1.6). `commit-tree` writes local objects, the worker is always on, and jobs queue behind a concurrency cap — so the only remaining cost of a deep edit is the worker's own time, which nothing is waiting on but the user who asked for it.

Scope is **owned repos only** (`affiliation: owner`). Force-pushing a repo the user merely collaborates on rewrites history other people have already pulled; that blast radius is out of scope for v1. The picker lists owned repos only, and the API enforces it too: a rewrite or restore whose repo `owner.id` is not the signed-in user's GitHub id is refused with 403 before anything reaches the worker.

Before a push the API checks ownership, **branch protection** (`GET /repos/:o/:r/branches/:b/protection` and `GET /repos/:o/:r/rules/branches/:b`; a branch whose classic protection does not allow force pushes, or whose ruleset blocks them, gets a 409 with a plain reason), and **repository size** (`GET /repos/:o/:r` returns `size` in KB) checked against the disk budget before a clone starts.


### 4.5 Restoring

Rolling a branch back is the same push in the other direction, so it reuses the same code rather than growing a second write path.

**Listing costs one round trip and no clone.** `git ls-remote <url> 'refs/backup/*'` reads the restore points straight off the remote, which is why `POST /backups` on the worker answers inline instead of becoming a job. The ref name carries everything the panel shows: `refs/backup/<branch>-<ms>`, or `<branch>-<ms>-restore` when a restore cut it. A trailing `-restore` marks the kind, because a push ref always ends in digits. The rest is parsed back by taking the last dash as the split, so a branch containing dashes or slashes survives the round trip.

**Restoring runs as a job**, on the same stream a rewrite uses. The worker clones the branch, reads the tip to lease against, fetches the chosen backup ref, and hands the pair to the same `applyRewrite` from §4.2. Three properties fall out of that reuse:

- The rollback **cuts a restore point of its own** before it moves the branch, because that is what `applyRewrite` does. Undoing an undo is the same operation again.
- It **leases against the tip read from the clone**, not against whatever the browser last listed. A restore started from a stale panel is rejected by the server, not applied.
- Restoring to where the branch already is **pushes nothing**. Same `noop` path as a rewrite with no effective edits.

The fetch is cheap despite the clone being `--single-branch`: a restore point shares everything but the rewritten commits with the branch already on disk, so only those few objects travel.

**Verified against a local remote:** the round trip lands the branch back on the original commit, keeps the pre-restore state as a second restore point, and a push whose lease no longer matches fails with `stale info`, which is what `isLeaseRejection` matches on.

### 4.6 Download instead of push

The same rewrite has a second output. A job runs in `push` mode by default; in `download` mode it clones and rebuilds exactly as above, then stops before the remote. It moves the clone's branch ref to the new head, cuts a `git bundle` of that branch, and wraps the bundle in a zip alongside a README of the push commands. The browser fetches the file straight from the worker, and GitHub is never touched.

This is the cautious path and the no-force-push path in one. Someone who does not want the app pushing on their behalf, or who wants to inspect the result first, downloads it and pushes it themselves with the leased-push command in the README. Two shapes ship because the audiences differ: a `.bundle` for people comfortable with git, and a `.zip` wrapping it with instructions for people who are not.

The artifacts live under a dedicated root, not the temp clone, so they outlive the clone's cleanup; they are removed when the job is swept from memory (~10 minutes) and on boot. A download job cuts no restore point, because it changes nothing to restore from. The `remote` override that makes `withRepo` and `listBackups` testable against a local path is the same seam the offline pipeline test drives, and it never comes from a job payload.

---

## 5. Audit engine

Runs on load over the last 100 commits of the default branch, the same commits the list shows. The email and name checks cover only the signed-in user's commits: those GitHub links to their account, and every unlinked one except those under another account's noreply address. An unlinked email is the mistake the audit looks for, so its author name cannot decide. The name check flags only the commits under a minority name. Findings are ranked by impact, not count; the email check sits first whenever it fires, because it's the highest-value and least-known problem.

| Check | Data source |
|---|---|
| Author email not linked to the account | `GET /user/emails` ∩ commit author emails |
| Vague messages | Every word of the subject is filler like `wip`, `fix`, `tweak`, `stuff` or `typo`, in any case or punctuation. One real word, in any language, makes it precise |
| Web-editor defaults | Message matches `Update <filename>` |
| Off-hours clustering | Author date hour ∈ 01:00–05:00, local offset — **clone only** |
| Inconsistent author name | Distinct `commit.author.name` values |
| Squash candidates | Consecutive commits with an identical single-file `files[]` |
| No convention | Messages don't parse as Conventional Commits (opt-in) |
| Timezone anomaly | Distinct UTC offsets in author dates — **clone only** |

**Most of the audit runs off REST reads and needs no clone**, so it is available before, and independent of, any rewrite. The two date-shaped checks are the exception, and not by choice: REST normalizes every commit date to UTC and drops the original offset (§9), so a local hour and a set of distinct offsets are both unrecoverable from it. Those two run against `git log --format=%aI` in a clone, behind a deep scan the user asks for, rather than dragging a clone into every page load.

For a backdated commit to actually register as a contribution, all of these must hold: the author email is verified on the account; it's on the default branch (or `gh-pages`); the repo is owned by the user and isn't a fork; private repos need "include private contributions" enabled; and the graph cache has caught up. The UI states these rather than letting users guess.

Two known-flaky behaviors to surface, not hide: GitHub doesn't reliably backfill graphs for commits originally made under a different account even after the email is verified, and GitHub reserves discretion not to display activity patterns it considers suspicious.

---

## 6. Error states

| Condition | Response |
|---|---|
| Missing env var at boot | Throw before `listen` |
| `git` not on PATH at boot | Throw before `listen` |
| `state` mismatch or missing on callback | Redirect to frontend with `?error=` |
| `error` in the callback query (user cancelled) | Redirect to frontend with our own fixed wording. The query string is attacker-controlled, so its text is never shown |
| GitHub returns `error` on token exchange | Redirect to frontend with GitHub's error description |
| Token exchange network failure | Redirect to frontend with a generic error; log `err.message` only |
| No JWT cookie on `/api/auth/me` | 401 `Not authenticated` |
| Valid JWT, user record gone | 403 — the session outlived its user |
| Stored token rejected by GitHub (401) | 401; force re-auth. The user revoked us at GitHub |
| Token fails to decrypt | 500, and fail loudly. **Never** pass a malformed value through as a bearer token |
| Revoke fails during disconnect | 502, nothing cleared — cookie and User record both survive so the user can retry. Revoke runs before either is touched, precisely so a failure here costs nothing |
| Revoke during disconnect returns 404 | Usually the token is already revoked. GitHub also answers 404 to bad client credentials, so disconnect checks that the token now gets a 401 from `GET /user`, then deletes the account. If the token still works, 502 and nothing is cleared |
| Worker unreachable from the API | 502 before any job exists. Nothing was dispatched, nothing to clean up |
| Worker rejects the shared secret | 502. A misconfiguration, not a user error — never surface it as an auth failure to the user |
| Worker rejects the payload (400) | 502. A 400 means the API built the job wrong; that is a bug here, not something the user can act on |
| Rewrite or restore on a repo the user does not own | 403 before anything is dispatched (§4.4) |
| Repo larger than the disk budget | Refuse before cloning, with the real number. The worker owns the limit and answers 413; the API relays it |
| Nothing actually changed | No push at all. Rewriting with no edits maps every commit to itself, and pushing that would cut a backup ref and force-move a branch to where it already is |
| SSE stream drops mid-job | The job continues; it does not depend on a listener. `EventSource` reconnects and the worker replays the events it missed |
| Browser attaches after the job finished | Replay the buffered events, then close. Jobs are retained ~10 minutes past completion for exactly this |
| Clone fails or is interrupted | Nothing was pushed. Delete the temp directory, report, offer retry |
| Disk full mid-clone | Same as above; the startup sweep catches anything a hard kill leaves |
| Concurrency cap reached | Queue the job behind the cap and publish a `queued` phase, so the wait does not read as a hung clone. Never clone anyway |
| Branch protected | Block. Explain. Never offer to disable the rule. |
| Restore point list is stale | The restore leases against the tip read from the clone, so a rollback built on a stale list is rejected. Re-list and retry |
| Restore target is already the branch tip | No push. Nothing to move, and no reason to cut another restore point |
| Head moved since the plan was built | The `--force-with-lease` is rejected by the server; nothing moved. Re-fetch, rebuild the plan |
| Push rejected for any other reason | Nothing moved — the push is atomic. Report GitHub's message verbatim |
| 401 mid-job | Nothing was pushed. Re-auth and re-run; the job is cheap to repeat |
| 403 secondary rate limit on reads | Not handled yet. The read fails and the user retries |
| Diff too large for a suggestion | Fall back to changed filenames |
| LLM unavailable | Degrade to a plain text field; the app still works |
| Merge commit in window | Allow (multiple parents are fine), flag in UI |
| Tab closed mid-rewrite | Nothing applied; the temp clone is swept. `beforeunload` guard |
| Graph not updated after apply | Pre-empt on the success screen: cached, up to 24h |
| Worker restarted mid-job | Nothing applied. Temp clones swept at startup, in-memory job state is gone, and the correct recovery is to re-run — the job is cheaper to repeat than to resume |

The shape of this table is the point: because nothing reaches the remote until one atomic push, almost every failure has the same recovery — throw the directory away and start over.

---

## 7. Milestones

| # | Deliverable | Gate | Status |
|---|---|---|---|
| M0 | OAuth round-trip, session, logout, disconnect+revoke | Login works, token never reaches the browser | ✅ done |
| M1 | Repo picker, commit fetch, **`worker/src/git.js` + restore points + restore UI** | Can clone, snapshot, and roll back before any edit exists | ✅ done |
| M2 | Audit engine + cards (email check first), message editing, review, apply | End-to-end on the highest-value finding | ✅ done |
| M3 | Timeline scrubber, drag/box-select/offset re-tag, heatmap preview | The headline date feature | ✅ done |
| M4 | LLM message suggestions with diff pane | The differentiator | ✅ done |
| M5 | Squash, author rewrite, Portfolio Prep preset, keyboard map | v1 complete | ✅ done |

**What shipped differs from two rows above.** M3's timeline scrubber gave way to a date picker on each commit row plus a bulk toolbar that nudges or re-tags a selection. M5's keyboard map was dropped, then returned with the UX redesign as the fix queue keys (§2.4). Author editing lives in the commit list: per commit from the author name, or in bulk from the selection toolbar. Removing AI co-author trailers is part of "Fix all".

**M1 ships before M2, always.** Shipping edit before undo is how you earn a bug report titled "it deleted my history."

**M1 now carries the clone-and-push machinery**, not just the API calls it used to. That is deliberate: the restore-point flow exercises clone, atomic push, and lease rejection end-to-end before a single commit is ever rewritten.

---

## 8. Out of scope

**Deferred to `git-filter-repo`:** reorder, drop, split, and secret-stripping. These change trees, which is a different problem in kind from changing metadata:

- They need every historical **blob**, so they need a **full, unbounded clone**. filter-repo fails with `Blob not found` on a partial or sparse clone and refuses shallow clones outright — so neither the depth bound §4 relies on nor any filter is available. Their clone cost is the whole repository, every time.
- They need a **real 3-way merge engine**, because dropping or reordering a commit can genuinely conflict. §4's rewrites cannot (§4.1).
- Driving filter-repo means `--commit-callback`, whose body is **evaluated as Python source**. Interpolating a user-supplied commit message into that string is remote code execution on the box. Any use of it must pass the edit plan out-of-band — write JSON to a file, have the callback read it keyed by original SHA — and never by string interpolation.

**Correcting an earlier framing:** filter-repo is not the general-purpose engine this app was going to unify on. It is a specialized tool for tree-changing rewrites. For metadata, `commit-tree` is smaller, faster, cheaper to clone for, and free of the callback injection surface.

**Not building:** non-GitHub hosts, editing file contents, preserving GPG/SSH signatures (structurally impossible), and any form of activity manufacturing — no empty-commit generation, no graph art, no gap filling. That last one is a recorded product decision, not an oversight; see README.

---

## 9. Open questions

**Resolved by measurement** (seeded repo, git 2.36, `file://` remote):

- ~~Does `git push` from a blobless clone send only the new commits?~~ **No.** Push faults every skipped blob back in: 71 KB clone → 686 KB after push, against 670 KB for a plain full clone. `--filter=blob:none` is a pessimization here and has been removed (§1.7). `GIT_NO_LAZY_FETCH=1` does not prevent it.
- ~~Does the rewrite preserve content?~~ **Yes, verified.** Rewritten head and backup ref had identical tree SHAs and an empty `git diff`.
- ~~Does the atomic leased push work?~~ **Yes.** `--atomic` landed the backup ref and the branch move together; `--force-with-lease=<ref>:<sha>` was accepted with the correct expected value.

**Resolved from documentation:**

- ~~Does the contribution graph bucket by author date or committer date?~~ **Author date** (§1.8). GitHub's commit-troubleshooting page states it plainly, which the contributions page does not, so the planned 24-hour experiment is unnecessary and M3 is unblocked. Worth one sanity check on a real repo before the timeline ships, but not as a gate.

Still open:

- ~~Does the REST API preserve the original UTC offset in `commit.author.date`?~~ **No. Measured.** `nodejs/node` `0947809` is authored `10:57:18 -0500` in the raw commit; REST returns `2026-09-03T15:57:18Z`, and `GET /git/commits/:sha` returns the same. Every date comes back normalized to UTC and the original offset is gone. So the two date-shaped checks in §5 cannot run on REST, and M3's timeline cannot read offsets from it either. Both read `%aI` from the clone instead (§5).
- Should committer date follow author date by default? (Proposed: follows unless explicitly set.) Subsumed by the above.
- What is the disk budget, and what repo size does the pre-flight refuse at (§4.4)? Now the only ceiling on a rewrite, since the commit window is gone.
- A commit in the window is already referenced by a merged PR — warn or hard-block?
- Does the audit run on the default branch only, or all branches? (Contributions only count on the default branch, which argues for default-only in v1.)
- Move to PKCE now, or after M2?
