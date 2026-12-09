<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/brand/gitready-logo-dark.png">
  <img alt="GitReady" src="frontend/public/brand/gitready-logo-light.png" width="480">
</picture>

# Rewrite history. Like it never happened.

Your code is good. Your commit history says `wip`, `asdf` and `fix again`.

GitReady fixes that from your browser. Sign in with GitHub, pick a repo, and push a clean history in minutes. It's free.

**[Open GitReady](https://gitready.visalan.me)** or **[try the demo](https://gitready.visalan.me/?demo)**. The demo needs no sign-in.

## Why it matters

You put three repos on your resume. A recruiter clicks one and sees this:

```
a3f9c21  asdf
7e21b04  fix
c1d0f8a  wip
9b4e2f1  Update README.md
2f8c194  fix again
```

Half of those commits used an old work email, so they never showed up on your contribution graph. The months you worked hardest look empty.

## What it fixes

- **Vague messages.** `wip` becomes `feat(auth): add password login`. GitReady reads each commit's changes and suggests a clear message. You accept it, edit it, or write your own.
- **Wrong emails.** Commits made under an old email don't count on your graph. Move them to your real address, and they count.
- **AI co-authors.** Remove the `Co-authored-by: Claude` and Copilot lines in one click. Real people keep their credit.
- **Name mix-ups.** "visalan", "Visalan H" and "vh" become one name.
- **Wrong dates.** Fix one commit's date, or shift a whole batch into the right timezone.
- **Fix, fix, fix again.** Squash a run of tiny fixes into the one commit they belong to.

## How it works

1. **Sign in with GitHub.** GitReady puts your messiest repos at the top.
2. **See what's wrong.** It checks your last 100 commits and lists every problem it found.
3. **Fix it.** One by one, or press **Fix all**.
4. **Check the before and after.** You see your history now beside your history after the push.
5. **Hold to push.** Done. Your new history is on GitHub.

## You can always go back

Rewriting history sounds scary. GitReady makes it safe.

- **A backup comes first, every time.** Before each push, GitReady saves your old history in your own repo. One click puts it back.
- **Your code never changes.** Only messages, names, emails and dates change. Every file stays exactly as it was.
- **It won't overwrite new work.** If you pushed from your laptop in the meantime, GitReady stops and changes nothing.
- **Your GitHub login stays private.** Your access key never reaches the browser, and GitReady stores no code and no history.

On a public repo, anyone can see the backups. Delete them from the Backups page once you're happy with the push.

## Let your coding agent do it

Claude Code, Codex and other coding agents can run `gitready check` and `gitready fix` from the terminal. You sign in once in the browser, and the agent never sees a key. Nothing is pushed until `gitready apply` or `gitready fix --yes` runs.

## Keep your Verified badges

A pushed rewrite loses GitHub's Verified badge on the changed commits, because GitReady doesn't hold your signing key. If the badges matter to you, choose **Download instead**. You get the fixed history as a file with a script that signs it with your own key, and then you push it yourself.

## What it won't do

GitReady cleans up real work. It doesn't invent work.

There are no fake commits and no contribution-graph art. You can fix a date, but you can't fill an empty month with activity that never happened.

---

Built by Visalan H. How it's built: [ARCHITECTURE.md](./ARCHITECTURE.md).
