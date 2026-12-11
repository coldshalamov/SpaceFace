# fh2-d-chart-minimap: The corner minimap is the same chart at local zoom, with the radar contacts on it

- **Player gets:** The corner map shows the real rocks, stations and traffic around you as the same picture as the chart, with enemies and your objective on it; a key expands it into the full chart at the same spot.
- **Design call:** The minimap is a second viewport onto the same view object, locked to the ship at a local zoom band, circular, ship-up or north-up as the pilot already set. It runs the same layers; only the contacts layer is emphasised (hostile pings, lock bracket mirrored). Expanding it hands the camera to the full chart and keeps the framing, so there is no jump. It draws on the same bake cache, so its per-frame cost is one blit plus live marks. This replaces flightMinimap.js as a separate system.
- **Build:**
  1. chartMinimap.js: second viewport on the shared view; HUD slot and sizing in hudLayout.js.
  2. Move the HUD from flightMinimap.js and the radar draw to it.
  3. Test: the minimap and the chart report the same feature set for the same pose; expand keeps the framing.
- **Files:** src/ui/chart/chartMinimap.js, src/ui/map/flightMinimap.js, src/ui/hud.js, src/ui/hudLayout.js, test/chart-minimap.test.mjs. **Lane:** screens.
- **Deletes:** src/ui/map/flightMinimap.js once nothing reads it (the radar file goes in the radar delete job).
- **Done-when:** The HUD shows the new minimap in flight on the default launch, in both doors. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-minimap.test.mjs; node scripts/ui-bench.mjs --shot=flight --walk and open the PNG.
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-chart-layers, fh2-d-chart-objectives-routes

## Changed approach (U3, run 1 stopped: file list too narrow)
- Files widened: radar.js (imports flightMinimap: move it to chartMinimap), map/holoField.js (also reads it), galaxyMap.js (expand hands the camera over: keep the framing instead of the open-reset), gameGraphModules.js (regenerate with `node scripts/gen-game-graph-waves.mjs` after the delete). Still id is `flight`, not hud-flight. Implement now, slice 1 = chartMinimap viewport + radar/holoField moved + flightMinimap deleted.

- Split (U3): slice 1 is fh2-d-chart-minimap-a (new module + static ground swap). This job is slice 2: with minimap-a landed, do expand-hands-framing (galaxyMap open keeps the minimap framing), move radar.js / holoField.js off flightMinimap, delete flightMinimap.js, hudLayout slot, regenerate gameGraphModules. If it stops with no code again, split further by caller.

- Slice 2 landed untagged as 94330629e90 (expand hands framing to the chart). **Slice 3 (this run): make it one system by moving the file, not rewriting it.** Move the remaining dynamic renderer wholesale from `src/ui/map/flightMinimap.js` into `src/ui/chart/chartMinimap.js` (the tactical contacts, pings, lock bracket, objective ring, course picking, text sprites, exports `createFlightMinimap` -> `createChartMinimap`, the helpers radar.js and holoField.js import), move the callers in `radar.js`, `holoField.js` and `hudLayout.js`/`hud.js` if they name it, delete `flightMinimap.js`, regenerate `gameGraphModules.js`. Keep behaviour identical; the circular viewport and a contacts-from-layers rewrite are NOT this slice. Tests that import flightMinimap move to the new path (import-line edits only). The commit carries the `[fh2:fh2-d-chart-minimap]` tag only when flightMinimap.js is gone.
