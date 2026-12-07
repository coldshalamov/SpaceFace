# W2-RED-HARNESS — three tests that fail for harness reasons, not game reasons, test the game again

Seat: zcode (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass. Do not push.

Changes: three red tests stop failing for reasons that have nothing to do with the game, so the red-test list only holds real game bugs.
Number: harness-caused reds among these three files: 3 → 0.
Budget: 90 minutes.

## The three (all proven red on HEAD before this morning's changes; not caused by any game change today)
1. `test/authored-batch-indexed-geometry.test.mjs` — "shipped station batches retain every transformed attribute and material range" throws `ReferenceError: self is not defined` inside the vendored GLTFLoader's texture decode (a browser global under plain Node). Fix in the test the way the other Node tests do it (`test/cracker-run-entry-guidance.test.mjs:32`: set `globalThis.self = globalThis` before the loader runs, restore it after). Then the test must pass on its own assertions; if it then fails on a real assertion, stop and write exactly which attribute or range is lost in the receipt (that would be a game bug: do not change `src`).
2. `test/registry-writ-physical-choice.test.mjs` — it reads `src/systems/tetherGameplay.js` as TEXT, slices functions out of it by regex and evaluates them in a `vm` context (lines 22-36); a later edit to that source introduced `drillIntent` into the sliced body, so the slice no longer runs. A source-text slice test pins the file's wording, not the game (AGENTS.md: such a test may be rewritten or deleted). Rewrite it to drive the real code: import the tether system and the line rating, build a state with the real spawn helpers the other tether tests use (`git grep -l "tetherGameplay" -- test` and pick the closest), and assert the same player-facing rules the old test asserted (read its assertion messages; keep every rule it checked). If a rule cannot be reached through the real code, say which in the receipt and drop only that assertion.
3. `test/cargo-packaged-family-markings.test.mjs` — "actual generic cargo package swap preserves family bands…": a procedural frame mesh is still visible after the authored swap. Find whether the TEST is wrong (it builds the swap in a way the game never does, e.g. it skips the step that hides the procedural frame) or the GAME is wrong (the game's real swap path also leaves the procedural frame visible). Read the real swap path in `src/render` (`git grep -n "packaged" -- src/render | head`). If the test is wrong, fix the test to use the real path. If the game is wrong, do NOT change `src`; write the exact file:line where the swap forgets the frame in the receipt.

Files: the three test files only. No `src` change.

## Checks
- Run tests ONLY through the watchdog runner, from the repo root: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>` (it kills a run above 3 GB; exit 3 means free RAM is low — wait a minute and retry). Run the three files, then the closest tether tests you used as a model.
- `node --check` the changed files.
- `git status --short` shows only your three test files changed by you (other agents edit other files in this shared checkout; never touch, stage, stash or restore them).

## Rules
Edit only the three test files. No game boots, browsers, stills or captures. Never stash, reset, restore, rebase or amend; stage exact paths only. Receipt: what changed, the commit hash, the test results, and any real game bug found (file:line).
