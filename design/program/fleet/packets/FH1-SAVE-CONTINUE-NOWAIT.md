# FH1-SAVE-CONTINUE-NOWAIT — the title never waits on the save mirror

Seat: neon1 (builder).

Changes: the title's Continue / New Game door is usable about 1.5 s after launch even when the loopback save mirror is down, slow or hung, instead of showing "Checking saves..." for up to 10 s. `fetchSharedPlayerStore` gets a 1.5 s boot deadline and a typed result; the save system flips ready right after the local apply, reconciles the mirror in the background through one private `_reconcileWithRemote`, and retries a slow mirror once so a newer remote save still appears without a click. The local save stays the only authority.
Number: time from save-system start to `save:store-synced` (ok) with an empty profile and a store that never answers: today 10 000 ms (the fetch deadline) plus the PUT; after: 1 500 ms (state both, measured in the new test with a fake clock-free store).
Budget: 150 minutes.

## The brief (read it in full; the design call is made, do not reopen it)
`plans/first-hour/briefs/audio-save.save-continue-nowait.md`. Build its steps in order, one commit per step, the game working after each. The "Cut from the first draft" list is not built.

## Files
- Yours: exactly the brief's "Files owned" list (`src/save/sharedPlayerStore.js`, `src/save/saveSystem.js`, `test/save-continue-nowait.test.mjs` new, and the four existing tests it names). Two earlier jobs landed in saveSystem.js today (autosave rules 196d6ec399b, one storage-key table d0866d24222): re-find every line with `git grep -n` before editing; the brief's line numbers have moved.
- Never touch (other builders are in them now): `src/render/*`, `src/runtime/laneSimulationService.js`, `src/input/*`, `src/core/inputCapture.js`, `src/ui/input.js`, `src/ui/screens/pause.js`, `src/ui/screens/mainMenu.js`, `src/systems/titles.js`, `src/combat/*`, `scripts/build-bundle.mjs`, `src/core/devMode.js`, `src/data/*`, `package.json`, `index.html`.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending (edit with a node script that keeps `\r\n` where the file has it, never `sed -i`); `git diff --stat <file>` must show a small count.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`. Run the new test, `test/inf-092-mirror-status.test.mjs`, `test/player-save-store.test.mjs`, `test/shared-player-store-capability.test.mjs`, `test/e5-save-parity.test.mjs`, `test/save-keys-one.test.mjs`, `test/bounded-autosave.test.mjs`, and every test that names `fetchSharedPlayerStore` or `save:store-synced` (`git grep -ln -- test`).
- `node --check` every edited file. `npm run -s check:src-imports`.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry; ignore it). This job must not move it.
- No boots, browsers, captures or ui-bench.
- Before calling a red "not mine": put back the old version of YOUR file (`git show <your first commit>^:<path> > <path>`), run that one test, restore yours.

## Rules
Never `git merge`, `git pull`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git commit -m "<msg>" -- <paths>`); the message says what a player gets in plain words, never the word "demo", and ends with `Co-Authored-By: Gemini Neon <noreply@google.com>`. Do not push.

## Report
Lead with done or not done; commit shas; the ready time before and after; tests with pass/fail; anything left red with proof it was red before you.
