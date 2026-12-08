# fh2-look-screens-chart-opens-on-objective: The chart opens on your objective

- **Player gets:** Open the chart and it is centred where your job points. With no objective it opens on your ship.
- **Feel / skill / environment:** Feel: never lost. Skill: reading the chart is quick. Environment: the one chart is the one map.
- **Design call:** Catalog `codex.one-map-language`: the Chart opens on the active objective. The tracked objective position is the one the HUD already projects (`flightObjectiveWords` and the nav waypoint `command.waypoint` in `hud.js`, with `objectiveIsOffSector` deciding sector); the chart reads that same waypoint, never a second projection. Fallback order: waypoint position, then the tracked job's station, then the player's position (objectives with no position, such as a kill count, fall through). The second place-kind glyph table in `chartLabels.js` is deleted in favour of the one the chart world uses (name it after one grep). Report the initial-focus function you changed.
- **Build:**
1. Find the chart's initial focus with `git grep -n -i "focus\|initialCenter" -- src/ui/orrery/chartHub.js src/ui/orrery/chartWorld.js` and set it from the fallback order.
2. Delete the second glyph table in `chartLabels.js`; point callers at the one that stays.
3. Shoot `chart,chart-route`; the chart is centred on the objective in `chart-route`.
- **Files:** `src/ui/orrery/chartHub.js`, `src/ui/orrery/chartWorld.js`, `src/ui/orrery/chartLabels.js`. **Lane:** screens
- **Deletes:** The duplicate glyph table.
- **Done means on:** The Chart key and the station Chart door.
- **Check:** `node scripts/ui-bench.mjs --shot=chart,chart-route --walk`.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
