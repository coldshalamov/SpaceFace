#!/usr/bin/env bash
# Commit only YOUR changes to files that other agents also have uncommitted edits in.
# A busy file is never a reason to stop: snapshot it, edit it, commit your part.
#
#   bash scripts/fleet/own-commit.sh begin  --as=<job> <path> [...]             # BEFORE you edit: remember the file as it is now
#   bash scripts/fleet/own-commit.sh commit --as=<job> "<message>" <path> [...] # AFTER: commit what changed since your `begin`
#   bash scripts/fleet/own-commit.sh sync   <path> [...]                        # only if commit warned: bring the shared index to HEAD
#
# The owner is --as=<job> (anywhere on the line), else $OWN_COMMIT_AS. Each owner keeps its own
# snapshots in .devshots/fleet/own-commit-as/<owner>/, so another agent's `begin` or `commit` on the
# same file never moves yours, and a commit re-snapshots only its own owner's copy. With no owner,
# every caller shares the old slot .devshots/fleet/own-commit/, where one agent's begin or commit can
# make another's commit drop or steal edits: always pass --as.
#
# `begin` makes no commit. Never run `git commit` without naming paths: it commits the shared index,
# and any entry left stale there undoes that landing while the files stay on disk.
#
# For each path the commit contains HEAD's version plus exactly the changes made since this owner's
# `begin` (three-way: HEAD + (now − snapshot)). Edits already in the file at `begin` stay in the
# working tree, uncommitted, exactly as they were. The snapshot is a picture of the whole file, so an
# edit another agent makes AFTER your `begin` and before your commit counts as yours and rides along;
# coordinate before editing the same lines. If the three-way merge cannot separate an earlier
# edit, the entire batch stops without changing HEAD, the index, the files or the snapshots.
# A path with no snapshot is a whole-file commit: use this only for new files and paths you have
# checked are yours alone. The index and the working tree are never reset,
# stashed or checked out; HEAD moves by compare-and-swap, so other agents' commits landing meanwhile
# are kept. After a commit the owner's snapshot becomes exactly the bytes that were committed from.
#
# Speed: this repo has thousands of packs, so every git process that reads objects costs about a
# second. A commit runs a fixed handful of them however many paths it names (one ls-tree, one
# cat-file --batch, one hash-object --stdin-paths, one update-index --index-info per index), and a
# retry after another agent moved HEAD reuses the blobs when HEAD did not change those paths.
set -u
MERGE_HELPER=own-commit-merge.mjs
[[ ${BASH_SOURCE[0]} == */* ]] && MERGE_HELPER="${BASH_SOURCE[0]%/*}/$MERGE_HELPER"
[[ $MERGE_HELPER == /* || $MERGE_HELPER =~ ^[A-Za-z]:/ ]] || MERGE_HELPER="$PWD/$MERGE_HELPER"
{ IFS= read -r TOPG && IFS= read -r GITD; } < <(git rev-parse --show-toplevel --absolute-git-dir) || exit 1
cd "$TOPG" || exit 1
TOP=$PWD

usage() { echo "usage: own-commit.sh begin --as=<job> <paths> | commit --as=<job> \"<message>\" <paths> | sync <paths>"; exit 2; }
OWNER=${OWN_COMMIT_AS:-}; ARGS=()
for a in "$@"; do case $a in --as=*) OWNER=${a#--as=} ;; *) ARGS+=("$a") ;; esac; done
CMD=${ARGS[0]:-}; ARGS=("${ARGS[@]:1}")
case $CMD in begin|commit|sync) ;; *) usage ;; esac

if [ -n "$OWNER" ]; then
  o=${OWNER//[^A-Za-z0-9._-]/_}; [[ $o == .* ]] && o="_$o"
  SNAP=".devshots/fleet/own-commit-as/$o"; AS=" (as $o)"
else
  SNAP=".devshots/fleet/own-commit"; AS=""
  [ "$CMD" = sync ] || echo "own-commit: no --as=<job>, so this uses the one shared snapshot slot, where another agent's begin or commit on the same file can make yours drop or steal edits. Pass --as=<job>." >&2
fi

# Repo-relative, forward-slash path (callers pass relative, MSYS /c/... or Windows C:\... paths).
norm() {
  local p=${1//\\//}
  shopt -s nocasematch
  if [[ $p == "$TOPG"/* ]]; then p=${p:${#TOPG}+1}; elif [[ $p == "$TOP"/* ]]; then p=${p:${#TOP}+1}; fi
  shopt -u nocasematch
  while [[ $p == ./* ]]; do p=${p#./}; done
  while [[ $p == *//* ]]; do p=${p//\/\//\/}; done
  if [[ -z $p || $p == /* || $p =~ ^[A-Za-z]: || /$p/ == */../* || /$p/ == */./* ]]; then
    echo "own-commit: '$1' is not a path inside this repository" >&2; return 1
  fi
  REPLY=$p
}
skey() { REPLY="$SNAP/${1//\//__}"; }   # the old slot's key, so in-flight snapshots still resolve

if [ "$CMD" = commit ]; then MSG=${ARGS[0]:-}; ARGS=("${ARGS[@]:1}"); [ -n "$MSG" ] || usage; fi
P=(); declare -A SEEN=()
for a in "${ARGS[@]}"; do
  norm "$a" || exit 2
  [ -n "${SEEN[$REPLY]:-}" ] && continue
  SEEN[$REPLY]=1; P+=("$REPLY")
done
[ ${#P[@]} -gt 0 ] || { echo "no paths"; exit 2; }
N=${#P[@]}

if [ "$CMD" = begin ]; then
  mkdir -p "$SNAP" || exit 1; rc=0
  for p in "${P[@]}"; do
    skey "$p"
    if [ -d "$p" ]; then echo "own-commit: $p is a folder; name the files" >&2; rc=2
    elif [ -e "$p" ]; then cp -- "$p" "$REPLY" && echo "snapshot $p$AS" || rc=1
    else rm -f -- "$REPLY"; echo "snapshot $p (new file)$AS"; fi
  done
  exit $rc
fi

TMPD=$(mktemp -d "$GITD/own-commit.XXXXXX") || exit 1
trap 'rm -rf "$TMPD"' EXIT
declare -A HM=() HS=() HZ=()
# Read one `ls-tree -z -l` listing into HM (mode), HS (blob id) and HZ (size), blobs only.
read_ls() {
  local rec f
  HM=(); HS=(); HZ=()
  while IFS= read -r -d '' rec; do
    f=(${rec%%$'\t'*})
    [ "${f[1]}" = blob ] || continue
    HM[${rec#*$'\t'}]=${f[0]}; HS[${rec#*$'\t'}]=${f[2]}; HZ[${rec#*$'\t'}]=${f[3]}
  done < "$1"
}

if [ "$CMD" = sync ]; then
  # Bring the shared index to HEAD for these paths. Run it when a commit warned that it landed
  # without syncing: a commit made without naming paths would take the stale entry and undo it.
  HEADC=$(git rev-parse HEAD) || exit 1
  git --literal-pathspecs ls-tree -z -l "$HEADC" -- "${P[@]}" > "$TMPD/ls" || exit 1
  read_ls "$TMPD/ls"; Z=${HEADC//?/0}
  for p in "${P[@]}"; do
    if [ -n "${HM[$p]:-}" ]; then printf '%s %s\t%s\0' "${HM[$p]}" "${HS[$p]}" "$p"; else printf '0 %s\t%s\0' "$Z" "$p"; fi
  done > "$TMPD/entries"
  git update-index --add -z --index-info < "$TMPD/entries" || exit 1
  echo "own-commit: shared index synced to HEAD for: ${P[*]}"
  exit 0
fi

# ---- commit ----
# The bytes this commit is computed from, taken once: they are merged, committed and become the
# owner's next snapshot, so an edit typed while the commit runs is never marked as committed.
for ((i = 0; i < N; i++)); do
  p=${P[$i]}
  if [ -d "$p" ]; then echo "own-commit: $p is a folder; name the files" >&2; exit 2; fi
  if [ -e "$p" ]; then cp -- "$p" "$TMPD/cur-$i" || exit 1; fi
done
# Paths whose check-in runs a filter (eol/text/crlf attributes, filter drivers, autocrlf) are hashed
# one by one with --path, exactly as git would; all others go through one --no-filters batch.
declare -A FILT=()
ac=$(git config --get core.autocrlf); ac=${ac,,}
if [[ $ac == "" || $ac == false || $ac == no || $ac == off || $ac == 0 ]] &&
   git check-attr -z text eol crlf filter ident working-tree-encoding -- "${P[@]}" > "$TMPD/attr"; then
  while IFS= read -r -d '' ap && IFS= read -r -d '' _ && IFS= read -r -d '' av; do
    [ "$av" = unspecified ] || FILT[$ap]=1
  done < "$TMPD/attr"
else
  for p in "${P[@]}"; do FILT[$p]=1; done
fi

overlap() {
  echo "own-commit: overlap in $1$AS. Nothing committed. Compare '$REPLY' with '$1', separate the edits and retry commit without another begin." >&2
}

# From the HEAD listing in $TMPD/ls: merge each path, hash the results, write $TMPD/entries
# (update-index --index-info records) and set CHANGED. Returns 3 for an overlap, 1 for a git failure.
compute() {
  local i p sha size hdr off total
  local -a MERGE=() OUT=() SHA=() BATCH=() NOSNAP=()
  read_ls "$TMPD/ls"; NOTE=""; CHANGED=0
  for ((i = 0; i < N; i++)); do
    p=${P[$i]}; skey "$p"; OUT[$i]=""; NOSNAP[$i]=""
    if [ ! -e "$TMPD/cur-$i" ]; then
      # Deleting a file would also discard any pre-existing hunks in it.
      if [ -n "${HM[$p]:-}" ] && [ -f "$REPLY" ]; then
        sha=$(git hash-object --path="$p" -- "$REPLY") || return 1
        if [ "$sha" != "${HS[$p]}" ]; then overlap "$p"; return 3; fi
      fi
    elif [ -n "${HM[$p]:-}" ] && [ -f "$REPLY" ]; then MERGE+=("$i")
    elif [ -s "$REPLY" ]; then
      # HEAD no longer has this path, or the snapshot already held untracked work.
      # Restoring the whole file here would silently adopt that work.
      if ! cmp -s "$REPLY" "$TMPD/cur-$i"; then overlap "$p"; return 3; fi
    else OUT[$i]="$TMPD/cur-$i"; [ -n "${HM[$p]:-}" ] && NOSNAP[$i]=1; fi
  done
  if [ ${#MERGE[@]} -gt 0 ]; then
    for i in "${MERGE[@]}"; do printf '%s\n' "${HS[${P[$i]}]}"; done > "$TMPD/want"
    git cat-file --batch < "$TMPD/want" > "$TMPD/heads" || return 1
    off=0
    for i in "${MERGE[@]}"; do
      p=${P[$i]}; sha=${HS[$p]}; size=${HZ[$p]}
      hdr="$sha blob $size"; off=$((off + ${#hdr} + 1))
      dd if="$TMPD/heads" of="$TMPD/head-$i" bs=65536 iflag=skip_bytes,count_bytes skip="$off" count="$size" status=none || return 1
      off=$((off + size + 1))
    done
    total=$(( $(wc -c < "$TMPD/heads") ))
    if [ "$total" -ne "$off" ]; then   # unexpected stream layout: read the blobs one by one instead
      for i in "${MERGE[@]}"; do git cat-file blob "${HS[${P[$i]}]}" > "$TMPD/head-$i" || return 1; done
    fi
    for i in "${MERGE[@]}"; do
      p=${P[$i]}; skey "$p"
      # Git groups touching lines into one conflict. Retry just that path with the
      # text and ending of each line separate. Never substitute the mixed file.
      if ! git merge-file -p "$TMPD/head-$i" "$REPLY" "$TMPD/cur-$i" > "$TMPD/out-$i" 2>/dev/null &&
         ! node --max-old-space-size=1024 "$MERGE_HELPER" "$TMPD/head-$i" "$REPLY" "$TMPD/cur-$i" "$TMPD/out-$i"; then
        overlap "$p"; return 3
      fi
      OUT[$i]="$TMPD/out-$i"
    done
  fi
  for ((i = 0; i < N; i++)); do
    [ -n "${OUT[$i]}" ] && [ -z "${FILT[${P[$i]}]:-}" ] && BATCH+=("$i")
  done
  if [ ${#BATCH[@]} -gt 0 ]; then
    for i in "${BATCH[@]}"; do printf '%s\n' "${OUT[$i]}"; done > "$TMPD/hashlist"
    git hash-object -w --no-filters --stdin-paths < "$TMPD/hashlist" > "$TMPD/hashed" || return 1
    mapfile -t BH < "$TMPD/hashed"
    [ ${#BH[@]} -eq ${#BATCH[@]} ] || return 1
    for ((k = 0; k < ${#BATCH[@]}; k++)); do SHA[${BATCH[$k]}]=${BH[$k]}; done
  fi
  for ((i = 0; i < N; i++)); do
    p=${P[$i]}
    if [ -n "${OUT[$i]}" ] && [ -n "${FILT[$p]:-}" ]; then SHA[$i]=$(git hash-object -w --path="$p" -- "${OUT[$i]}") || return 1; fi
  done
  for ((i = 0; i < N; i++)); do
    p=${P[$i]}
    if [ -z "${OUT[$i]}" ]; then
      printf '0 %s\t%s\0' "$Z" "$p"; [ -n "${HM[$p]:-}" ] && CHANGED=1
    else
      printf '%s %s\t%s\0' "${HM[$p]:-100644}" "${SHA[$i]}" "$p"
      if [ "${SHA[$i]}" != "${HS[$p]:-}" ]; then
        CHANGED=1
        # a tracked file this owner never began: every uncommitted edit in it lands, anyone's
        [ -n "${NOSNAP[$i]}" ] && NOTE="$NOTE [$p: no begin snapshot${AS:- in the shared slot} — committed whole, other agents' edits included]"
      fi
    fi
  done > "$TMPD/entries"
  return 0
}

DONE=0
for try in 1 2 3 4 5 6 7 8; do
  OLD=$(git rev-parse HEAD) || { sleep 2; continue; }
  Z=${OLD//?/0}; IDX="$TMPD/idx-$try"
  GIT_INDEX_FILE="$IDX" git read-tree "$OLD" & RT=$!
  if ! git --literal-pathspecs ls-tree -z -l "$OLD" -- "${P[@]}" > "$TMPD/ls"; then wait $RT; sleep 2; continue; fi
  # HEAD moved under a retry: recompute only when it changed these paths.
  if [ $DONE = 0 ] || ! cmp -s "$TMPD/ls" "$TMPD/ls-done"; then
    compute; rc=$?
    if [ "$rc" -ne 0 ]; then
      wait "$RT"
      [ "$rc" = 3 ] && exit 3
      sleep 2; continue
    fi
    cp "$TMPD/ls" "$TMPD/ls-done"; DONE=1
  fi
  if [ $CHANGED = 0 ]; then wait $RT; echo "own-commit: nothing of yours to commit in: ${P[*]}"; exit 0; fi
  wait $RT || { sleep 2; continue; }
  GIT_INDEX_FILE="$IDX" git update-index --add -z --index-info < "$TMPD/entries" || { sleep 2; continue; }
  TREE=$(GIT_INDEX_FILE="$IDX" git write-tree --missing-ok) || { sleep 2; continue; }
  if [ -f scripts/engine/check-arch.mjs ]; then
    GIT_INDEX_FILE="$IDX" node scripts/engine/check-arch.mjs --index --base="$OLD" || exit 1
  fi
  NEW=$(git commit-tree "$TREE" -p "$OLD" -m "$MSG") || { sleep 2; continue; }
  if git update-ref -m "own-commit" HEAD "$NEW" "$OLD" 2>/dev/null; then
    # bring the real index to the new HEAD for these paths only; the working tree is untouched
    synced=0
    for k in 1 2 3 4 5 6 7 8 9 10; do
      if git update-index --add -z --index-info < "$TMPD/entries" 2>/dev/null; then synced=1; break; fi; sleep 4
    done
    # re-snapshot this owner's copy only, from the bytes this commit was made from
    mkdir -p "$SNAP"
    for ((i = 0; i < N; i++)); do
      skey "${P[$i]}"
      if [ -e "$TMPD/cur-$i" ]; then cp -- "$TMPD/cur-$i" "$REPLY"; else rm -f -- "$REPLY"; fi
    done
    echo "own-commit: ${NEW:0:10} $MSG$NOTE"
    if [ "$synced" = 1 ]; then
      joined=$(IFS=,; echo "${P[*]}")
      stale=$(node scripts/fresh.mjs --stale-for="$joined" 2>/dev/null || true)
      [ -n "$stale" ] && echo "own-commit: stale generated files after this commit: $stale - run: node scripts/fresh.mjs --write" >&2
      # A landing that leaves a file behind stops the game at the title for everyone, so say so at once.
      if [[ ",$joined" == *,src/* && -f scripts/fleet/check-links.mjs ]]; then
        links=$(node scripts/fleet/check-links.mjs "$NEW" 2>&1) || echo "own-commit: WARNING the commit landed, but the game will not start from it. Commit the missing piece now, whoever wrote it. $links" >&2
      fi
      exit 0
    fi
    # The commit is in, but the shared index still holds the old content for these paths. A commit
    # made without naming paths takes that stale entry and silently undoes this one, so this fails.
    echo "own-commit: WARNING the commit landed, but the shared index was not synced for: ${P[*]}" >&2
    echo "own-commit: run this before any other commit: bash scripts/fleet/own-commit.sh sync ${P[*]}" >&2
    exit 5
  fi
  rm -f "$IDX"; sleep 1
done
echo "own-commit: could not move HEAD after 8 tries"; exit 4
