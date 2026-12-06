# W1-PHONE-TARGET-SEAT — on a phone the target readout never hides behind the verb arc

Seat: DeepSeek or zcode (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: on short screens (landscape phone) the target readout and the radar take a compact seat above the verb arc's band instead of underneath it.
Number: overlap between the target readout box and the verb arc band at 844×390: overlapping today → 0 px.
Budget: 1.5 hours.

## Why (playtest 1325, finding 15; read `.devshots/codex/deep-review/research/playtest-roots-1325.md` Finding 15 first)
The target panel sits in the bottom-right dock (`.sf-rightdock`, `src/ui/views/hudStyles.js:174`; `.sf-target`, `:186`) under a 208 px radar (`:177`), while the verb rail pivots at 56% of screen height (`pivotY = 0.56`, `src/ui/orrery/arcRail.js:224`). At 390 px tall the dock reaches the rail's band. No short-screen rule seats it elsewhere.

## Build (the design call)
1. One short-screen rule in `hudStyles.js` (`@media (max-height: 480px)`): the radar shrinks to 132 px and the right dock anchors to the top-right (below the top HUD band) instead of the bottom-right, with the target readout as a compact card directly under the radar. Nothing in the dock may extend below 50% of the viewport height at that size.
2. Do not move the verb arc, do not change the desktop layout, no per-line nudges.
Files: `src/ui/views/hudStyles.js` only.

## Checks
- `node --test` new case: parse the HUD stylesheet text and assert the short-screen rule exists, anchors `.sf-rightdock` to the top, sets the radar to 132 px, and that 132 + the target card's max height + the top offset ≤ 195 px (half of 390).
- `node --test` on existing HUD style tests (`git grep -l "hudStyles" -- test`); `node --check` on hudStyles.js.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Rules
Edit only the file named. No game boots, browsers, ui-bench stills or captures (the lead shoots the phone still). Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the file, the commit hash, the test results.
