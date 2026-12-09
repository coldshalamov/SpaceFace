# fh2-engine-sim-58a: Enemy steering runs inside the core: goals in, a chosen direction out

- **Player gets:** Sixty ships choose their heading around rocks, walls, thrown bodies and each other at a fraction of today's cost.
- **Feel / skill / environment:** Feel: enemies that never wedge on a rock. Skill: dodging and baiting work the same on every machine because steering is one deterministic function. Environment: the factory hall's walls and boxes, asteroid fields, Swarm arenas.
- **Design call:**
  - TARGET.md section 2 and 5 step 3: steering moves to the core, decisions stay JS. Split of the old job 58 (the critic: a 16-slot context-steering port, danger sweeps, the motor and fixtures cannot fit one job): 58a is goals, interest, danger, mask and the chosen direction with parity fixtures; 58b is the motor and the removal of runtime calls.
  - Ports `src/ai/core/steer.js` ("pure math on caller-owned Float32Arrays - no allocation, no state, no randomness"). Float32 columns, `+ - * / sqrt` only; the 16 slot directions are a constant table, so no trig runs in the step.
  - Goal columns on each ship row: `goal_kind u8`, `goal_x, goal_z, goal_weight f32`, `face_x, face_z f32`, `cruise f32`, `fast u8`, `boost u8`, written by `brain.js` at the row's think slot only. Output columns: `steer_dir_x, steer_dir_z, steer_slot u8`.
  - `cc_steer_dir()` every step in ascending id order: builds each row's 16-slot interest map from goal columns and the neighbour record (57a, 57b), builds danger from rocks and walls in the grid (the swept-circle test of `steer.js`), the player hull and thrown bodies, masks directions more dangerous than the safest plus slack, picks the best survivor with sub-slot interpolation. Static obstacles (hall walls, boxes) use the same grid with the `solid` family flag and the authored wall list loaded once at room load, which keeps job 20's "Enemies still go around the factory walls and boxes".
  - The JS `steer.js` and `motor.js` remain in this job as the oracle for the parity test only; this job adds no runtime caller of the Rust direction yet (58b switches the callers), so this job is replay-exact.
  - Serial Rust chain: only one job writes engine/crowd-core at a time, in this order: 52 -> 54 -> 57a -> 57b -> 58a -> 58b. The last Build step is: update to the tip of master, rebuild the wasm from that tip (`cargo build --target wasm32-unknown-unknown --release`) and commit that binary; never carry a wasm built on a branch.
- **Build:**
1. Goal and output columns; Rust `cc_steer_dir` with the slot table, interest, danger, mask and pick.
2. Rust tests against fixtures exported from the JS `steer.js` (10 scenes: open space, rock ahead, wall corridor, two ships head on, thrown body, player hull, boost and brake).
3. Test (test/core-steer-parity.test.mjs, new): the 10 fixtures give an identical chosen slot and direction within 1e-6 of the JS oracle; steering touches every row every step; no ship picks a direction whose swept circle enters a rock inside the look-ahead.
4. Last step: update to the tip of master, rebuild and commit the wasm from that tip.
- **Files:** engine/crowd-core/src/lib.rs, engine/crowd-core/src/tests.rs, src/core/crowdCore/crowd_core.wasm, src/core/crowdCore/loader.js, test/core-steer-parity.test.mjs (new). **Lane:** sim
- **Deletes:** nothing yet (58b removes the runtime calls, 59 deletes the files).
- **Done means on:** Reached on the ordinary route in 58b; this job is the proven twin.
- **Check:** cargo test; node --test test/core-steer-parity.test.mjs via own-tree; npm run -s check:sim exact.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-57b, fh2-engine-sim-20
- **Wave:** 3
