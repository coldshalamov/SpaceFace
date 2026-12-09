# fh2-engine-render-screen-stays-awake — the screen does not dim or sleep while you fly with a controller

**Lane:** render. **Seat:** deepseek. **Budget:** 40 minutes. **Wave:** 2.

## What the player gets

A pilot on a controller (or on the couch with a Steam Deck dock, or reading a long Run Over) no longer has the display dim
and sleep mid-fight. Controller input does not count as keyboard or mouse activity for the operating system's idle timer, so
a pad-only round of Swarm can end with a black screen. After this job the screen stays on while the game window is
open and in front, and goes back to the operating system's normal rules the moment you alt-tab away, minimise or close.

## Verified in the code

- `git grep -n "wakeLock\|powerSaveBlocker" -- src electron` finds nothing, in either build.
- Electron's session denies every permission except pointer lock (`electron/main.cjs:809-833`), so a renderer-side
  Wake Lock request cannot be relied on there. The window events that already flush state are at
  `electron/main.cjs:1438-1456`; the window is created at `electron/main.cjs:1473`.
- The browser build has one place that owns "is the page being presented": `LOOP_LIFECYCLE_STATES` and
  `isPresentingState` in `src/core/presentationRunner.js:41-53`.

## Lead's design call

1. **Electron:** in `electron/main.cjs` start `powerSaveBlocker.start('prevent-display-sleep')` when the game window is
   shown and focused, stop it on `blur`, `minimize`, `hide` and `closed`, and restart it on `focus`/`restore`. One
   blocker id held in one variable; never two live at once; stopped in `before-quit`.
2. **Browser:** one new module `src/core/screenAwake.js`, `createScreenAwake({ nav, doc })`. It requests
   `navigator.wakeLock.request('screen')` while `document.visibilityState === 'visible'`, re-requests on
   `visibilitychange` and on the lock's `release` event, and releases on `hidden`. A refused or missing API is silent
   and never retried faster than once per visibility change. Wire it in `src/main.js` next to the existing
   runtime teardown so `closeRuntime` releases it.
3. It lands ON with no setting. Menus and Run Over keep the screen awake too: the player is still there.
4. Do not add a second owner of window focus; read the existing events.

**Files:** `electron/main.cjs`, `src/core/screenAwake.js` (new), `src/main.js`, `test/screen-awake.test.mjs` (new).

## Risk tier and checks

## Lead correction (12-09, verified at HEAD; audit op reseats this job deepseek -> lane)

Plumbing, not 3D work. Hook the Electron side beside the existing `bindWindowLifecycle` (`electron/main.cjs:794-799`, already hide/minimize/show/restore/focus/blur) — do not add a second lifecycle owner. Line refs in this brief have drifted ~5 lines at HEAD (permissions :814-836, `createWindow` :1464, `BrowserWindow` :1478, persistence bind :1521, `before-quit` hook point :163-166); functions named are exact. Browser release belongs in `stopPresentation` (`src/main.js:495-510`) beside `closeRuntime`. `src/main.js` carries another agent's small unrelated dirty hoist — own-commit begin first and commit only your hunks.

Tier 2. Tests: `test/screen-awake.test.mjs` (fake `nav.wakeLock` that grants, rejects, throws and fires `release`; fake `doc`
visibility changes driven through real listeners; a source-level check that the Electron file starts and stops the
blocker on the listed events), plus `node --check electron/main.cjs`. `check:sim` does not run. No still (nothing visible).

## Done when

- Flying a round with only a controller never lets the display sleep (both builds).
- Alt-tabbing away or minimising hands the screen back to the operating system within a second.
- The game starts and plays identically where the Wake Lock API is missing or refused.

## Stop rules

- Budget 40 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.
