# FH1-DEL-LOOKS-DEAD — delete the dead look code (step 2 of FH1-DEL-SCAFFOLD-LOOKS)

Seat: deepseek (moved from flash: that seat's Gemini account is out of credits).

Changes: do step 2 of design/program/fleet/packets/FH1-DEL-SCAFFOLD-LOOKS.md, which is plan job `rc.del-looks-dead`. Step 1, the economy scaffold move, already landed as 0e486f6c045; do not redo it. Delete the dead regions in src/render/visualFactory.js, the visualOverrides.js stand-in stubs and probe path, the enemyRoleVariants.js builders the ordinary route never runs (inline the one fallback visualFactory imports), and src/render/wreckCourt/present.js with its one test. Then make the dispatcher's swallowed throw (build() returns buildFallback silently) count the failure into one exported counter.
Number: lines deleted from src/render (report before and after with `git diff --stat`), and silent fallbacks in the dispatcher (1 -> 0).
Budget: 90 minutes.

## Read first
- design/program/fleet/packets/FH1-DEL-SCAFFOLD-LOOKS.md: its Files, Checks, Rules and Report sections apply as written. Its step 1 is done.
- The job record `rc.del-looks-dead` in plans/first-hour/jobs-v2.json: the exact candidate numbers and line anchors. Re-verify each with `git grep -n` before you delete it; HEAD has moved.
- Check against HEAD plus only your own edits: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 -Own <your files, comma list> <at most 8 test files>`, and `node scripts/test-kit/own-tree.mjs --own=<your files> -- npm run -s check:sim`, which must print 63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per safe-test call, one call at a time.

## Rules
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root.
- Commit by exact path with a plain-words message. Keep line endings. Do not push.

## Report
Lead with done or not done. Then the commit shas, the lines before and after, the checks with their output, and anything left and why.
