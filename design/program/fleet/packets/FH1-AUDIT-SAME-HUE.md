# FH1-AUDIT-SAME-HUE — the screen audit stops calling bright amber on a dark amber button a clash

Seat: ember.

Changes: plan job `content.ui-audit-same-hue-luminance`. In `scripts/lib/uiBenchAudit.mjs` (the SAME HUE rule, about line 59; re-find with `git grep -n "SAME HUE" -- scripts/lib`), a text node is a hard SAME HUE problem whenever its hue is within a few degrees of its fill's hue. On 12-07 that flagged bright amber chip labels on dark amber-tinted buttons (station market chips, chart tabs, hue 40 on 39) as hard, though they read clearly. Design call: SAME HUE is hard only when the hues match AND the luminance contrast between the text colour and the fill colour is under 3:1 (WCAG relative luminance; the audit already reads both colours, use them). A matching hue with 3:1 or more is not reported at all. Keep every other audit rule as it is.
Add a node test (`test/ui-bench-audit-same-hue.test.mjs`) that feeds the rule two cases straight (no browser): amber #f2b84b-ish text on a dark amber fill (~#3a2a10) is clean; amber text on a mid amber fill of similar lightness is hard.

Number: hard SAME HUE lines in `node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=station-market,chart --viewports=1920x1080 --audit` (12-07: 5 on station-market and 7 on chart, all amber-on-dark) before and after. Open both PNGs and confirm no real clash was hidden.
Budget: 45 minutes.

Files: scripts/lib/uiBenchAudit.mjs, test/ui-bench-audit-same-hue.test.mjs (new).

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. Anything that starts a browser (ui-bench) runs under `node scripts/fleet/game-lock.mjs run -- <command>`.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`. A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file.
- `npm run -s check:sim` through own-tree must equal the `--own=` empty baseline (a moved hash is a bug in this change).
- A test that pins only the deleted code is deleted with it; a test that pins live behaviour stays and must pass.

## Rules
- Edit only the files this packet names (plus test files that pin the deleted code). Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Re-verify every line anchor with `git grep -n` before you delete: HEAD has moved since the job was written.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`), one commit per step. If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit shas, the Number before and after, the checks with their output, and anything left and why.
