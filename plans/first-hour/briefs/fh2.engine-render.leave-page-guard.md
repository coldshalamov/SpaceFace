# fh2-engine-render-leave-page-guard — a stray mouse thumb button or back-swipe cannot silently end a live Swarm run

**Lane:** render. **Seat:** deepseek. **Budget:** 35 minutes. **Wave:** 3. **Depends on:** fh2-engine-render-screen-stays-awake (both edit `src/main.js`).

## What the player gets

On the browser build, a gaming mouse's thumb "Back" button, a trackpad two-finger back-swipe or Alt+Left in the
middle of a Swarm run no longer throws the pilot out of the page and loses the round. The browser asks "Leave this run?" and the
pilot stays. Adventure already saves on the way out (`src/save/saveSystem.js:613-624`), so it is not asked.
Electron already blocks navigation (`electron/main.cjs:802-806`) and is unchanged.

## Verified in the code

- `git grep -n "popstate\|returnValue\|history.pushState" -- src index.html` finds nothing; the only
  `beforeunload` listeners tear the runtime down and flush (`src/main.js:517-524`, `src/save/saveSystem.js:3830`,
  `src/systems/achievements.js:1260`). None ever asks.
- The unload save covers the Adventure profile; the in-progress Swarm round is the part leaving can lose. `liveSurvivalRun(state)` in
  `src/core/runState.js:396` already answers "is a run live".
- The input layer handles `auxclick` only to suppress it on HUD controls (`src/ui/input.js:1326`); it does not touch history.

## Lead's design call

1. One new module `src/core/leaveGuard.js`: `createLeaveGuard({ win, getState })` (browser build only; `window.spacefaceShell` present means skip).
2. While `liveSurvivalRun(state)` is non-null and the round is past its first 10 seconds, a `beforeunload` handler calls
   `event.preventDefault()` and sets `event.returnValue = ''`, which makes the browser show its own prompt.
3. History: on install, `history.replaceState` a sentinel and `pushState` one entry; a `popstate` handler re-pushes it when a
   run is live, so a thumb-button Back lands on the sentinel and the pilot stays in the page with no prompt. When no run is
   live, `popstate` calls `history.back()` once so the browser's Back still works from the title.
4. It lands ON. No setting. `main.js` creates it beside the existing `beforeunload` wiring and `closeRuntime` removes its listeners.

**Files:** `src/core/leaveGuard.js` (new), `src/main.js`, `test/leave-guard.test.mjs` (new).

## Risk tier and checks

Tier 2. Tests: `test/leave-guard.test.mjs` (a fake window with real listeners; a real `state` carrying a live run via the run-state factory, not a hand-set flag; run live, run over, Adventure, Electron shell present). `check:sim` does not run. No still.

## Lead correction (12-09, verified at HEAD)

1. **The 10-second rule needs a source:** `createRunState()` (`src/core/runState.js:153-185`) has no start/elapsed field. Capture `state.simTime` when a run is first seen live, and compare against it. Factory defaults inactive/Adventure; activation happens via `runSession.begin()` (comment `runState.js:145-147`) — wire there, factory alone does nothing.
2. Citations drifted: Electron nav block is `will-navigate` at `electron/main.cjs:858-862` (802-811 is the screen-awake blocker from the landed dependency); main `beforeunload` is `src/main.js:523-530`; there are five `beforeunload` listeners at HEAD (also `hitchRecorder.js:427`, `telemetry.js:781` — none prompts, conclusion stands; add no sixth effect beyond the prompt decision).
3. `src/main.js` dirty hunks are an unrelated wallNowMs hoist outside these regions — own-commit begin first, commit only yours. Seat label `deepseek` in jobs.json is stale; this is lane plumbing per audit pattern.

## Done when

- In the browser, pressing the mouse Back button mid-round leaves you in the round, and closing the tab shows the browser's leave prompt.
- On the title, in Adventure and after Run Over, Back and closing behave exactly as before.
- Electron is unchanged.

## Stop rules

- Budget 35 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.
