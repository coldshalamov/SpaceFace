# FH1-FUN-HINTS — feel numbers are hints, never gates

Seat: ember.

Changes: plan job `SIM.del-fun-verdicts` (intent: `node -e 'const j=require("./plans/first-hour/jobs-v2.json");const a=j.jobs||j;console.log((Array.isArray(a)?a:Object.values(a)).find(x=>x.id==="SIM.del-fun-verdicts").intent)'`). One commit.

The call (made; build it): the project rule is that a feel number (hit rate, kill share, "fun") is a hint, never a gate. In scripts/lib/bench/funMetrics.mjs remove the FUN_THRESHOLDS verdict labels (fun / thin / instant / alive / dead) and any function that turns a number into a pass or fail word; keep the arithmetic. In scripts/measure-fun-loop.mjs delete the keep-or-revert decision and the threshold column: it prints raw facts under a heading "hints, not gates" and exits 0. Delete the nothingHappenedSeconds metric (calm stretches are allowed) and the verbs-per-hour release gate in scripts/check-playtest-gates.mjs (keep completion and session-2 return as observed facts, printed, not failing). Edit the docs/TASK_ROUTER.md row and any FUN_CONVERGENCE_LOOP threshold text to say "hints, not gates". Keep the arithmetic tests; a test that pins a verdict label or a gate failure is rewritten to pin the raw number, with the rule in its message. Do NOT touch KNOCK_BUDGET_LIMITS or the knock tests. Before deleting each name, `git grep -n <name> -- scripts src test docs tools package.json` and move or delete every reader.

Number: `git grep -c -E "FUN_THRESHOLDS|nothingHappenedSeconds" -- scripts src test` before and after (after: 0); measure-fun-loop exit code on a recorded input (0).
Budget: 60 minutes.

Files: scripts/lib/bench/funMetrics.mjs, scripts/measure-fun-loop.mjs, scripts/check-playtest-gates.mjs, docs/TASK_ROUTER.md, and the tests that pin the deleted labels or gates.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. The checker reads each src file once per run; never loop it.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`: the tests that import or pin what you changed (find them with git grep). A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file.
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- npm run -s check:sim` must equal the `--own=` empty run exactly (a moved hash is a bug in this change).
- A test that pins only the deleted code is deleted with it; a test that pins live behaviour stays and must pass.

## Rules
- Edit only the files this packet names. Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`). If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit sha, the Number, the checks with their output, and anything left and why.
