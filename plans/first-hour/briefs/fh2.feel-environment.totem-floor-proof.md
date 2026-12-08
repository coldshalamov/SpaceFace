# fh2-feel-environment-totem-floor-proof: The Arc Coil still tows right on the Foundry floor

- **Player gets:** Nothing new to see yet. This is the proof the board names as the gate for switching totems on: a coil you tow across the Foundry floor still drags the way it did, and a coil you let go of skids and rests like the heavy steel drum it is.
- **Feel / skill / environment:** Feel: a 62 t drum has weight on the rope, and when you drop it, it slides and stops like steel on steel. Skill: a pilot who learns that a released coil keeps going can park it where the pack will pour through. Environment: the coil is real mass under the same floor law as every rock, so it is a physics object first and a power second.
- **Design call:**
  - Advisor call 1, "Before the 10:00 cut": totems flip only after a towed-coil-under-floor-law replay runs twice identically. This job is that replay, nothing else. It writes a test and changes no game code unless the test finds a bug.
  - The totem body is `type: 'prop'` (`hazardTotemSpawnSpec`, `src/systems/hazardTotems.js:122`) and `prop` is in `FLOOR_LAW_LOOSE_TYPES`, so under the floor law it falls, skids at floorFriction x bodyFriction (0.30) and rests. The test pins exactly that, plus the tow facts the existing tests already pin without the floor law.
  - The test runs the real sim step headless with the floor law and the totem switch forced on through the test harness override. It never edits the committed default of either switch (the lead flips the floor law; the next job flips totems).
- **Build:**
  1. Read `test/hazard-tow-1.test.mjs` and `test/floor-gravity-1.test.mjs` and reuse their harness (the 108 s real-runtime tow stays in hazard-tow-1; this test is shorter, 20 simulated seconds).
  2. Test A, rest: spawn the Foundry hall with the floor law on, shove the coil and the brazier (each in turn) at 600 WU/s with no rope; assert it slides, loses speed monotonically, and rests inside 6 s at the floor-contact height (no sinking, no jitter above 0.5 WU after rest).
  3. Test B, tow: latch the coil with the player rope on the same seed and tow five legs. Assert the player mean speed with the coil on the line is within the documented -13 percent (`ARC_COIL` comment: 155 to 135 WU/s), tolerance 6 points, and that the coil is never under the floor or above hover height.
  4. Test C, determinism: run test B twice in one process with the same seed and assert the position digest of the coil and the ship every 60 ticks is identical, then assert the same digest from a second fresh world. Name it "towed coil under floor law replays identically".
  5. Test D, effect: with a Wasp pack inside the charged reach (280 WU), assert one discharge strikes every hostile in reach (cap 6) and that a body knocked by the shove still obeys the floor law (does not leave the floor plane).
  6. If an assertion fails, the failure is the finding: fix it in the smallest place in `src/systems/hazardTotems.js` and report the line; do not loosen the test.
- **Files:** `test/hazard-totem-floor-law.test.mjs` (new). Read only: `src/systems/hazardTotems.js`, `src/data/hazardTotems.js`, `src/data/arenaFloorLaw.js`, `src/core/simCoreFlags.js`, `test/hazard-tow-1.test.mjs`, `test/floor-gravity-1.test.mjs`. **Lane:** sim
- **Deletes:** Nothing. It adds the guard that lets the flip happen.
- **Done means on:** Not a player route by itself. It is the gate for job fh2-feel-environment-totems-on, which puts the coil in round 1. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node scripts/test-kit/own-tree.mjs --own=test/hazard-totem-floor-law.test.mjs -- node --test test/hazard-totem-floor-law.test.mjs test/hazard-tow-1.test.mjs test/floor-gravity-1.test.mjs. No check:sim move is expected (test only). Never a game boot.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0
