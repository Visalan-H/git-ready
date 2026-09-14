# M3 — Timeline scrubber and contribution preview

Status: built. This is the design of record for the M3 date feature, written against the
code in `frontend/src/components/Timeline.tsx`, `Heatmap.tsx`, and `frontend/src/lib/dates.ts`.

## Problem statement

A developer's contribution graph is read by recruiters as a proxy for how they work, and
it is often wrong through no fault of the commits themselves. A machine set to UTC stamps
every commit at the wrong hour. A laptop that never had its timezone fixed after a move
files a week of evening work onto the wrong day. Real work made at 9pm IST lands at
3:30pm UTC, and a green square that should sit on Monday sits on the Monday before. The
person cannot see this happening and has no single place to correct it. Editing a commit
date by hand means `git rebase` with `GIT_AUTHOR_DATE` exported per commit, which almost
nobody does and nobody does in bulk.

## Solution

A timeline that draws every commit in the audit window as a marker on a horizontal time
axis, placed by the date the contribution graph actually counts, which is the author date
read in its own UTC offset. The user drags a marker to move its date, drags a rectangle
across empty track to select a cluster, and moves the whole selection at once. A single
offset control re-tags a selection into a real timezone, keeping the instant and rewriting
only the label, which is the one move that fixes a machine stuck on UTC.

Below the timeline, two contribution grids sit side by side, before and after, on one
shared intensity scale. The user sees the exact squares that will move before committing to
a force-push. No number is invented and no square is added that a real commit does not back.

## User stories

1. As a developer whose machine was set to UTC, I want to drag a commit to the evening it
   was actually made, so that the contribution graph shows the day I really worked.
2. As a developer who moved timezones without fixing my laptop, I want to re-tag a run of
   commits into my real offset, so that a week of work stops landing on the wrong days.
3. As a developer with commits misfiled by an hour, I want to type `+5:30` and apply it to
   the whole window, so that I fix the timezone in one move instead of editing each commit.
4. As a user, I want to select a cluster of commits with a box drag, so that I can move a
   whole afternoon of work together without touching each marker.
5. As a user, I want a marker I have edited to change color, so that I can tell at a glance
   which dates are pending and which are original.
6. As a user, I want the marker's exact date to appear when I hover it, so that a dense
   cluster stays readable but the detail is one hover away.
7. As a user, I want a live before-and-after contribution grid, so that I can see which
   green squares move before I force-push anything.
8. As a user, I want both grids drawn on the same shade scale, so that a square that moved
   does not also change color for a reason I did not ask for.
9. As a user, I want each grid to report its commit total and active-day count, so that I
   can confirm the edit conserved commits and only redistributed them.
10. As a user, I want the timeline and the heatmap to read the same effective date as the
    review pane and the eventual rewrite, so that what I see is what gets pushed.
11. As a user editing a message and a date on the same commit, I want each edit to survive
    the other, so that dragging a date never wipes a message I rewrote.
12. As a user, I want a date edit that lands back on the original value to disappear from the
    pending set, so that a no-op drag does not force a rewrite of the whole history above it.
13. As a user reviewing the plan, I want the before/after log to show each commit's day, so
    that a date change reads as plainly as a message change does.
14. As a user in Bengaluru and a user in Berlin, I want the timeline to place a commit
    identically, so that the view never depends on the browser's own timezone.
15. As a user with a single-commit window or every commit on one instant, I want the axis to
    still render, so that the timeline degrades instead of collapsing to a divide-by-zero.
16. As a user during a running job, I want the timeline and controls disabled, so that I
    cannot start an edit against commits that are mid-rewrite.

## Implementation decisions

The date math lives in one pure module, `frontend/src/lib/dates.ts`, and every component
is a thin consumer of it. This is the single seam the feature is built and tested at.

The graph buckets by author date (PRD 1.8), so the timeline edits `authorDate` only. The
committer date follows on the worker through the existing fallback in `worker/src/git.js`
(`committerDate ?? authorDate ?? original`), so M3 needs no backend or worker change.

An edit is an instant plus the offset the day is counted in, never a bare instant. Every
helper in `dates.ts` keeps the offset explicit:

- `offsetOf(iso)` reads minutes east of UTC from the ISO tail; `Z` and a missing offset are 0.
- `shiftIso(iso, minutes)` moves the instant and keeps the offset. This is a drag.
- `applyZone(iso, offsetMinutes)` keeps the instant and rewrites the offset. This is the
  timezone re-tag, the IST fix. `02:00Z` at +330 becomes `07:30+05:30`, the same moment.
- `dayKey(iso)` returns the `YYYY-MM-DD` the graph files the date under.
- `parseOffset(text)` accepts `+5:30`, `-8`, `05:30`, `+0530`, capped at ±14:00 so a
  fat-fingered `+50` is rejected rather than applied.

Markers are positioned by wall-clock milliseconds, `Date.parse(iso) + offsetOf(iso)*60000`,
not by the raw instant, because the graph and the user both reason in wall-clock time. Two
commits at the same instant in different offsets belong on different days and must draw on
different days.

REST normalizes every date to UTC and drops the original offset (PRD 9), so an unedited
commit starts at offset 0 and the offset control is how a real zone gets attached. The M3
timeline cannot read original offsets from REST and does not try.

The pending-edit contract is the extended `Edit` type in `frontend/src/lib/github.ts`:
`{ message?: string; authorDate?: string }`, keyed by SHA. Message and date are independent
fields that merge rather than overwrite. `Workspace.update(sha, patch)` merges the patch,
drops any field that matches the original, and drops the commit entirely when no field is
left, because an edit at depth N rebuilds every commit above it and a no-op deep edit would
rewrite the whole log for nothing.

The heatmap draws two grids from the same commit list, `before` bucketed with no edits and
`after` bucketed with the pending edits, over a rectangle wide enough to hold both. Day math
is anchored at UTC midnight and read back with `getUTC*` so the browser's zone stays out of
it. The range widens to whole weeks and caps at the most recent 53 weeks. One shared max
sets level 4 for both grids.

The drag interaction snapshots the grabbed markers' start dates so a live shift is always
relative to the grab point and never compounds on the edits it just reported. Window
`pointermove`/`pointerup` listeners are subscribed by an effect keyed on the drag kind, and
the marker guard for an empty window sits after every hook so hook order stays stable across
an empty-to-full transition.

## Testing decisions

A good test here asserts the date arithmetic, not the DOM. The behavior worth locking down
is offset-preserving math that never consults the host timezone, and that is exactly what
lives in the pure module.

`frontend/src/lib/dates.test.ts` tests `dates.ts` directly with `bun:test`, the same runner
and style as `backend/test/audit.test.js`, which is the prior art. It covers `offsetOf`,
`formatOffset`, `shiftIso` (instant moves, offset kept), `applyZone` (instant kept, offset
rewritten, the IST case), `dayKey` across an offset boundary, and `parseOffset` accept and
reject cases including the ±14:00 cap. Eight tests, all passing under `bun test`.

The components are deliberately not unit-tested. They hold no logic the pure module does not
already cover, and a jsdom pointer-drag harness would test the framework more than the
feature. The merge rule in `Workspace.update` is the one piece of component logic with real
branching; it is small and covered indirectly by the date and message paths sharing it.

## Out of scope

The two date-shaped audit checks, off-hours clustering and timezone anomaly, stay deferred.
Both need the original offset, which REST drops, so both need a clone (PRD 5). M3 edits
dates; it does not audit them.

Snap-to-grid and redistribute-evenly, floated in the milestone title, are not built. Drag,
box-select, and offset re-tag cover the real jobs; a snap grid is polish and redistribution
edges toward the activity-manufacturing the product refuses (PRD 8).

## Further notes

The offset control applies to the current selection, or to the whole window when nothing is
selected, which makes the common case, a machine stuck on one wrong zone, a two-action fix:
select nothing, apply the offset.

The `hourOf` and `authorDate` helpers exist in `dates.ts` ahead of their consumers.
`authorDate` is used by the heatmap; `hourOf` is there for the deferred off-hours story and
is the marker for [[m5-audit-clone-checks]] when that lands.
