# FH1-ASSET-INDEX-RESUME — land step 2 of the asset index, then finish the job

Seat: zcode.

Changes: your previous session's turn failed (engine did not start the turn) with step 2 of FH1-ASSET-INDEX-BUILD done in the working tree but not committed. Commit it, then finish steps 3 and 4 of the brief.
Number: lines deleted (the 4,265-line generated manifest plus its readers), and runtime hash calls on the game's own files (must reach 0).
Budget: 150 minutes.

## Read first
- design/program/fleet/packets/FH1-ASSET-INDEX-BUILD.md and its brief, plans/first-hour/briefs/render-frame.asset-index-build.md. They hold the design call, the held files and the checks.
- Step 1 landed as 4186368750c.

## What is in the tree now (yours, uncommitted)
- The staged deletion `D  src/render/renderPackageManifest.js`.
- Edits in:
  - src/render/assetLoader.js, src/render/sectorArchetypeBank.js
  - src/data/wholeShipVisualIdentity.js, src/data/wreckHulkCollision.js
  - scripts/check-release-manifest-pins.mjs, scripts/lib/releasePackaging.mjs and the other script readers
  - src/ui/gameGraphModules.js
  - test/occupational-wreck-hulk-fit.test.mjs
  - about 4 lines in src/render/renderer.js and 8 in src/render/partsLibrary.js
- Your last session verified:
  - check:sim exact (63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e);
  - the 15 wreck colliders survive;
  - the 3 failures in wreck-full-hulk-collision are pre-existing (byte-equal data, code path untouched).

## Landing step 2
- First `git diff -- <file>` on every file and confirm each hunk is yours.
- src/render/renderer.js also holds the render builder's live, uncommitted hunks. Commit ONLY your lines, with `scripts/fleet/own-commit.sh`, and leave theirs in the tree.
- Do the same for src/render/pipelineReadiness.js, src/main.js and src/render/deferredAdventureStock.js. If those carry only the render builder's hunks, they are not yours: do not commit them.
- src/ui/gameGraphWaves.js is generated. Your last session saw the regenerated waves drop loadSession.js. That drop is the render builder's mid-flight edit, not yours. Commit only the waves change your own module change causes; if you cannot separate it, leave gameGraphWaves.js out and say so.
- Re-run `npm run -s check:sim`, `node --check` on each edited file, and `npm run -s check:src-imports` before the commit. Then commit with the deletion included, by exact paths.

## Then steps 3 and 4 of the brief
Steps 3 and 4 delete the digest workers and runtime hashing, and swap the tests. The held files go last, behind a clean `git status`.

## Machine rule (new, 21:10)
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine.
- No test sweeps: only the tests that name a file you changed, at most 8 per `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1` call, one call at a time.
- No builds or game boots.

## Rules
- Never `git merge`, `pull`, `stash`, `add -A` or `commit -a`, and no tree-wide reset, restore, `checkout -- .` or clean.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `grep -r` from the repo root.
- Keep each file's line endings.
- Do not push. Commit messages say what a player gets, in plain words.

## Report
Lead with done or not done. Then give the commit shas, the number before and after, the checks with their output, and every hunk you left uncommitted and why.
