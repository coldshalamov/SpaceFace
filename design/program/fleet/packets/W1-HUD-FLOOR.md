# W1-HUD-FLOOR — flight HUD text is readable from the couch

Seat: DeepSeek (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: every fixed-size text rule in the flight HUD skin reads its size from the one HUD size owner, and the default HUD size renders readable text at 14 px or larger.
Number: computed size of the persistent flight HUD lines (objective, ticker, detail, labels) at 1600×900 default settings: 12 px today → at least 14 px; fixed `font-size:12px`/`11px`/`10px` declarations left in the HUD skin: dozens → 0.
Budget: 2.5 hours.

## Why (playtest 1325, finding 5; read `.devshots/codex/deep-review/research/playtest-roots-1325.md` Finding 5 first)
`src/ui/orrery/visorHudSkin.js` pins text at `font-size:12px` in many rules (e.g. lines 144, 158, 259, 363, 445, 456, 477, 482, 687). A size system exists (`HUD_SIZE_STEPS`, `src/ui/hudSize.js:25`) but these fixed rules never read it, so Text scale / Large text never reaches them.

## Build (the design call)
1. `hudSize.js` is the one size owner: it publishes CSS custom properties for the HUD text tiers (at least: body, label, small) derived from the active HUD size step. Default step: body 15 px, label 14 px, small 14 px at a 900 px tall viewport (keep whatever viewport scaling the owner already applies).
2. Every fixed `font-size` in `visorHudSkin.js` moves onto those variables (`font-size: var(--sf-hud-…)`), choosing the tier that matches the line's role. No per-line pixel overrides remain. Unit glyphs (a lone "m", "%") may use `small`.
3. Text scale / Large text in Settings must now visibly change these lines (they scale through the same variables).
4. Do not change colours, layout positions or fonts. If a line now collides with a neighbour at the default step, widen the container or allow wrap; never shrink text below the floor.
Files: `src/ui/orrery/visorHudSkin.js`, `src/ui/hudSize.js`.

## Checks
- A `node --test` file: parse the HUD skin's CSS text and assert there is no `font-size` with a fixed px value below 14 (all sizes are `var(--sf-hud-…)` or ≥ 14px); assert `hudSize` publishes the variables for every step and the default step's body tier is ≥ 14.
- `node --test` on existing HUD size/skin tests (`git grep -l "hudSize\|visorHudSkin" -- test`); `node --check` on changed files.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Rules
Edit only the files named. No game boots, browsers, ui-bench stills or captures (the lead shoots the stills). Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
