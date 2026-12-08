# fh2-feel-swarm-curve-38: The hand is identical run to run, and the Swarm goldens are re-recorded once

- **Rebased on b5d7be239e3:** b5d7be239e3 already re-recorded four Swarm goldens once for the ranked draft (design/program/engine/replays: swarm-chain, swarm-r1, swarm-restart, swarm-tether-throw); check git log -1 -- design/program/engine/replays against that commit, not against an older recording. This job still copies the goldens that jobs 01b to 19 move after it, and adds the 30-round determinism test.
- **Player gets:** Nothing visible; the same seed always deals the same hands, so a recorded run replays exactly.
- **Feel / skill / environment:** Feel: a build you chose behaves the same every time. Skill: reproducible runs make skill measurable. Environment: n/a.
- **Design call:**
  - Rule for the whole area: jobs 01b, 02, 03, 04, 06 and 19 run check:sim and the behaviour lock only through own-tree and record into private folders. This job alone copies the final .expected.json files into design/program/engine/replays, after checking git log -1 -- design/program/engine/replays has not moved since the recording.
  - Add a 30-round determinism test: a full scripted run on a fixed seed deals every hand from state.rng only, and two runs deal identical hands, identical banked picks and the same final primitives.
- **Build:**
1. Write test/swarm-hand-determinism.test.mjs (30 rounds, two runs, deep-equal).
2. Re-record the lock goldens that moved (private dir first), copy them, run check:sim and the lock.
- **Files:** test/swarm-hand-determinism.test.mjs, design/program/engine/replays. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Always on. Replays and goldens match the ranked hand.
- **Check:** node --test test/swarm-hand-determinism.test.mjs; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-19
- **Wave:** 1
