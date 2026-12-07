# FH1-DEL-SCAFFOLD-LOOKS — move the economy balance scaffold out of the game, then delete dead look code

Seat: flash (Gemini 4 Carbon).

Changes: two plan jobs, in order. Each job's intent in plans/first-hour/jobs-v2.json is the full design call; read it.
1. `meta.del-economy-scaffold-01`. Move the ~430 lines of balance scaffolding in src/systems/economy.js that only scripts/check-economy-curve.mjs uses into that script. Repoint the script and delete the scaffolding from economy.js. Find the region by its symbols; the line numbers in the intent are old.
2. `rc.del-looks-dead`. Delete the dead regions named there:
   - in src/render/visualFactory.js;
   - the always-true stub and probe paths in visualOverrides.js;
   - the enemyRoleVariants.js builders the ordinary route never runs (inline the one fallback visualFactory imports);
   - src/render/wreckCourt/present.js and its test.
   Also make the dispatcher's silent build() fallback count failures into one exported counter. Do not touch partsLibrary.js or the dispatcher's shape.
Number: lines deleted from src/ (`git diff --shortstat` over your commits); check-economy-curve output identical before and after.
Budget: 180 minutes.

## Files
- Yours:
  - src/systems/economy.js
  - scripts/check-economy-curve.mjs
  - src/render/visualFactory.js
  - src/render/visualOverrides.js
  - src/render/enemyRoleVariants.js
  - src/render/wreckCourt/present.js
  - test/lwf-silhouette-variants.test.mjs
  - test/wreck-court-present.test.mjs
  - the tests that pin these files
- Others are working right now:
  - a render builder in src/render/renderer.js, loadSession.js and pipelineReadiness.js;
  - zcode in renderer.js, partsLibrary.js and assetLoader.js;
  - a tether builder in src/systems/tetherGameplay.js;
  - Neon 1 in weapon data.
  None of those files is yours.
- Before editing any file run `git status --short -- <file>`. If someone else has it modified, skip that part and report it.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job; never build a revert list from git status or git diff.
- Keep each file's line endings (`git ls-files --eol <file>`); never `sed -i` a CRLF file. Anchor edits by symbol.

## Checks
- Run `node scripts/check-economy-curve.mjs` before and after job 1, and save both outputs; they must match.
- Tests only through `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`, at most 8 files per call, one call at a time. Run only the tests that name a file you changed (`git grep -l <name> -- test`), before and after.
- `node --check` every edited file; `npm run -s check:src-imports`; `node scripts/sync-modulepreload.mjs --check`; `node scripts/gen-game-graph-waves.mjs --check`.
- `npm run -s check:sim` must print 63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e (a second sha starting 63f86ca9 is telemetry). A moved hash is a bug in your change.
- No game boots, no builds, no test sweeps. This machine's SSD link fails under heavy disk I/O.

## Rules
- Never `git merge`, `pull`, `stash`, `add -A` or `commit -a`, and no tree-wide reset, restore, `checkout -- .` or clean.
- Never `grep -r` from the repo root; use `git grep`. Never `git log -S/-G/--all`.
- One commit per job, by exact paths: `git commit -m "<msg>" -- <paths>`. The message says what changed for a player or for the game's size, in plain words. Delete what you replace; nothing behind a switch.
- Do not push.

## Report
Lead with done or not done. Then give the commit shas, lines deleted, the economy-curve match, tests with pass/fail, check:sim, and anything you skipped and why.
