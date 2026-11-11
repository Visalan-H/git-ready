#!/bin/sh
# Sign the commits GitReady rewrote, so GitHub shows them as Verified.
#
#   sh sign.sh <rewritten-branch> <remote-branch>
#   sh sign.sh main-rewritten origin/main
#
# A rewritten commit is a new commit, and GitHub only marks a commit Verified when
# its committer signed it with a key registered on their account. GitReady cannot do
# that for you, because it never has your key. This script does it on your machine,
# with whatever key your git already signs with (user.signingkey).
#
# Only commits that <remote-branch> does not already have are touched. Each keeps its
# files, message, author and both dates. You become the committer, since that is the
# identity GitHub checks the signature against, so user.email must be an address
# verified on your GitHub account.
set -e

usage="usage: sh sign.sh <rewritten-branch> <remote-branch>"
branch=${1:?$usage}
base=${2:?$usage}

map=$(mktemp -d)
trap 'rm -rf "$map"' EXIT

count=0
new=$(git rev-parse --verify "$branch")

# Parents before children, so every parent already has its signed replacement.
for sha in $(git rev-list --topo-order --reverse "$branch" --not "$base"); do
    parents=""
    for parent in $(git rev-list --parents -n 1 "$sha" | cut -s -d' ' -f2-); do
        if [ -f "$map/$parent" ]; then parent=$(cat "$map/$parent"); fi
        parents="$parents -p $parent"
    done

    # The tree is reused as it is, so no file can change. The message is read raw,
    # past the header's closing blank line, so it survives byte for byte.
    new=$(git cat-file commit "$sha" | sed '1,/^$/d' |
        GIT_AUTHOR_NAME=$(git log -1 --format=%an "$sha") \
        GIT_AUTHOR_EMAIL=$(git log -1 --format=%ae "$sha") \
        GIT_AUTHOR_DATE=$(git log -1 --format=%aI "$sha") \
        GIT_COMMITTER_DATE=$(git log -1 --format=%cI "$sha") \
        git commit-tree -S "$sha^{tree}" $parents)

    echo "$new" > "$map/$sha"
    count=$((count + 1))
done

git update-ref "refs/heads/$branch" "$new"
echo "Signed $count commits. $branch is now $new."
