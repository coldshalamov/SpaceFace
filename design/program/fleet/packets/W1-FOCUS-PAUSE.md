# W1-FOCUS-PAUSE — Tab walks every pause verb

Seat: DeepSeek (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: the pause sheet becomes a Tab document: every verb is a Tab stop in visual order, arrows keep walking the rail.
Number: distinct elements a Tab walk reaches on the pause sheet: 2 today (flight-brief pin, Resume) → every verb plus the pin.
Budget: 2 hours.

## Why (playtest 1325, finding 2; read `.devshots/codex/deep-review/research/playtest-roots-1325.md` Finding 2 first)
The verbs are one kit `words()` list (`src/ui/screens/pause.js:1307`) = one roving Tab stop, seated under an arc rail that says "one stop per group" (`pause.js:1387`). Tab cycles pin → Resume → pin forever.

## Build (the design call)
1. Every pause verb is its own Tab stop, in the order the player sees them: Resume first, then the rest top to bottom, then the flight-brief pin last. Shift+Tab reverses. Tab wraps from the last stop to Resume (trap focus inside the sheet while it is open; reuse `trapOverlayTab` from `src/ui/overlayFocusTrap.js:41`, do not write a second trap).
2. Arrows keep their rail walk exactly as today (`pause.js:1403-1414`); arrows and Tab move the same focus.
3. Focus lands on Resume when the sheet opens. Esc resumes (keep today's behaviour if it already does).
4. Delete the "one stop per group" roving seating for the pause verb list only (the rail visuals stay).
Files: `src/ui/screens/pause.js` (and `overlayFocusTrap.js` only if its API needs a parameter; additive). Do NOT edit `src/ui/kit/dom.js`: every screen shares it and the Settings job owns it today.

## Checks
- A new `node --test` file builds the pause sheet in the repo's DOM test harness (find how existing pause tests build it with `git grep -l "screens/pause" -- test`): Tab from Resume visits every verb then the pin, then wraps to Resume; Shift+Tab reverses; arrows still move between rail items.
- `node --test` on every existing pause test; `node --check` on changed files.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Rules
Edit only the files named. No game boots, browsers, ui-bench stills or captures (the lead shoots the stills). Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
