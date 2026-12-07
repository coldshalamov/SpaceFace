# FH1-THREE-RESOLVE-HOOK — tests load the same three.js the game ships

Seat: zcode (builder).

Changes: a Node ESM resolve hook (`scripts/test-kit/resolveThree.mjs`, registered by `scripts/test-kit/register.mjs` through `node --import`) maps every bare three specifier the tests use (`three`, `three/addons/*`, `three/examples/jsm/*` and any other form the brief finds) to the vendored patched r184 build the game ships. safe-test.ps1, the test tiers and the test sweep register it, so a test can no longer load unpatched r186 from node_modules beside the game's copy. One test asserts the resolved path.
Number: test files that go from red to green on the brief's fixed 8-file sample, measured with safe-test.ps1 before and after (the brief's done line); plus the count of test files importing bare three on HEAD.
Budget: 120 minutes.

## The brief (read it in full, including "LEAD ANSWERS (19:30 2026-12-06)" at the end; the design call is made)
`plans/first-hour/briefs/engine.three-resolve-hook.md`. Build its steps in order, one commit per step, the game and the tests working after each.

## Files
- Yours: the brief's owned list (`scripts/test-kit/resolveThree.mjs` and `register.mjs` (new), `test/three-resolve-hook.test.mjs` (new), `.devshots/codex/deep-review/safe-test.ps1` (the --import registration only), `scripts/lib/testTier.mjs`, `scripts/test-sweep.mjs` (last step)).
- `.devshots/codex/deep-review/safe-test.ps1` is untracked: edit it in place (keep its line endings), and say in the report exactly which line you added. Every builder's tests go through it: after your edit, run it once on 2 known-green files to prove it still works before you commit anything else.
- Before editing ANY file run `git status --short -- <file>`; if someone else has it modified, skip it and report it.
- Never touch: `package.json` (the three pin mismatch, 0.186.1 vs the vendored r184, is a finding for the render domain: report it), `index.html`, `vendor/*`, `src/**`, `design/program/engine/inventory.json`.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending; never `sed -i`; never inline `node -e` with `$1` in bash.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`.
- `node --check` every edited file; `npm run -s check:src-imports`; `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry); this job must not move it.
- No boots, browsers, captures or ui-bench.

## Rules
Never `git merge`, `git pull`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git commit -m "<msg>" -- <paths>`); the message says what a player (or a test) now gets in plain words and ends with `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Report
Lead with done or not done; commit shas; the before/after counts; the exact safe-test.ps1 line added; tests with pass/fail; anything left red with proof it was red before you.
