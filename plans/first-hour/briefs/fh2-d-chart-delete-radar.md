# fh2-d-chart-delete-radar: The old radar is deleted: the minimap and chart carry every contact

- **Player gets:** Nothing visible changes: contacts, pings and lock marks come from the one chart.
- **Design call:** radar.js (about 3,100 lines) and flightMinimap.js are deleted. Anything only the radar offered that the player used (the ping pulse, lock bracket echo, colour-blind-safe contact shapes) already lives in the minimap job; if one does not, port it first. The no-old-maps test grows to cover them.
- **Build:**
  1. Move remaining callers (hud.js, accessibility.js, line/model.js) to the minimap.
  2. Delete the files; update gameGraphModules.js.
  3. Extend the no-old-maps test.
- **Files:** src/ui/radar.js, src/ui/map/flightMinimap.js, src/ui/hud.js, src/ui/gameGraphModules.js, src/ui/accessibility.js, src/ui/line/model.js, test/chart-no-old-maps.test.mjs. **Lane:** screens.
- **Deletes:** src/ui/radar.js and src/ui/map/flightMinimap.js.
- **Done-when:** Flight HUD runs on the default launch with the old radar absent. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-no-old-maps.test.mjs; npm run -s check:sim; node scripts/ui-bench.mjs --shot=hud-flight --walk and open the PNG.
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 75 minutes.
- **Depends on:** fh2-d-chart-minimap, fh2-d-chart-delete-galaxy-sector-maps
