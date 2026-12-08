# fh2-engine-sim-44: The replays are recorded with the factory floor and the totems on, before the bolt chain moves them

- **Player gets:** Nothing visible; every later "plays the same" check compares against the game as it ships, with downward gravity in the Foundry and the hazard totems standing.
- **Feel / skill / environment:** Feel: the checks match what the player flies. Skill: none. Environment: the Foundry floor law and the totems are part of the base the whole chain measures against.
- **Design call:**
  - At HEAD `floorGravity` is already flipped (a229b798832) and the totem switch-on is in flight (fh2-feel-environment-totems-on, floor-law-always-on, totem-floor-proof); each moves the 14 Swarm replays. If the projectile chain (11-14c) and the AI chain (17-28b) re-record on a base that still moves, nobody can tell which job moved which hash. This job waits for those three, then records every behaviour-lock replay and the check:sim golden once (private dir first; copied into design/program/engine/replays in the commit after checking `git log -1 -- design/program/engine/replays` has not moved) and says which replays moved and that the cause is the floor and the totems.
  - It also records the counter rows of job 10 on that base when job 10 exists, so the budget file starts from the shipped game.
- **Build:**
1. Verify the three environment jobs landed (`git log --oneline -3 -- src/data/hazardTotems.js src/core/simCoreFlags.js`).
2. Record behaviour-lock into `.devshots/lock/fh2-engine-sim-44`, commit the changed expected files by path, update the check:sim golden if it moved.
- **Files:** design/program/engine/replays (the changed expected files); the check:sim golden file if it reports a move (named in the report). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** The recorded base equals the shipped game. No flag, no default-off switch.
- **Check:** node scripts/engine/behaviour-lock.mjs check (exact after the record); npm run -s check:sim.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-totems-on, fh2-feel-environment-floor-law-always-on, fh2-feel-environment-totem-floor-proof, fh2-feel-swarm-curve-38
- **Wave:** 1
