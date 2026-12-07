# W2-FOCUS-LADDER — one keyboard ladder for every menu screen; settings toggles say what they set

Seat: Claude builder (screens lane, the only screens writer while it runs). The design call is made below; build exactly it. Commit by exact paths when your checks pass. Do not push.

Changes: (1) the title, pause and settings screens stop hand-rolling their own Tab walkers; one kit module, `src/ui/kit/focusLadder.js`, owns "Tab / Shift+Tab walk this ordered list of stops, wrap, skip what cannot act, keep my place across a rebuild"; the three screens give it their stops and delete their own walkers; (2) every Off/On toggle in settings is announced with its setting's name and state ("High contrast, Off, 1 of 2"), not as a bare "Off".
Number: hand-rolled Tab walkers in `src/ui/screens`: 3 (`titleTabTarget`/title keydown in `mainMenu.js`, `onPauseTab` in `pause.js`, `settingsTabLadder` in `settings.js`) → 0; ladder implementations: 3 → 1; settings toggles whose accessible name is only "Off"/"On": all → 0.
Budget: 2 hours.

## Why
- Three agents this morning each wrote a ladder (commits 58999ae82e9 title, b91c5156262 pause + `overlayFocusTrap` `stops/step`, 05231a0c7a4 settings). Same idea, three versions with three skip rules and two keep-place rules. AGENTS.md: "Prefer one good system to two competing ones." The next wave rebuilds more screens and must copy one pattern, not pick from three.
- The settings toggle group is two buttons, "Off" and "On"; a screen reader announces "Off, button" with no setting name (seen in the 06:00 Tab walk).

## Build (the design call)
1. **`src/ui/kit/focusLadder.js`** (export it from `src/ui/kit/index.js`):
   - `bindFocusLadder(root, { stops, isUsable, rowKey })` → `{ dispose(), remember(), restore(memory) }`.
   - `stops(root)` returns the ordered stop elements (the screen decides the order, as today). The ladder filters: not disabled, not `aria-disabled="true"`, not hidden/`aria-hidden`, has client rects, and `isUsable(el)` if given (the title passes its "loading door is still a stop" rule this way — keep that behaviour: a loading door IS a stop).
   - One `keydown` listener on `root` for Tab without Ctrl/Alt/Meta: forward/backward to the next usable stop, wrapping; from outside the list forward lands on the first stop, backward on the last; `preventDefault`; `stopPropagation` only when it moved focus. A stop that is a roving group (an element inside `.k-words` or any `[role="radiogroup"]`) counts as one stop: Tab lands on its checked/current member; arrows inside it stay the kit's existing roving behaviour.
   - `remember()` / `restore(memory)`: keep place across a rebuild by a stable row key (`rowKey(el)` defaults to the closest `[data-sf-row]` value) plus index inside the row — the settings screen's current `rememberFocus/restoreFocus` behaviour, moved here.
   - Pure DOM, no timers, no layout reads beyond `getClientRects().length`, nothing per frame.
2. **Move the three screens onto it.** `mainMenu.js`: delete `titleTabTarget` and the title's own Tab keydown; keep `titleTabLadder` as its `stops` and `titleVerbUsable`/`isLoading` rules as `isUsable`. `pause.js`: delete `onPauseTab` / `pauseTabRoot`; `pauseTabStops` becomes its `stops`. `settings.js`: delete `settingsTabLadder`, `ladderRoots`, `rememberFocus`, `restoreFocus`; use the ladder's `remember/restore` around `_render`. `overlayFocusTrap.js`: drop the `stops`/`step` options added in b91c5156262 if nothing else uses them (`git grep -n "trapOverlayTab(" -- src`); the plain trap stays for other overlays.
3. **Settings toggles.** In `src/ui/views/settingsControls.js` (and the kit word-group builder it uses, if the change belongs there): the Off/On group is `role="radiogroup"` with `aria-labelledby` pointing at its row label; each option `role="radio"` with `aria-checked`. Same for every other segmented choice built the same way. Visual output unchanged.
4. **Not changed:** what is in each ladder and its order (the three existing tests pin them — they must stay green, unchanged except imports), the arrow-key / D-pad roving inside rows and on the title, the gamepad focus path, any HUD file.
Files: `src/ui/kit/focusLadder.js` (new), `src/ui/kit/index.js`, `src/ui/screens/mainMenu.js`, `src/ui/screens/pause.js`, `src/ui/screens/settings.js`, `src/ui/overlayFocusTrap.js`, `src/ui/views/settingsControls.js`, the kit word-group builder if needed, tests.

## Checks
- New `test/kit-focus-ladder.test.mjs` (fake DOM like the existing ladder tests use): wrap both ways, skips disabled/hidden, a roving group is one stop, `isUsable` honoured, remember/restore by row key after the row is rebuilt.
- `test/title-door-ladder.test.mjs`, `test/w1-focus-pause-tab-walk.test.mjs`, `test/settings-tab-ladder.test.mjs` pass (assertions unchanged; import changes only if a deleted export was imported — say which).
- A settings test asserting a toggle group's accessible name is its setting label and the options are radios with `aria-checked`.
- `git grep -n "titleTabTarget\|onPauseTab\|settingsTabLadder" -- src` returns nothing.
- At most 8 test files per run, `--test-concurrency=2`; run every test that imports a changed file. `node --check` changed files.

## Rules
Edit only the files named. No game boots, browsers, ui-bench, stills or captures (the lead shoots and Tab-walks the screens after). Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
