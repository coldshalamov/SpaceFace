# fh2-engine-sim-57a: Ships find their neighbours through the core, a slice of rows per tick

- **Player gets:** A pack of forty or sixty enemies reads its surroundings every tick without a scan stall.
- **Feel / skill / environment:** Feel: a crowd that notices its neighbours at the same steady beat as it thinks. Skill: unchanged. Environment: every Swarm round and Adventure patrol.
- **Design call:**
  - TARGET.md section 2: "Ships / AI: steering motor, separation, time-sliced perception queries (core); AI decisions, doctrine, squads, barks (JS)". Split of the old job 57 (the critic: two never-ported algorithms plus deletes do not fit 90 minutes): 57a is the perception record and its reader; 57b is separation and the deletion of the JS tiers.
  - Rust, f32/f64 exactly as the JS twin does it (`+ - * / sqrt` port bit for bit; transcendentals only through the detMath port): `cc_perceive(slot_phase, period)` for every ship row whose `ai_slot % period == slot_phase` (the think slot of job 23, the same `tick % period` job 50 uses) writes a fixed-size neighbour record: K = 8 nearest friendly, 4 nearest hostile, 6 nearest danger rocks within the look-ahead, each with distance, bearing and relative velocity, using `cc_query_nearest_k`. Order rule: quote job 52's order contract (rows enter in ascending entity id, stable counting sort, queries return ids merged by id); this job does not restate or change it. Cost per tick is rows/period queries.
  - JS side: `src/ai/core/brain.js` reads the neighbour record columns instead of calling its scan helpers (`sensorBatch`). A row's record is at most `period - 1` ticks old, the staleness the think cadence already has; an off-slot interrupt perceives that tick (job 50's rule).
  - Replay-moving ("plays the same"): perception reads core rows. Deterministic run-to-run, no crash, digests close; record into `--dir=.devshots/lock/fh2-engine-sim-57a`, the lead re-records.
  - Serial Rust chain: only one job writes engine/crowd-core at a time, in this order: 52 -> 54 -> 57a -> 57b -> 58a -> 58b. The last Build step is: update to the tip of master, rebuild the wasm from that tip (`cargo build --target wasm32-unknown-unknown --release`) and commit that binary; never carry a wasm built on a branch.
- **Build:**
1. Rust neighbour record columns and `cc_perceive`; Rust tests against a brute-force reference on 60 ships.
2. JS reader in brain.js replacing the scan helpers' calls.
3. Test (test/core-neighbours.test.mjs, new): 60 ships on a ring give the K-nearest lists equal to brute force, tie-break by lower id; the perceive pass touches at most ceil(rows/6) rows per tick.
4. Last step: update to the tip of master, rebuild and commit the wasm from that tip.
- **Files:** engine/crowd-core/src/lib.rs, engine/crowd-core/src/tests.rs, src/core/crowdCore/crowd_core.wasm, src/core/crowdCore/loader.js, src/ai/core/brain.js, test/core-neighbours.test.mjs (new). **Lane:** sim
- **Deletes:** the call sites of the JS neighbour scans in brain.js (the helper code itself goes in 57b).
- **Done means on:** Always; the only neighbour source.
- **Check:** cargo test; node --test test/core-neighbours.test.mjs plus the ai-core tests via own-tree; node scripts/engine/behaviour-lock.mjs check (private folder).
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-54, fh2-engine-sim-53a, fh2-engine-sim-50, fh2-engine-sim-28b
- **Wave:** 3
