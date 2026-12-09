# fh2-engine-sim-58b: The ship motor runs inside the core and every enemy steers through it

- **Player gets:** Sixty ships steer around rocks, walls, thrown bodies and each other at a fraction of today's cost; the fight keeps its shape (flanking, dodging, wing formations) and holds 60 fps in the worst room.
- **Feel / skill / environment:** Feel: enemies move with weight. Skill: unchanged, deterministic. Environment: factory hall, asteroid fields, Swarm arenas.
- **Design call:**
  - Port `src/ai/core/motor.js` (`writeCoreMotor`: slew, turn-before-burn, brake limits, one writer) into `cc_steer` after 58a's direction: it writes `ctl_thrust, ctl_turn, ctl_strafe, ctl_boost` columns.
  - JS applies: the `aiPorts` slot after flight (job 1365 critic fix 1; steering runs every step, critic fix 2) copies the control columns into the craft control record through column views: one writer per field, no per-ship object. `brain.js` stops calling `steer.js` and `motor.js`; remove every runtime call of both from `src/` (`git grep -n "ai/core/steer\|ai/core/motor" -- src` returns only the files themselves).
  - Replay-moving ("plays the same"): flight paths match within Float32 rounding of the JS twin; judged by run-to-run determinism and the crowd gate of job 59. Record into `--dir=.devshots/lock/fh2-engine-sim-58b`.
  - Serial Rust chain: only one job writes engine/crowd-core at a time, in this order: 52 -> 54 -> 57a -> 57b -> 58a -> 58b. The last Build step is: update to the tip of master, rebuild the wasm from that tip (`cargo build --target wasm32-unknown-unknown --release`) and commit that binary; never carry a wasm built on a branch.
- **Build:**
1. Rust motor with fixtures from `motor.js` (brake, turn-before-burn, slew) in tests.rs.
2. aiPorts applies the control columns; brain.js removes the runtime calls.
3. Test lines in test/core-steer-parity.test.mjs: control outputs within 1e-6 of the JS motor oracle on the 10 fixtures.
4. Last step: update to the tip of master, rebuild and commit the wasm from that tip.
- **Files:** engine/crowd-core/src/lib.rs, engine/crowd-core/src/tests.rs, src/core/crowdCore/crowd_core.wasm, src/core/crowdCore/loader.js, src/ai/core/brain.js, src/systems/aiPorts.js, test/core-steer-parity.test.mjs. **Lane:** sim
- **Deletes:** every runtime call of the JS steering and motor (the files go in job 59, where the parity oracle is replaced by Rust fixtures).
- **Done means on:** Always; every enemy steers through the core.
- **Check:** cargo test; node --test test/core-steer-parity.test.mjs plus ai-core tests via own-tree; node scripts/engine/behaviour-lock.mjs check (private folder); `--crowd=40` AI rows.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-58a
- **Wave:** 3
