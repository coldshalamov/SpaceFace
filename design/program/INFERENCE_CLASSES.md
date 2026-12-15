<!-- LIFETIME: STABLE -->
> The [foundation checklist](../../plans/first-hour/foundation/FOUNDATION.md) owns engineering priorities. The historical INFERENCE rotation and quotas are retired. Use this material as reference for the assigned feature or defect.

# INFERENCE defect classes — the list that makes polish compound

A **class** is a defect a player notices that can occur in more than one place. It is fixed once,
everywhere, through one shared helper or component, and guarded by a check that fails when it comes
back. This list is how one agent's fix becomes every later agent's floor.

Rules (law: [`INFERENCE_LANES.md`](./INFERENCE_LANES.md) §0.0):

- Read this before choosing a unit. **OPEN** classes come first.
- A class is **CLOSED** only when its check runs in `npm run test:fast` or `npm run check` and
  passes on the whole game.
- If you meet an instance of a **CLOSED** class, the check has a hole. The unit is to fix the check.
- Add a row when you find a new class. One row, plain words, the player's view first.

| Class | What the player sees | The everywhere-fix | The check | State |
|---|---|---|---|---|
| Counts and plurals | "1 units", "2 crate(s)" | One shared `counted()`/`pluralWord()` in `src/core/numberFormat.js`; per-screen copies deleted | `test/player-counts.test.mjs` fails on a raw number glued to a noun in player text | **CLOSED** — SHIPPED 448fef1; six sites in foreign-claimed files (hud.js, missionPreflight.js, missionObjectiveOps.js, missions.js, missionShared.js, missionStoryOps.js) fixed in-tree and ride their owners' commits |
| Money | Credits written three different ways | One shared `formatCredits()` in `src/core/numberFormat.js`; the three local copies (missionLog, playerDefeat, localmap) deleted | `test/player-money-format.test.mjs` fails on a duplicate credit formatter outside `src/core/numberFormat.js` | **CLOSED** — fast tier; formatCredits covers sign/unit/bare, locale-aware |
| Raw ids | `sector_tethys_junction` or a part id on screen | Every player-facing label resolves through the name table | `test/player-raw-ids.test.mjs` fails on a raw internal-id pattern in any player-facing name/title/label across ships, weapons, modules, commodities, factions, sectors, arenas, pilot nodes, line heads | **CLOSED** — fast tier; zero violations in the whole census |
| Cut-off or spilling text | A word clipped, or text running out of its box, at some window size | The owning component declares wrap or ellipsis (EC-G16) | `node scripts/ui-bench.mjs --worst-case` stresses credits (999,999,999 cr), station and hull names at their longest; station-market at 1280x720 measures zero cut-off/clipped type | **CLOSED** — worst-case mode shipped in `tools/ui-bench.js` + `--worst-case` flag; bench geometry findings are the gate (needs Chromium, so bench-run rather than fast tier) |
| Panel without its frame | A box with no border or padding (22 separate "hairline card" fixes so far) | The Panel and Card components own the frame (EC-G16) | `test/ui-panel-frame-contract.test.mjs` fails on inline-styled raw card chrome and on any panel mounted bare on document.body without a sanctioned frame class | **CLOSED** — fast tier; the only inline-chrome survivor is shipworks.js's 13px status pip, allowlisted with its reason in the test |
| Popup from outside the interface | An off-style, borderless or overlapping popup in flight | Everything that pops up goes through the Stage (EC-G16); `src/render/focusPausePlate.js` moved to `src/ui/focusPausePlate.js` | `test/ui-stage-popups.test.mjs` fails on any visible page element created outside `src/ui/` | **CLOSED** — fast tier. Named residual debt pinned in the test inventory: cinderglassJob contracts panel, stormChase HUD instrument, legacyTouch overlay still mount their own DOM; dev-only diagnostic overlays excluded with reasons |
| Focus you cannot see or reach | Keyboard or controller lands on nothing, or cannot reach a control | The Button, Row and Tabs components own focus | `npm run check:ui-a11y` (in `npm run check`) — focus restore on modal pop, focus-visible rows, no focus steal; passes clean | **CLOSED** — check:ui-a11y green in the check chain |
| Defined but never appears | A ship, enemy, job or prop that exists in data and is never met in play | Wire it into the ordinary route, or remove it | `test/defined-content-census.test.mjs` — every ship/weapon/module/commodity uniquely keyed and named, every arena resolves to a real sector, all 49 pilot nodes live, all 15 line heads have matching modules | **CLOSED** — fast tier; zero orphans. Note: a scripted-tour sighting census (EC-G17) would go further than reference integrity |
| Moving on the wrong clock | Something keeps animating while the ships are held, or holds and then jumps | It advances by the frame's WorldFrame (`src/render/worldFrame.js`): one presented moment and one delta per rendered frame for every world-space layer | `npm run check:one-clock` (`scripts/check-one-world-clock.mjs`, also run by `test/one-world-clock-check.test.mjs`) fails on any wall-clock, mirror `state.simTime`, `state.timeScale` or raw frame-delta read in `src/render/` that is not allow-listed with a reason or counted as debt | **CLOSED** — fast tier |
