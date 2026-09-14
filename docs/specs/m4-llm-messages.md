# M4 — LLM commit-message suggestions

Status: planned. This specs the next milestone (PRD 7). Nothing here is built yet.

## Problem statement

Half of what the audit flags is bad commit messages: `wip`, `fix`, `update`, `asdf`, and
GitHub's own `Update README.md` web-editor default. The M2 editor lets a user rewrite a
message, but it hands them a blank field and the same blank page that produced the bad
message the first time. Someone looking at fifty commits titled `fix` is not short on the
will to improve them; they are short on the time to write fifty good ones by hand. The tool
finds the problem and then asks the user to solve it exactly as slowly as before.

## Solution

For any commit, the user asks for a suggested message. The server reads that commit's diff,
sends it to an LLM with the commit's current message for context, and returns a proposed
message. The user sees the suggestion next to the diff it was drawn from, edits it or takes
it as is, and it flows into the same pending-edit set M2 already rewrites and force-pushes.
The diff pane is the honesty check: the suggestion sits beside the actual change, so the user
approves a message they can verify against the code, not one they have to trust blind.

The feature degrades cleanly. If the LLM is unreachable, the field stays a plain editable
text box and the rest of the app works. If the diff is too large to send, the suggestion
falls back to the list of changed filenames.

## User stories

1. As a developer with a commit titled `fix`, I want a suggested message drawn from its
   diff, so that I can improve it without rereading the change and writing prose from scratch.
2. As a developer improving many messages, I want to request a suggestion per commit, so
   that I can move through a run of bad messages quickly.
3. As a user, I want the diff shown next to the suggestion, so that I can check the message
   against the actual change before I accept it.
4. As a user, I want to edit a suggestion before accepting it, so that the model's guess is a
   starting point and not a take-it-or-leave-it.
5. As a user, I want an accepted suggestion to enter the same pending-edit set as a hand-typed
   message, so that review, apply, and force-push work exactly as they already do.
6. As a user, I want a suggestion I accepted and then reverted to the original to drop out of
   the pending set, so that a no-op does not rewrite the history above it.
7. As a user, I want the request to show a pending state and be cancelable or at least not
   block the rest of the UI, so that a slow model does not freeze my session.
8. As a user whose commit has a very large diff, I want the suggestion to fall back to the
   changed filenames, so that I still get a useful starting message instead of an error.
9. As a user when the LLM is down, I want the message field to stay a plain editable box, so
   that the app still lets me rewrite messages by hand.
10. As a user, I want a failed suggestion to report plainly and let me retry, so that a
    transient error does not look like a broken feature.
11. As a security-conscious user, I want the LLM key to stay on the server, so that no
    credential ships to the browser, matching how the GitHub token is handled.
12. As a user editing both the message and the date of one commit, I want a suggestion to set
    only the message, so that it never disturbs a date edit on the same commit.
13. As a user, I want the diff fetched only when I ask for a suggestion, so that opening the
    audit does not pull a patch for every commit up front.
14. As a maintainer, I want every call to `api.github.com` and to the LLM to stay inside its
    one service module, so that the token and the LLM key each have a single spend site.

## Implementation decisions

One backend seam. A new module, `backend/services/suggest.js`, exposes a single function
that takes a diff and the current message and returns a suggested message. The route calls
only that function. The LLM endpoint and key live behind it, the same way `services/github.js`
is the only site that spends the GitHub token and `utils/githubOAuth.js` the only site that
spends the client secret (PRD 2.3).

The diff comes from GitHub over REST, so the fetch belongs in `services/github.js`, not in
the suggestion module. Add a `getCommitPatch(storedToken, owner, repo, sha)` there that reads
`GET /repos/:o/:r/commits/:sha` and returns the per-file patch text and the changed filenames.
This keeps the rule that no call to `api.github.com` happens outside that module.

The API route is `POST /api/repos/:o/:r/suggest` with body `{ sha }`. It fetches the patch
through `services/github.js`, calls `services/suggest.js`, and returns `{ message }`. It does
not touch the pending-edit set; accepting the suggestion is a client action that calls the
existing `edit(sha, message)` path, so the suggestion enters `Edits` exactly as a hand-typed
message does and inherits the M2 merge, drop-on-noop, and rewrite-scope rules unchanged.

The LLM key is a new required env var validated at boot in `server.js`, alongside the
existing vars (PRD 3.3). It never reaches the browser. The suggestion service builds the
prompt from the diff plus the current message and returns text only; it holds no GitHub token
and no user record, so it is not a second decrypt site.

Two degradations are contract, not afterthought (PRD 5, 6):

- Diff too large. `getCommitPatch` reports the diff size; past a threshold the route sends the
  changed filenames instead of the full patch, and the suggestion is drawn from those. The
  response marks that it fell back so the UI can say so.
- LLM unavailable. The route returns a plain error the client renders as "suggestion
  unavailable", and the message field stays an ordinary editable box. The app does not depend
  on the suggestion path for anything else.

The frontend adds a suggestion affordance and a diff pane to the commit-editing UI
(`CommitList` and a new diff/suggestion component), wired through a `suggestMessage(fullName,
sha)` call in `frontend/src/lib/github.ts`, matching the existing `fetchAudit` /
`startRewrite` client shape. The diff is fetched lazily, only when the user asks for a
suggestion on that commit.

## Testing decisions

A good test asserts the shape of what the service returns and how the route degrades, not the
model's wording, which is not deterministic and not the thing under test.

`backend/services/suggest.js` is the seam. Test it with a fake LLM client injected in place
of the real endpoint, so the test asserts prompt construction and the mapping from a stubbed
model response to a returned message with no network call. Prior art is
`backend/test/audit.test.js`, which tests a pure engine directly with `bun:test`.

The route's two degradation paths are the other tests worth writing: a stubbed oversized diff
routes to the filename fallback and marks it, and a stubbed LLM failure returns the plain
error rather than a 500 that looks like a crash. Test these at the service or a thin route
layer with the LLM and GitHub calls stubbed, so no real token or key is needed.

Do not test the model's output quality or the diff pane's rendering. The first is not
deterministic; the second holds no logic beyond displaying text the server already returned.

## Out of scope

Batch or automatic suggestion of every message at once. Per-commit, user-initiated only.
Bulk generation edges toward writing history the user did not read, and the diff-pane check
depends on the user looking at one change at a time.

Streaming the suggestion token by token. A single returned message is enough for a message
that is one line long; streaming is UI polish, not a v1 requirement.

Suggesting anything other than the message. Author name, date, and squash are M3 and M5, and
the suggestion path sets only `Edit.message`.

## Further notes

The suggestion is the differentiator in the milestone table (PRD 7), and its value is
bounded by the same honesty rule as the rest of the app. It proposes a message for a change
the user can see and never manufactures a change or a contribution. The diff pane is what
keeps it a suggestion the user verifies rather than a wall of generated text they rubber-stamp.

The one-line-per-suggestion prompt should ask for a Conventional Commits style message when
the repo's history already parses as Conventional (the audit's opt-in "No convention" check
knows this), so a suggestion matches the repo it lands in. This links [[m3-date-timeline]]
only in that both edits share the one `Edits` set and the one force-push.
