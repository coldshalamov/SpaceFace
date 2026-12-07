# W1-TITLE-DOORS — the title's doors take focus once each and show when they are still loading

Seat: DeepSeek (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: the title gets one focus ladder (Tab and arrows move along the same ordered door list, first door focused on show), and a door whose screen is not ready yet looks and reads as loading instead of looking live.
Number: Tab presses from title show to the first door: 3 today (two land on `body`) → 0 (first door already focused); each door appears once per Tab cycle (twice today).
Budget: 2.5 hours.

## Why (playtest 1325, findings 3 and 12; read `.devshots/codex/deep-review/research/playtest-roots-1325.md` Finding 3 and 12 first)
- The title runs kit `words()` roving (`src/ui/screens/mainMenu.js:592`) and its own spatial ladder (`titleTabLadder`/`titleSpatialTarget`, `mainMenu.js:700-707`); both re-seat focus (`:684`, `:698`, `_setPrimary` at `:1023`).
- Doors are gated by screen registration (`screenReady` → `mgr.hasScreen`, `mainMenu.js:132`; `setScreenButtonReady` at `:962`) through `aria-disabled` only, which looks identical to a live door (`:136`). The title paints ~40 s before its doors work, with nothing on screen saying so.

## Build (the design call)
1. One ordered door ladder. Tab/Shift+Tab and the arrow keys move along the same list; the spatial arrow mapping may stay as the arrow accelerator but it moves focus within that one list, never through a second roving table. The first live door is focused when the title shows. Delete whichever of the two systems becomes redundant.
2. A door whose screen is not registered yet renders a visible loading state: dimmed card, a short "Loading…" line in the door's own sub-label slot, and no hover/press response; it becomes live the moment its screen registers (subscribe to the existing registration point; no polling loop). Reuse existing kit styles; no new art.
3. Clicking or pressing a still-loading door keeps today's honest path (`pushWhenReady`, `mainMenu.js:160`), unchanged.
Files: `src/ui/screens/mainMenu.js` (and its own stylesheet if the loading look needs a rule). Do NOT edit `src/ui/kit/dom.js`: every screen shares it and the Settings job owns it today.

## Checks
- A new `node --test` file builds the title in the repo's DOM test harness (`git grep -l "screens/mainMenu" -- test` shows how): on show the first live door has focus; one Tab cycle visits each door exactly once; a door whose screen is unregistered carries the loading state and loses it when the screen registers.
- `node --test` on every existing title/main-menu test; `node --check` on changed files.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Rules
Edit only the files named. No game boots, browsers, ui-bench stills or captures (the lead shoots the stills). Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
