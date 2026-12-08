# fh2-feel-environment-delete-law-only-rooms-door: The Swarm door offers three rooms and no hidden switch

- **Player gets:** The Swarm door offers exactly the three rooms that are finished: the Foundry, Lagrange Rift and Cryo Graveyard. No star-gated room with a law and no set, no hidden developer switch that opens more.
- **Feel / skill / environment:** Feel: three rooms you could name from one screenshot, each with its own law. Skill: the room journey is the same three places the player has mastered. Environment: a half-built idea is finished or cut (R26); these are cut.
- **Design call:**
  - Advisor call 1 (rooms): "Three rooms. The four law-only rooms and SF_SWARM_DOOR_ALL_ROOMS are deleted." The 12-08 ruling lists both as sanctioned removals, so a reviewer must not fail them as removing something a player could see.
  - The four rooms are Cinder Sluice, Storm Lattice, Asteroid Mill and The Hive. Ceres Belt and Tethys Exchange sit behind `SF_SWARM_DOOR_ALL_ROOMS` (`crucible.js:502-507`, `CRUCIBLE_DOOR_EXCLUDED_ARENAS`); the switch and the exclusion go.
  - This job is the door only: the door rows, the launch list and the art entries for the six ids. The door list is derived from one array (`SPACE_LEVEL_ARENA_IDS` plus the Foundry id), not retyped. Data and system deletes are the next job; render sets the one after.
- **Build:**
  1. `git grep` the six ids and `SF_SWARM_DOOR_ALL_ROOMS` in src/ui and test; list keep and delete in the report before editing.
  2. Delete `CRUCIBLE_DOOR_EXCLUDED_ARENAS`, `crucibleDoorExcluded`, the global flag read and the six rows in `crucibleLaunch.js` and `swarmArenaArt.js`.
  3. Rewrite `test/swarm-first-run-1.test.mjs` to assert the door lists exactly three rooms ("three rooms replace the room row" in the message).
- **Files:** `src/ui/screens/crucible.js`, `src/ui/crucibleLaunch.js`, `src/ui/swarmArenaArt.js`, `test/swarm-first-run-1.test.mjs`. Read only: `src/data/swarmSpaceLevels.js`, `src/data/swarmArenaLayout.js`. **Lane:** screens
- **Deletes:** `SF_SWARM_DOOR_ALL_ROOMS`, `CRUCIBLE_DOOR_EXCLUDED_ARENAS` and the six door rows.
- **Done means on:** The Swarm door shows three rooms on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/swarm-first-run-1.test.mjs (git grep -l crucibleDoor -- test); node --check on edited files. Never a game boot.
- **Budget:** 50 minutes. **Seat:** deepseek
- **Depends on:** fh2-feel-environment-switches-closeout
- **Wave:** 2
