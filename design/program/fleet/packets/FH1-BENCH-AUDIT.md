# FH1-BENCH-AUDIT — a seconds-long screen audit that catches clipped text, dev strings and text the colour of its own card

Seat: zcode (moved from hydrogen: that seat's Gemini account is out of credits).

Changes: add `node scripts/ui-bench.mjs --audit` (npm `check:ui-audit`), a report with no game boot over the bench shots at 1920x1080, 1280x720 and 844x390. It hard-fails only unambiguous defects: text clipped or covered by the action or dock bar, dev strings, and text whose hue equals its own fill. Insets under 12 px, composited contrast under 4.5:1 and off-palette colours are reported, not failed.
Number: defect lines the audit prints on today's screens (unknown -> a measured list in your report; the tool is judged by whether the list matches what a person sees in the PNGs).
Budget: 150 minutes.

## Read first
- plans/first-hour/briefs/ui-screens.ds-bench-audit.md: the whole assignment, checked against the code by a skeptic. Its LEAD ANSWERS (22:15) override it. Pip and Spanner are crew characters, not dev strings. Wave/Round in one screen is report-only. The phone cell is &phone=1 at pixel ratio 1.
- tools/ui-bench.js and scripts/lib/uiBenchCatalog.mjs carry another agent's uncommitted edit. Do not touch them until `git status --short` shows them clean. Build scripts/lib/uiBenchAudit.mjs and its test first; they touch neither.
- Bench shots: one at a time. Open the PNGs you audit and check that the audit's lines match what you see.
- The audit's contrast check reads composited pixels (scripts/ui-contrast.mjs), not DOM colours; the DOM cannot see composited colour.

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
