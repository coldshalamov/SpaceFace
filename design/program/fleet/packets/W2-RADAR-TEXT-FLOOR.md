# W2-RADAR-TEXT-FLOOR — the radar's canvas words obey the 14 px floor at their on-screen size; the phone radar drops contact names

Seat: Claude builder (screens lane: `src/ui/radar.js`, and the one tell-size line in `src/ui/hud.js`). The design call is made below. Build exactly that. Commit by exact paths when your checks pass. Do not push.

Changes: W2-PHONE-HUD-FLOOR (0d1f298eba6) brought every DOM word of the flight HUD to 14 px or larger. The radar draws its contact labels and range numbers on a canvas, which the DOM text probe cannot see.

The lead measured glyph heights in the bench PNGs on 0d1f298eba6:
- **Desktop, 1600x900 at 1x:** "RAIDER VEE-TWO · 238 m" and the "725 m" range read about 12-13 px, against a 14 px DOM label beside them.
- **Phone, 844x390 at 2x (`mobile-flight --phone`):** the same words render at about **8 CSS px**. The radar box is only ~92 CSS px wide, and the canvas text is drawn at a fixed `canvasFont(700, 12, 'data')` and then scaled down with the box.

`radar.js` sets that fixed 12 at ~1288, ~1316, ~1430, ~1766 and ~2866.

Number: radar canvas words rendering under 14 CSS px: desktop ~4 (12-13 px) → 0; phone ~4 (~8 px) → 0.

Budget: 90 minutes.

## Build (the design call; do not redesign it)
1. **One radar text size.**
   - Replace the five fixed `canvasFont(700, 12, 'data')` sizes with one helper. It returns the canvas font size whose on-screen result is at least `HUD_TEXT_FLOOR_PX` (import it from `src/ui/hudSize.js`): the floor divided by the canvas's display scale, i.e. CSS box width ÷ canvas logical width, times the device-pixel ratio as the canvas already applies it.
   - Use one sizing path, the one the radar's other drawing already uses. No per-label patches.
2. **The phone radar shows icons, not names.**
   - On the phone layout, and at any size where the radar box is under ~180 CSS px wide, contact name labels are not drawn: icons and rings only.
   - The range number and the north mark stay, at the floor.
   - The objective's name and distance already live in the objective strip and the `.sf-radar-objective-readout` pill.
   - Desktop keeps the names, at the floor.
3. **The duplicate tell size.** W2-PHONE-HUD-FLOOR left the threat tell's old size declared in `src/ui/hud.js` (`--k-fs-data` on `.sf-tell__kind` / `.sf-tell__hint`) and overrode it from the skin. Delete that declaration in `hud.js` so the skin's tier variable is the only size. Change nothing else in `hud.js`.
4. **Guard.** Extend `test/hud-text-floor-elements.test.mjs`:
   - `radar.js` has no literal canvas font size under the floor;
   - the helper returns ≥ `HUD_TEXT_FLOOR_PX` / scale for the phone box and the 1600x900 box;
   - phone mode draws no contact names.

## Rules
- Edit only `src/ui/radar.js`, the tell-size declaration in `src/ui/hud.js`, the generated HUD CSS if the build regenerates it, and the test.
- Other builders own `src/save/saveSystem.js`, `src/core/newGameBoot.js` (save step), roster, faction-kit and cargo-continue data (red-fixes builder), and zcode's `src/render/feel.js`, `src/ui/floatingText.js`, `src/render/velocityLanguage.js`, `src/ui/uiRoot.js`. Stay out of them.
- No game boots and no captures. `ui-bench` stills are allowed, one at a time.

## Checks
- Shoot `node scripts/ui-bench.mjs --shot=flight --viewports=1600x900` and `node scripts/ui-bench.mjs --shot=mobile-flight --phone`, before and after. Open the PNGs.
  - Measure the radar words' cap height in pixels against a 14 px DOM label in the same frame. The "1 Pull" key-cap label is a 14 px reference: about 10 px cap height at 1x, 20 at 2x.
  - Report the numbers before and after.
  - The radar must stay readable and uncluttered.
- Through the watchdog, at most 8 per call:
  `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`
  - `test/hud-text-floor.test.mjs`, `test/hud-text-floor-elements.test.mjs`;
  - every test that `git grep -ln "radar.js\|ui/radar\|sf-tell" test` lists.
  - Anything red must be red on HEAD too (prove it), or be fixed.
- `node --check` on every touched file. `npm run -s check:type-floor` stays green. `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.

## Report
Lead with done or not done. Give the commit sha, the radar word sizes before and after (desktop and phone), the PNG paths you opened, and anything left red with proof it was red before.
