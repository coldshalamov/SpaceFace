# fh2-engine-render-readers-hud-move: HUD, marker and mass-line readouts read the one presented pose

- **Player gets:** HUD brackets, mass-line readouts and orrery markers stay on the ships they mark.
- **Feel / skill / environment:** Feel: the HUD tracks the world exactly. Skill: none. Environment: none.
- **Design call:**
- Rebuild.E critic 4: the UI importers of the render `representativeCombatActors.js`: `ui/hud.js` (line 17 and use at 1548), `ui/line/model.js`, `ui/masslineHud.js` (7 uses), `ui/orrery/hudAdapter.js`, `ui/hud.js presentedEntityAnchorPos`. All move to `presented(id, out)`.
- **Build:**
1. Replace each call; delete the import.
2. Run the existing HUD tests.
- **Files:** src/ui/hud.js, src/ui/line/model.js, src/ui/masslineHud.js, src/ui/orrery/hudAdapter.js. **Lane:** screens
- **Deletes:** UI calls into representativeCombatActors.js.
- **Done means on:** Same HUD, one reader.
- **Check:** `node --test test/hud-g-lag.test.mjs`; `node scripts/ui-bench.mjs --shot=flight-hud` and open the PNG.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-presented-reader
- **Wave:** 1

## Bench slot (2026-12-09)

Performance slot 6f in PERFORMANCE-PLAN.md. Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700 (heap growth and scene counters) or node scripts/ui-bench.mjs --time=flight-hud-fight for HUD readers.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
