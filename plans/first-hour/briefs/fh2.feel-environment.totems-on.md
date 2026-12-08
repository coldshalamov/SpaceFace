# fh2-feel-environment-totems-on: A coil and a brazier stand in the Foundry from the first frame

- **Player gets:** An Arc Coil stands just screen-left of your ship in Swarm round 1, crackling. Rope it, drag it through the Wasps, and every hull in 280 WU is struck. A Fire Brazier burns on the west wing floor and paints a scorching wake on whatever it is dragged through.
- **Feel / skill / environment:** Feel: a loud, slightly dangerous machine in the first frame, the "wherever it goes behind me is mayhem" idea (owner, 11-30). Skill: a new pilot shoots, a better one ropes the coil and tows it, the best one parks it in a doorway and lets the pack run through. Environment: the coil is the Foundry's own capacitor, so the room hands you the weapon and you author the event.
- **Design call:**
  - Advisor call 1 (before the 10:00 cut): "Totems are flipped only after a towed-coil-under-floor-law replay runs twice identically." This job depends on that test, and it lands after the lead's floor-law flip, which is committed (`a229b798832`; `floorGravity: true` at `simCoreFlags.js:153` at HEAD: run `git show HEAD:src/core/simCoreFlags.js` first and stop if it reads false). The sim lane order is pin, flight commit, floor law (`a229b798832`), slice, then this; it is written as the Depends on line, not left as prose. The flip is Swarm and boss only: totems must not touch Adventure.
  - Flip only: `HAZARD_TOTEMS_DEFAULT_ON` becomes `true` in `src/data/hazardTotems.js:21`. Do not edit the spot table, the tuning or the director. The 14 Swarm and boss replays move (spawn, rng, ids): re-record them in the same change. The 3 Adventure replays and `test/47a.telemetry.save-v27.expected.json` (the 47-A death-retry golden; advisor call 2 moves it only with onboarding, after the show) must not move. If any of them moves, revert the flip and report: the totem spawn leaked into Adventure.
  - The switch, its settings key and its env override are deleted in job fh2-feel-environment-switches-closeout (wave 1), after the lead has judged this in the 08:00 play. A one-line revert is the rollback before 10:00, with a kill time: if the 14 re-recorded Swarm and boss replays are not committed with `check:sim` exact by 06:30, set the constant back to `false`, leave the replays at HEAD, and report; totems then land in wave 1 with everything else.
  - Foundry spots stay as authored (`FOUNDRY_HAZARD_SPOTS`: arc_start 180,320; arc_wing_west and east at +-1525,-60; fire_wing_west at -1365,-60).
- **Build:**
  1. Set the constant to `true` and update the comment above it to say the feature ships on.
  2. Remove `HAZARD_TOTEMS_DEFAULT_ON` from `test/fixtures/off-switch-baseline.json` if `test/no-new-off-switches.test.mjs` requires it once the constant is true (the guard only shrinks).
  3. Record the behaviour lock in a private folder: `node scripts/fleet/game-lock.mjs run -- node scripts/engine/behaviour-lock.mjs record --jobs=2 --dir=.devshots/lock/totems-on`. List every replay that moves. Swarm and boss replays move; adventure replays stay exact.
  4. If any Adventure replay or the 47-A golden moved in step 3, revert the constant now and stop.
  5. After checking `git log -1 -- design/program/engine/replays` has not moved since recording, copy the moved `.expected.json` files into `design/program/engine/replays` and re-record the `check:sim` golden in the same commit, saying so in the message.
- **Files:** `src/data/hazardTotems.js`, `test/fixtures/off-switch-baseline.json`, `design/program/engine/replays`. Read only: `test/47a.telemetry.save-v27.expected.json` (must not change), `src/systems/hazardTotems.js`, `src/systems/survivalArena.js`. **Lane:** sim
- **Deletes:** Nothing yet (the switch goes in the closeout job).
- **Done means on:** Every Swarm run in the Foundry spawns the coil and brazier at the authored spots; a player meets the coil in the first frame without any setting. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/hazard-tow-1.test.mjs test/hazard-totem-hum.test.mjs test/hazard-totem-floor-law.test.mjs test/no-new-off-switches.test.mjs; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check (swarm and boss replays re-recorded, adventure exact). Never a game boot.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-totem-floor-proof
- **Wave:** 0
