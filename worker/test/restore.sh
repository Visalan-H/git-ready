#!/usr/bin/env bash
# Exercises the git semantics the restore path depends on, against a local remote.
#
# Nothing here talks to GitHub, so it is safe to run anywhere and fast enough to run
# on every change to worker/src/git.js. It asserts the three properties that make a
# rollback safe:
#
#   1. an atomic leased push cuts the restore point and moves the branch together
#   2. restoring lands the branch back on the original commit
#   3. a push whose lease no longer matches is rejected, with the stderr that
#      isLeaseRejection() matches on
#
# Usage: bash worker/test/restore.sh
set -euo pipefail

ROOT=$(mktemp -d)
trap 'rm -rf "$ROOT"' EXIT

git init -q --bare "$ROOT/origin"

git init -q -b main "$ROOT/work"
cd "$ROOT/work"
git config user.email test@example.com
git config user.name Test

echo one > a.txt && git add . && git commit -qm first
echo two > b.txt && git add . && git commit -qm second
git remote add origin "$ROOT/origin"
git push -q origin main

ORIGINAL=$(git rev-parse main)

# Stand in for one rewrite: same tree, same parent, new message. This is what
# rewriteCommits() produces, and applyRewrite() is the push below.
REWRITTEN=$(GIT_AUTHOR_NAME=Test GIT_AUTHOR_EMAIL=test@example.com \
            GIT_COMMITTER_NAME=Test GIT_COMMITTER_EMAIL=test@example.com \
            git commit-tree "$(git rev-parse main^{tree})" -p "$(git rev-parse main^)" -m rewritten)

git push -q --atomic --force-with-lease="refs/heads/main:$ORIGINAL" origin \
    "$ORIGINAL:refs/backup/main-1000000000000" \
    "$REWRITTEN:refs/heads/main"

[ "$(git ls-remote origin refs/heads/main | cut -f1)" = "$REWRITTEN" ] \
    || { echo "FAIL: branch did not move to the rewritten commit"; exit 1; }
[ "$(git ls-remote origin refs/backup/main-1000000000000 | cut -f1)" = "$ORIGINAL" ] \
    || { echo "FAIL: restore point does not hold the original commit"; exit 1; }
echo "ok: rewrite pushed, restore point cut in the same push"

# The restore path: clone the branch, fetch the restore point, push it back.
git clone -q --bare --single-branch --no-tags --branch main "$ROOT/origin" "$ROOT/restore"
cd "$ROOT/restore"

HEAD_SHA=$(git rev-parse main)
REF=$(git ls-remote origin 'refs/backup/*' | cut -f2)
git fetch -q --no-tags origin "$REF:$REF"
TARGET=$(git rev-parse "$REF")

git push -q --atomic --force-with-lease="refs/heads/main:$HEAD_SHA" origin \
    "$HEAD_SHA:refs/backup/main-2000000000000" \
    "$TARGET:refs/heads/main"

[ "$(git ls-remote origin refs/heads/main | cut -f1)" = "$ORIGINAL" ] \
    || { echo "FAIL: restore did not land the branch back on the original commit"; exit 1; }
[ "$(git ls-remote origin refs/backup/main-2000000000000 | cut -f1)" = "$REWRITTEN" ] \
    || { echo "FAIL: restore did not save the state it replaced"; exit 1; }
echo "ok: restore rolled the branch back and saved what it replaced"

# Someone pushes from their laptop while the tab sits open.
cd "$ROOT/work"
git fetch -q origin && git reset -q --hard origin/main
echo three > c.txt && git add . && git commit -qm "pushed from the laptop"
git push -q --force origin main

cd "$ROOT/restore"
STALE=$(git rev-parse main)
if OUT=$(git push --atomic --force-with-lease="refs/heads/main:$STALE" origin \
         "$TARGET:refs/heads/main" 2>&1); then
    echo "FAIL: a stale lease was accepted"; exit 1
fi
grep -qiE 'stale info|fetch first|non-fast-forward' <<< "$OUT" \
    || { echo "FAIL: rejection did not match isLeaseRejection(): $OUT"; exit 1; }
echo "ok: stale lease rejected, and the message is one isLeaseRejection matches"

echo "all restore checks passed"
