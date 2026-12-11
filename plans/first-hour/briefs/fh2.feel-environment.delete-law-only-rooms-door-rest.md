# fh2-feel-environment-delete-law-only-rooms-door-rest: The two cut side rooms and the dead door-switch test leave the Swarm route

- **Player gets:** Nothing new on screen: the Swarm door already lists three rooms. This finishes the cut so no Swarm code path still names the Ceres Belt or Tethys Exchange side rooms, and no test still pins the deleted `SF_SWARM_DOOR_ALL_ROOMS` switch.
- **Why this exists:** `fh2-feel-environment-delete-law-only-rooms-door` landed PARTIAL (1c184a28891). It removed the door rows and the switch; the Swarm-side rows for `ceres_belt` and `tethys_hub` and the switch test remained. The four law-only rooms' data rows belong to `fh2-feel-environment-delete-law-only-rooms-sim`; leave those to it.
- **Design call:** Adventure keeps everything it places (`sector_ceres_belt`, the Cinder Sluice site, Tethys Hub as a place). Only Swarm wiring for the two side rooms goes.
- **Build:**
  1. `git grep` `ceres_belt` and `tethys_hub` in the files below; write keep and delete lists in the report before editing. Keep any hit that is Adventure sector data (`sectorId: 'sector_ceres_belt'` rows).
  2. Delete the two `tenWaveBlock` rows in `src/data/survivalWaves.js` (~1094-1095), the `ceres_belt`/`tethys_hub` branches in `src/systems/swarmArena.js` (~606-609), `src/systems/survivalArena.js` (~315, ~460, ~1640) and `src/ui/survivalHud.js` (~232, ~995), and the two Swarm combat-lab setups in `src/data/combatLabSetups.js` (~276-282) if no Adventure path reads them.
  3. In `test/swarm-first-run-1.test.mjs`, delete the "no hidden switch reopens the deleted rooms" test (the switch no longer exists) and keep the assertion that the door lists three rooms.
- **Files:** `src/data/survivalWaves.js`, `src/systems/swarmArena.js`, `src/systems/survivalArena.js`, `src/ui/survivalHud.js`, `src/data/combatLabSetups.js`, `test/swarm-first-run-1.test.mjs`. **Lane:** screens
- **Done means on:** `git grep -n -E "ceres_belt|tethys_hub"` in the Swarm files above finds only Adventure sector ids. Swarm rounds on the ordinary route are unchanged for the three rooms.
- **Check:** node --test on tests naming these ids (git grep -l -E "ceres_belt|tethys_hub" -- test) through own-tree; `npm run -s check:sim:quick` twice, same hash. Never a game boot.
- **Budget:** 50 minutes. **Wave:** 2. **Risk:** 2 (tier 3 if a replay moves: write the hash and stop).
