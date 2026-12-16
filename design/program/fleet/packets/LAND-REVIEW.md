# LAND-REVIEW — review, fix, then land; nothing reaches master unreviewed

Owner rule (2026-12-16): master holds only work that was reviewed and found worth keeping. No branches. Unready work stays
in the working tree until it is fixed and landed, or thrown away. You are the reviewer who lands. In this order:
1. Three commits reached master on tests alone: d3d07c91d77 (LIFE-7), 2235ac3c844 (SIM-31a), 267b86cea5c (SIM-24).
   Read each with git show (skip any an earlier pass already covered). Keep, fix, or git revert.
2. Finished but red: SIM-30b, LOAD-12, DESK-AUDIO (git diff HEAD; receipts in .devshots/fleet/runs/<job>.*/RECEIPT.md).
3. Every other job whose newest run folder has EXIT.json and whose edits are still uncommitted.
Never touch a job still running (no EXIT.json) or its files (claims: .devshots/fleet/fnd-assigned.json).

For each: first ask whether the idea and architecture are right; replace or throw out a bad one, never polish it. Then
hunt for what a player would meet. Fix, test, then land by exact path: git commit -m "<what a player gets> [FND:ID]" --
<paths>, git push origin master, node scripts/fleet/fnd-next.mjs --release=ID. Before discarding uncommitted work save it
with git diff -- <paths> > .devshots/fleet/backup/<ID>.patch and remove only it with git apply -R. Never git
reset/restore/stash/clean/merge/pull/rebase, never create a branch, never deploy or touch build/player-release.json.

Changes: the files of the jobs above
Number: every job above is landed after review, reverted, or named as not ready and why
Budget: 90 minutes

Test only through node scripts/test-kit/own-tree.mjs --own=<files> -- <cmd>, one set at a time. No game boots, no parallel
subagents (the laptop is fragile). Some files are CRLF: keep line endings. Write your receipt to the path the runner gives.
