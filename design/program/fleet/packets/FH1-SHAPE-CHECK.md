# FH1-SHAPE-CHECK — a fast check that Swarm rounds stay readable (no wall of bodies)

Seat: deepseek.

Changes: extend test/swarm-course-cast.test.mjs with six pure-data rules over the Swarm course table: arrivals per 2 s window, bearings per window, one new enemy kind per round, novelty in rounds 20-29, boss opening size, and one explosive source per round. Each rule carries an explicit PENDING list of today's offending rounds, which may only shrink, so the job lands green. Delete test/swarm-course-golden.test.mjs and its fixture in the same change.
Number: rules in the check (0 -> 6), plus the PENDING offenders per rule as the brief counts them today (rule 1: 16 rounds, rule 2: 5, rule 3: round 19, rule 4: round 26, rule 5: none, rule 6: rounds 8 and 28).
Budget: 90 minutes.

## Read first
- plans/first-hour/briefs/content.swarm-course-shape-check.md: the whole assignment, checked against the code by a skeptic. Its LEAD ANSWERS (22:15) settle Q1-Q5.
- The test file is CRLF; the fixture and the src data files are LF. `git diff --stat` and `git diff --check` must show only your added lines.
- design/program/engine/inventory.json is generated and lists the golden test as an importer. Do not hand-edit it; name it in your report.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per safe-test call, one call at a time.

## Rules
- Check against HEAD plus only your own edits: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 -Own <your files, comma list> <test files>` or `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`. A red that shows only without your own files is someone else's in-flight work: leave it.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`, and no tree-wide reset, restore, `checkout -- .` or clean.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `grep -r` from the repo root. Keep each file's line endings. Do not push.
- Commit by exact path: `git commit -m "<what the player gets, plain words>" -- <paths>`.

## Report
Lead with done or not done. Then give the commit shas, the number before and after, the checks with their output, and anything left uncommitted and why.
