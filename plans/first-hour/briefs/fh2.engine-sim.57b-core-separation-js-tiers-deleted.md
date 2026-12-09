# fh2-engine-sim-57b: A pack keeps its distance inside the core, and the JS separation tiers are gone

- **Player gets:** A pack flows around you and around itself without clumping or stacking.
- **Feel / skill / environment:** Feel: a flock with intent, not a pile. Skill: a skilled player can herd and split a pack because separation is consistent and legible. Environment: every Swarm round and Adventure patrol.
- **Design call:**
  - Second half of the old job 57. `cc_separate()` runs every step: for every ship row, one pass over its already-written friendly neighbours (job 57a) adds the separation term into that row's `sep_x, sep_z` columns (inverse-square falloff inside `separation_radius` = hull radius x 2.2, clamped to the row's max accel). No allocation, ascending id order. JS reads `sep_x, sep_z` where the friendly-separation tiers were.
  - Delete in this change: the JS per-ship neighbour scans, the friendly-separation tier code and the sensor helpers they used (the call sites left in 57a, now the helpers).
  - Gate: at `bench-sim-fight --crowd=40` (job 22b) the AI perception and separation rows are under 0.8 ms combined, HEAD against after.
  - Replay-moving ("plays the same"); record into `--dir=.devshots/lock/fh2-engine-sim-57b`.
  - Serial Rust chain: only one job writes engine/crowd-core at a time, in this order: 52 -> 54 -> 57a -> 57b -> 58a -> 58b. The last Build step is: update to the tip of master, rebuild the wasm from that tip (`cargo build --target wasm32-unknown-unknown --release`) and commit that binary; never carry a wasm built on a branch.
- **Build:**
1. Rust `cc_separate` and its tests (two ships spawned on one point separate along a deterministic axis; ascending id order).
2. JS reads the columns; delete the JS tiers and helpers.
3. Test lines in test/core-neighbours.test.mjs for separation.
4. Last step: update to the tip of master, rebuild and commit the wasm from that tip.
- **Files:** engine/crowd-core/src/lib.rs, engine/crowd-core/src/tests.rs, src/core/crowdCore/crowd_core.wasm, src/core/crowdCore/loader.js, src/ai/core/brain.js, src/ai/perception.js, test/core-neighbours.test.mjs. **Lane:** sim
- **Deletes:** the JS per-ship neighbour scans, the friendly-separation tier code and the sensor helpers they used.
- **Done means on:** Always; the only separation path.
- **Check:** cargo test; node --test test/core-neighbours.test.mjs plus the ai-core tests via own-tree; node scripts/engine/behaviour-lock.mjs check (private folder); the crowd=40 rows above.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-57a
- **Wave:** 3
