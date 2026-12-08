# fh2-content-first-hour-sluice-run-episode: Episode two, the Cinder Sluice run

- **Player gets:** A second chosen fight, bigger and harder: a convoy of raiders working upstream through the Cinder Sluice's current at Ceres, with a champion at the head. The current pushes everything, you included.
- **Feel / skill / environment:** Feel: a river fight, the world itself moving. Skill: the harder version is the one where you stand downstream and let the current carry your throws and their hulls into each other; a new pilot just guns them. Environment: the sluice cone current (warning, surge, calm) is the weapon, and its effect on every body is plain from the physics.
- **Design call:** Advisor call 2 ("Adventure episodes are composed fights at world places"), with the Swarm law-only room idea moved out of Swarm: the Cinder Sluice site stays an Adventure place (`CINDER_SLUICE_SITE_ID`, `sector_ceres_belt`, law `current`). Machinery fact, read from `src/systems/environmentalMachinery.js` now: the Cinder current runs `_updateCinder` on every tick while `state.mode === 'flight'` and `currentSectorId === sector_ceres_belt` (`inCeres`), so it is already live whenever the ring is reachable; the ring arms nothing and this job adds no machinery code. One row: `episode_sluice_run`, `requires: ['episode_yard_raid']`. Cast through `composeEncounter`: group A `burst` x3, group B `reach` x2 (rim snipers), formation `line` ordered upstream, champion one `seize` hull with a named affix, nameplate "Sluice Warden". 6 hulls. Pay 2,200 cr. Kiln line on entry: "The river keeps the change. Make it keep them." Rows and one gate; no new mechanic.
- **Build:**
  1. Add the `episode_sluice_run` row to `src/data/adventureEpisodes.js` (the runner already honours `requires`).
  2. Offer it in the second tier of starter rows in `starterJobs.js`.
  3. Test: gated until the yard raid is cleared; cast matches the recipe; clear emits `episode:cleared` once; the ring site is the Cinder site in `sector_ceres_belt`.
- **Files:** `src/data/adventureEpisodes.js`, `src/data/starterJobs.js`, `test/adventure-episode-sluice-run.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** a new Adventure save, after the yard raid, on the ordinary route.
- **Check:** `node --test test/adventure-episode-sluice-run.test.mjs test/adventure-episodes.test.mjs`; `npm run -s check:sim`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-yard-raid-round
- **Wave:** 3
