# W2-RUNAWAY-TESTS — two tests that run away or hang, end in seconds with a real verdict

Seat: zcode (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass. Do not push.

Changes: the two test files that ate the machine's memory or never finished this morning finish in seconds and test the game again.
Number: runaway or hanging test files among these two: 2 → 0 (each finishes under 30 s and under 1 GB).
Budget: 90 minutes.

## The two (both proven to misbehave on unchanged HEAD; not caused by any game change today)

1. `test/ui-gamepad-slider-select-nav.test.mjs` grew to 80 GB of memory four times on 2026-12-06 (killed by PID). `--max-old-space-size` does NOT stop it; the growth is outside the JS heap.
   - Lead's read of the cause: its fake DOM gives every control `control.closest = () => control` (line ~72). Every `closest(selector)` call in `src/ui/input.js` (lines 183, 478, 486, 1448, 1463, 1470) and `src/ui/kit/focusLadder.js` (44, 72, 91, 116) therefore answers "yes, you are inside a listbox / radiogroup / tablist / select / pad-owned widget" for every slider and select. The pad path in `moveFocus` (input.js ~1463) then dispatches synthetic keydowns into controls that are not groups, and the `KeyboardEvent` stub (`class KeyboardEvent { constructor() {} }`) carries no `key`, `defaultPrevented` or `preventDefault`.
   - **The fix (design call): make the fakes honest; do not change `src`.**
     - `closest(selector)` walks `this`, then `parentNode`, upward, and returns the first node that matches. Support only what the game asks: tag names (`select`, `input`, …), `[role="x"]`, `[data-x]`, `[data-x="y"]`, `[contenteditable…]`, and comma lists. Return `null` at the top.
     - The `KeyboardEvent` stub copies `key`, `code`, `bubbles` and `cancelable` from its init, and has `defaultPrevented = false` plus a `preventDefault()` that sets it.
     - Any loop in the test that presses until something changes gets a hard cap (the existing `for` loops are already bounded; check the `rig.press` helper and the gamepad `tick` for unbounded internal loops).
   - Prove the cause before you fix it: run the unchanged file once through the watchdog (it will be killed at 3 GB; that is expected and safe), then once with only the `closest` fix. If the runaway survives the `closest` fix, bisect by test (`--test-name-pattern`) under the watchdog and fix the fake that the guilty test leans on. If the runaway turns out to be a real unbounded loop in `src/ui/input.js` or `src/ui/kit/focusLadder.js` with honest fakes, do NOT change `src`: write the exact file:line and the input that triggers it in the receipt.
   - Every assertion the test makes today stays, with the same message. If one now fails on an honest DOM, that is a real game bug: leave it red and name it in the receipt.
2. `test/clock-two-lanes.test.mjs` (159 lines) hangs: node never exits after the tests.
   - The fix (design call): find what keeps the event loop alive and close it in the test's own teardown (`test.after` / `t.after`). It is most likely a timer, an interval, a `requestAnimationFrame` shim or a renderer stub the "Pause → Photo pans through the real renderer prepareFrame" test starts and never stops. Run it with `--test-timeout=60000` under the watchdog to see which test never ends. Do not add `process.exit()` and do not skip a test.
   - If the open handle belongs to `src` (a module-level interval with no stop function), do NOT change `src`: name the file:line in the receipt and close it from the test if the module exposes any stop or dispose.

Files: the two test files, and `test/helpers/fake-dom.mjs` only if the honest `closest` belongs there (check `git grep -l "fake-dom" -- test | wc -l` first; if more than 10 files use it, put the honest `closest` in the test file instead so no other test changes behaviour). No `src` change.

## Checks
- Run tests ONLY through the watchdog runner, from the repo root: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`. It kills a run above 3 GB; exit 99 is a watchdog kill, exit 3 means free RAM is low (wait a minute and retry). Never run either file with plain `node --test`.
- After the fix, each file finishes in under 30 s. Then run `test/kit-focus-ladder.test.mjs` and `test/settings-tab-ladder.test.mjs` beside them (they share the focus code).
- `node --check` the changed files.
- `git status --short` shows only your files changed by you (other agents edit other files in this shared checkout; never touch, stage, stash or restore them).

## Rules
Edit only the files named. No game boots, browsers, stills or captures. Never stash, reset, restore, rebase or amend; stage exact paths only. Receipt: what changed, the cause you proved for each file (one line each), the commit hash, the test results with durations, and any real game bug found (file:line).
