# LAND-REVIEW — review, fix, then land; nothing reaches master unreviewed

Owner rule (2026-12-16): master holds only work that was reviewed and found worth keeping. No branches. Unready work stays
in the working tree until it is fixed and landed, or thrown away. You are the reviewer who lands.

Review every job whose newest run folder under .devshots/fleet/runs has a RECEIPT.md, whose edits are still uncommitted,
and which is not listed in .devshots/fleet/director-queue.txt and not still running (no EXIT.json). A crashed or red job
that is still claimed and not queued counts too. Uncommitted files that no receipt or claim accounts for belong to someone
else: leave them. src/render/renderer.js and src/ui/uiRoot.js are uncommitted and block many jobs: land or discard them if a
fleet receipt claims them.

For each: first ask whether the idea and architecture are right; replace or throw out a bad one, never polish it. Then
hunt for what a player would meet, stability and frame rate first. Fix, test, then land by exact path:
git commit -m "<what a player gets> [FND:ID]" -- <paths>, git push origin master, node scripts/fleet/fnd-next.mjs
--release=ID. Before discarding uncommitted work save it with git diff -- <paths> > .devshots/fleet/backup/<ID>.patch and
remove only it with git apply -R. Never git reset/restore/stash/clean/merge/pull/rebase, never create a branch, never
deploy or touch build/player-release.json.

Changes: the files of the jobs you land
Number: every finished job is landed after review, reverted, or named as not ready and why
Budget: 90 minutes

Test only through node scripts/test-kit/own-tree.mjs --own=<files> -- <cmd>, one set at a time. No game boots, no parallel
subagents (the laptop is fragile). Some files are CRLF: keep line endings. Write your receipt to the path the runner gives.
