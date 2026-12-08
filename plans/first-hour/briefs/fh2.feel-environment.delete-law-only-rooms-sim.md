# fh2-feel-environment-delete-law-only-rooms-sim: The four law-only rooms leave the Swarm data tables

- **Player gets:** No visible change in the three real rooms; the four unfinished rooms and their star gates no longer exist as Swarm places.
- **Feel / skill / environment:** Feel: unchanged; the cut removes things that never reached a player. Skill: n/a. Environment: three rooms with their own law; the dead four stop costing load, tests and attention.
- **Design call:**
  - Advisor call 1 (rooms) and the 12-08 sanctioned-removals list. Replays must stay exact: the rooms are not in them; if one moves, restore.
  - Adventure safety: the Adventure files in Read only (`adventureArenaSites`, `sectorActivityPockets`, `worldSiteManifests`, `broodShortcutPlant`) also name some of these ids. Anything Adventure places or reads stays; only Swarm wiring goes (ladder entries, circuit registration, Swarm boss identity rows, Swarm events and floor tables, combat-lab Swarm setups). The Storm checks in `survivalArena.js` (~2963-3151) go with the Storm room.
  - Overlap to flag: `arenaBossIdentities.js` is also edited by `fh2-feel-swarm-curve-23-space-boss-tricks`; whichever lands second rebases on the other. This job removes the four rows (cinder_sluice, storm_lattice, asteroid_mill, the_hive; ceres_belt and tethys_hub rows too if no Swarm path reaches them).
  - This job is the data half only (the files under `src/data`). The system half (arena systems, circuit registration, Storm checks in `survivalArena.js`, `traffic.js`) is `fh2-feel-environment-delete-law-only-rooms-systems`, which runs after this so each fits one builder and one revert. It depends only on the door job (a data row must not be removed while the door still lists the room). It names no totem-director dependency: none of its files is touched by that job.
- **Build:**
  1. First step, before any edit: `git grep -n -E "cinder_sluice|storm_lattice|asteroid_mill|the_hive|ceres_belt|tethys_hub" -- src test scripts` and list every importer in the report, marking each keep (Adventure reads it) or delete (Swarm only).
  2. Delete the Swarm rows in the data files below; delete tests that only pinned deleted rooms.
  3. `node --check` every edited file, the focused tests that name the ids, and `check:sim` exact; if it moves, restore the one row that moved it and report.
- **Files:** `src/data/arenaBossIdentities.js`, `src/data/swarmLadder.js`, `src/data/swarmArenaMass.js`, `src/data/survivalWaves.js`, `src/data/swarmEvents.js`, `src/data/swarmFloor.js`, `src/data/swarmJuice.js`, `src/data/swarmOpticArenas.js`, `src/data/combatLabSetups.js`, `src/data/environmentalMachinery.js`, `src/data/repReasons.js`. Read only: `src/data/adventureArenaSites.js`, `src/systems/adventureArenaSites.js`, `src/data/sectorActivityPockets.js`, `src/data/worldSiteManifests.js`, `src/systems/plants/broodShortcutPlant.js`, `plans/first-hour/catalog/built-but-off.md`. **Lane:** sim
- **Deletes:** The four law-only rooms' Swarm data rows and boss rows.
- **Done means on:** The Swarm data tables describe three rooms; no data row for the four remains on the Swarm route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test on the tests naming these ids (git grep -l -E "cinder_sluice|storm_lattice|asteroid_mill|the_hive" -- test); npm run -s check:sim exact. Never a game boot.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-feel-environment-delete-law-only-rooms-door, fh2-feel-swarm-curve-30, fh2-feel-swarm-curve-32b, fh2-feel-swarm-curve-35, fh2-feel-environment-machine-kill-word
- **Wave:** 4
