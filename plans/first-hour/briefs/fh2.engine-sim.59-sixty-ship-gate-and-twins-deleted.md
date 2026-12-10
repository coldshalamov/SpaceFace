# fh2-engine-sim-59: Sixty ships hold a gate that can fail, and the JS twins of the motor are gone

- **Player gets:** The worst fight the game is designed for (about 60 ships, 300 rocks, 2,000 bolts) keeps the simulation inside its frame budget on the owner's laptop, with no stall and no slow-motion, and a later change that breaks that stops at a check.
- **Feel / skill / environment:** Feel: the biggest moment of the run plays at full speed. Skill: god-build chains are not throttled by the engine. Environment: every arena; this is the number that makes the Swarm curve's top end playable.
- **Design call:**
  - ENGINE_PLAN.md:25-34 states "simulation <= 4 ms/step" at ~60 ships, ~300 rocks, ~2,000 bullets. That number is not reachable as a whole-step gate: Rapier's own step is about 3.0 ms of the 5.0 ms physics at swarm12 and the T4 mean is 17.8 to 20.3 ms. So the gate is split into rows that can each fail:
    1. Counter rows (exit code): entity-list walks per tick, ships stepped, neighbour queries per tick, allocation per tick, all in budget.json for `--crowd=60`; any counter over its recorded value fails the check.
    2. A ratcheted mean (exit code): `meanTickMs` for `--crowd=60` on the T4 starts at the post-chain measurement plus 10% and is tightened (never loosened) by each later job that moves it; the stated target is 16.7 ms mean and 33 ms p99 on the T4. The comparator fails if the recorded T4 number exceeds the ratchet; on the owner's PC it prints advisory only.
    3. Rust-core-only row (exit code): `core.step` ms at `--crowd=60`, the number the core alone can hit; the 4.0 ms target applies to this row, with the same ratchet rule.
  - Add `--crowd=60` (job 22b's `--crowd=N` goes through the real `materializeWaveBatch`) to `design/program/engine/budget.json` with the three rows above.
  - Delete the JS twins: `src/ai/core/steer.js`, `src/ai/core/motor.js`, the JS neighbour code left by job 57b, and the parity tests that held them as an oracle (replace their fixtures by the Rust fixtures in tests.rs). Delete `src/core/spatialHash.js` if `node scripts/engine/inventory.mjs` shows zero importers (the F2-GRID chain in the converge queue owns the rest).
  - Named list instead of a conditional delete: after job 39, `git grep -n -E "SF_PHYS_CORE|coreFreeFlight|freeFlightKind"` must return only the files named here; delete the remainder at job start from this list and say which were already gone: src/core/crowdCore/coreFreeFlight.js (and its import in src/core/physics.js), design/program/engine/INVARIANTS.md lines that name `SF_PHYS_CORE` (reword to the deleted state), and the `SF_PHYS_CORE` env read wherever `git grep` finds it in src, scripts or test. Nothing remains conditional.
- **Build:**
1. Bench rows and budget.json entries for `--crowd=60`: counters, the ratcheted `meanTickMs` and the `core.step` row; comparator rule that a ratchet may only tighten.
2. Delete the JS twins and re-point their tests.
3. Delete the named scaffolding list.
4. `inventory.mjs` run: zero importers of every deleted file.
- **Files:** scripts/bench-sim-fight.mjs, scripts/engine/budget-check.mjs, test/budget-check.test.mjs, design/program/engine/budget.json, design/program/engine/INVARIANTS.md, src/core/crowdCore/coreFreeFlight.js, src/core/physics.js, src/ai/core/steer.js, src/ai/core/motor.js, src/ai/perception.js, src/core/spatialHash.js, test/core-steer-parity.test.mjs, scripts/engine/inventory.mjs. **Lane:** sim
- **Deletes:** steer.js, motor.js, the JS neighbour code and (if unreferenced) spatialHash.js.
- **Done means on:** Always; the core is the only motor.
- **Check:** node --test test/budget-check.test.mjs test/core-steer-parity.test.mjs; node scripts/engine/budget-check.mjs; npm run -s check:sim (deterministic run-to-run); the one number on the T4 through game-lock: `bench-sim-fight --crowd=60 --profile`, recorded into the ratchet.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-58b, fh2-engine-sim-54, fh2-engine-sim-56b, fh2-engine-sim-51
- **Wave:** 3

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Keep only the 60-ship gate row in budget.json and the bench gate. The JS twins of the motor do not exist if the motor stays JS (twin-deletion clause removed).
- **Depends on (current):** fh2-engine-sim-22b

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock) --crowd=60`
- Before number (source): Crowd step at 60 ships after 22b.
- Target: Gate row exists and can fail; at most 3 ms.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 60 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
