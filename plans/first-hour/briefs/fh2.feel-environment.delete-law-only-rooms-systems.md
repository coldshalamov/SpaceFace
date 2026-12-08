# fh2-feel-environment-delete-law-only-rooms-systems: The four law-only rooms leave the Swarm systems

- **Player gets:** No visible change in the three real rooms; the four unfinished rooms' arena systems no longer load or run.
- **Feel / skill / environment:** Feel: unchanged. Skill: n/a. Environment: three rooms with their own law; the dead four stop costing load and attention.
- **Design call:**
  - Advisor call 1 (rooms) and the 12-08 sanctioned-removals list. Replays stay exact: the four rooms are in none of them.
  - System half only (the data half is `fh2-feel-environment-delete-law-only-rooms-sim`, which lands first). Adventure keeps anything it places or reads (`adventureArenaSites`, `sectorActivityPockets`, `worldSiteManifests`, `broodShortcutPlant`); only Swarm wiring goes. The Storm checks in `survivalArena.js` (about 2963-3151) go with the Storm room.
  - Single writer: this job edits `survivalArena.js` after `fh2-feel-environment-foundry-machines-catch-throws` and the totem close-out, and before the crane, so the file has one writer at a time.
- **Build:**
  1. First step, before any edit: `git grep -n -E "cinder_sluice|storm_lattice|asteroid_mill|the_hive|cinderSluiceArena|stormLatticeArena|asteroidMillArena|theHiveArena" -- src test scripts` and list every importer in the report, marked keep (Adventure imports it) or delete.
  2. Delete the Swarm registration in `survivalCircuit.js`, the Storm checks in `survivalArena.js`, the Swarm uses in `traffic.js`, and each of the four arena systems where nothing outside Swarm imports it; delete tests that only pinned deleted rooms.
  3. `node --check` every edited file, the focused tests, and `check:sim` exact. If it moves, restore the one deletion that moved it and report.
- **Files:** `src/systems/survivalCircuit.js`, `src/systems/survivalArena.js`, `src/systems/cinderSluiceArena.js`, `src/systems/stormLatticeArena.js`, `src/systems/asteroidMillArena.js`, `src/systems/theHiveArena.js`, `src/systems/traffic.js`. Read only: `src/data/adventureArenaSites.js`, `src/systems/adventureArenaSites.js`, `src/data/sectorActivityPockets.js`, `src/data/worldSiteManifests.js`, `src/systems/plants/broodShortcutPlant.js`. **Lane:** sim
- **Deletes:** The four rooms' Swarm arena systems, circuit registration and Storm checks.
- **Done means on:** The game builds and plays with three Swarm rooms; nothing on the Swarm route names the four. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test on the tests naming these ids (git grep -l -E "cinder_sluice|storm_lattice|asteroid_mill|the_hive" -- test); npm run -s check:sim exact. Never a game boot.
- **Budget:** 70 minutes. **Seat:** deepseek
- **Depends on:** fh2-feel-environment-delete-law-only-rooms-sim, fh2-feel-environment-switches-closeout, fh2-feel-environment-foundry-machines-catch-throws
- **Wave:** 4
