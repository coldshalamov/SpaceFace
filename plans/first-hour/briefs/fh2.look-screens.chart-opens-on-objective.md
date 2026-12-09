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
- **Lead correction (12-09, verified at HEAD — overrides Build/Files above):**
  1. The real owner is `src/ui/galaxyMap.js:954 applyMapOpenIntentToView` (consumed :5331, default `{focus:SYSTEM}`; `src/ui/mapAuthority.js:20,112` is the single open path). `initialCenter` exists nowhere in chartHub/chartWorld. Add `src/ui/galaxyMap.js` to Files; add `src/ui/mapAuthority.js` ONLY if your synthesis belongs there (say so in report). chartHub/chartWorld/chartLabels need no edit.
  2. **Step 2 is void:** no place-kind glyph table exists in `chartLabels.js` (it is the label placer, `placeChartLabels:356`). Delete nothing there.
  3. Already landed: callers supplying mission/station/pos/sector intent centre correctly (pinned by `scripts/check-map-authority.mjs`). Your job is only the no-intent fallback synthesis, reusing galaxyMap's existing `flightObjectiveWords` import (`:170`), `localMapWaypointPosition:561`, `mapWaypointSector:553` — no second projection. Fallback: waypoint position -> tracked job's station -> player position (kill-count objectives fall through). Explicit intent always wins.
  4. New test `test/chart-opens-objective.test.mjs` joins Files: drive `applyMapOpenIntentToView` fallback cases (local objective, off-sector, no-pos objective -> player, explicit intent wins).
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
