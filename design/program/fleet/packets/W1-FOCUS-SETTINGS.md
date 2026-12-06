# W1-FOCUS-SETTINGS — Tab walks the whole Settings screen and never falls off

Seat: DeepSeek (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: Settings gets one Tab ladder (tab strip → every row control in visual order → Back) and keeps focus on the same row across every re-render; the Access tab shows the "more below" cue.
Number: Tab presses before focus is lost on the Audio tab: 4 today → never (a full Tab walk visits every control of every tab and wraps).
Budget: 3 hours.

## Why (playtest 1325, findings 1 and 6; read `.devshots/codex/deep-review/research/playtest-roots-1325.md` Finding 1 and 6 first)
- Toggles are kit `words()` groups with roving tabindex (`src/ui/kit/dom.js:32`), sliders are native range inputs, and `_render` wipes the pane (`pane.innerHTML = ''`, `src/ui/screens/settings.js:878`) without restoring focus. Focus dies at the toggle→slider seam (`settings.js:893-897`) and on every re-render.
- Captions exist (`settings.js:1280-1293`) but sit below the fold with no cue; the Video tab has one (`settings.js:677`).

## Build (the design call)
1. Every settings row gets a stable key: `data-sf-row="<section>.<key>"` (the same section/key `_set` writes).
2. `_render` records the focused row key before wiping and focuses the same row's control after building (fall back to the first row if it is gone). Delete the ad-hoc per-path `.focus()` restores this replaces (e.g. the Advanced-video one at `settings.js:967`) once the general restore covers them.
3. One Tab ladder: tab strip (one stop, arrows move between tabs) → each row's control in visual order (a toggle group is one stop with arrows inside; a slider, select or button is one stop) → Back. Shift+Tab walks it backwards. Nothing on the screen is reachable only by mouse.
4. The Access tab gets the same "more below" scroll cue the Video tab uses (reuse that code; do not write a second one).
Files: `src/ui/screens/settings.js`, `src/ui/views/settingsControls.js`. If you must touch `src/ui/kit/dom.js`, keep the change additive and say so in the receipt.

## Checks
- A new `node --test` file drives the Settings screen in jsdom/the repo's existing DOM test harness (find how other settings tests build the screen with `git grep -l "settings.js" -- test`): press Tab through the Audio tab and assert focus visits every toggle and every slider in order and never lands on `body`; toggle a row and assert focus is on the same row afterwards.
- `node --test` on every existing settings test; `node --check` on changed files.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Rules
Edit only the files named. No game boots, browsers, ui-bench stills or captures (the lead shoots the stills). Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
