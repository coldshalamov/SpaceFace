# FH1-WANTED-AND-KEYS — docked wanted line says the hunt is coming; the first loading card shows the real Fly keys

Seat: ember.

Changes: two plan jobs, words only, two commits.

1. `content.onb-wanted-line` (playtest 1325 finding 16). Docked while wanted, the heat row reads "WANTED · paused while docked" (`src/ui/wantedReason.js`, `WANTED_DOCKED_CLAUSE` used by `wantedClearClause` about line 120). The player must learn that hunters are waiting and that undocking carries the hunt into flight, and which crime made them wanted, in one line. The call (made): docked, the clause reads ` · hunters wait outside — undocking resumes the hunt`, and the heat row in the station (`src/ui/station/stationApp.js`, the heat row only; and `src/ui/station/stationDepartureModel.js` where the departure check words it) names the crime first in sentence case, e.g. `Wanted for ramming a hauler · hunters wait outside — undocking resumes the hunt`. Read the crime name from the existing law record the row already has (find where the heat row gets its reason; do not invent a crime field). If no crime is recorded, say `Wanted` alone. No new chip, no layout change. Update tests that pin the old words (`git grep -l "paused while docked" -- test`), with the new rule in their message.
2. `ui-screens.loading-card-parse-keys`. `index.html` line 447, the parse-time loading card's Fly row, still says `W A S D`. Since a2f22b16866 the arrows turn and A/D strafe; the live card reads the helm bindings (test c884df23c3a pins `W ← A S → D`). Make that one line in index.html match the live card's text exactly (read what the live card renders: `git grep -n "boot-flt__keys" -- src`). Edit only that line. index.html is often dirty in the shared tree and a commit by path takes the whole file: check `git diff -- index.html` is empty right before you edit and again right before you commit; if another agent's change is in it, do not commit index.html, skip this step and say so in the receipt.

Number: `git grep -c "paused while docked" -- src` before and after (after: 0); index.html Fly row text before and after.
Budget: 60 minutes.

Files: src/ui/wantedReason.js, src/ui/station/stationApp.js (heat row only), src/ui/station/stationDepartureModel.js, index.html (line 447 only), and tests that pin the old words.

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
