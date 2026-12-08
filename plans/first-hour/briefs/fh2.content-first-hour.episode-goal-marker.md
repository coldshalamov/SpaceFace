# fh2-content-first-hour-episode-goal-marker: After you take the raid, the flight HUD points you to the ring and the gate

- **Player gets:** Leave Helios with the yard raid accepted and the GOAL marker names it with distance and time, and when the ring is in another sector the marker tells you which jump gate to take first.
- **Feel / skill / environment:** Feel: you always know where the fight is. Skill: none. Environment: the jump gate is part of the route, not a menu.
- **Design call:** The HUD already draws `GOAL · name · distance · ETA` (`objectiveMarkerLine` in `hud.js`) for the current mission objective. An accepted, uncleared episode has no objective op, so give it an objective source: its site centre. When `episode.sectorId` differs from the current sector, the GOAL target is the gate toward it (the first leg from `world.computeRoute`, read through `mapNavContext.js`) and the label reads "GATE · Vesta Forge · 2.1 km". No auto-route and no teleport (R16): you still fly. The marker uses the one existing marker path; no new marker system.
- **Build:**
  1. Add the episode objective source to the model `hud.js` reads (a small pure function beside `objectiveMarkerLine`).
  2. Route leg for the cross-sector case through `mapNavContext.js`.
  3. Test: same-sector goal names the ring, other-sector goal names the gate, cleared episode yields no goal.
- **Files:** `src/ui/hud.js`, `src/ui/map/mapNavContext.js`, `test/episode-goal-marker.test.mjs`. **Lane:** screens
- **Deletes:** none.
- **Done means on:** Adventure after the first ticket, flying out of Helios.
- **Check:** `node --test test/episode-goal-marker.test.mjs`; `node scripts/ui-bench.mjs --shot=hud --walk`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-episode-frame, fh2-content-first-hour-episode-board-card
- **Wave:** 3
