# fh2-engine-sim-40: Physics reads and writes bodies without allocating a wrapper per field

- **Player gets:** Physics stops paying three wasm crossings and a wrapper per field per body (physics.authority is the largest bucket in the worst steps of the job zero run), with identical physics results.
- **Feel / skill / environment:** Feel: steadier ticks in a crowd of tumbling bodies. Skill: none. Environment: rocks, wrecks and debris cost less to keep in motion.
- **Design call:**
  - plans/first-hour/briefs/rebuild.B-body-authority.md critic: "wiring the wrapper-free reader into readRows/writeRows" is one of the three parts worth keeping. `rapierBodyIO.readRows/writeRows` (rapierBodyIO.js:60-138) still call the class accessors (body.translation(), body.linvel(), setLinvel...) which wrap each wasm box in a RawVector, register it with a FinalizationRegistry and free it: three crossings plus GC per field per body. `rapierBatchIO.js` (readPlanar/writePlanar over raw exports, layout self-checked, f32-exact) exists and nothing calls it ("only its layout constants are imported", built-but-off row 9).
  - Make `readRows` and `writeRows` call `rapierBatchIOFor(world)`; when available, `readPlanar(world, handles, n, out, mask)` and `writePlanar(world, handles, n, data, mask, wake)`; the class path remains only as the fallback `rapierBatchIOAvailable(world)` returns false for. Field order per body stays translation, rotation, linvel, angvel and wake = true, as the module header requires for exactness.
  - State plainly for later readers: `sg02.worldStep` is only Rapier's `world.step` call (0.95-1.0 ms); the JS around it (`sg02.preStep` 1.06, `syncDynamic` 0.64, `publish` 0.57, `readback` 0.33) is what this and job 41 shrink. The ~300 non-dynamic bodies are NOT written every tick: static bodies sync only on a `physicsStaticVersion` change (verified at sg02DynamicBodyOwner.js:1300-1380; the dynamic loop skips live-stamped rows), so no static-write job exists. A legacy collision-only backend steps its own world at physics.js:2796-2808 (`this._rapier.syncFromEntities` and `.step`) when `backendWorld` is set; whether it is active in the shipping route was NOT verified. This job adds a test that pins exactly ONE Rapier world.step per tick on the production host (a spy over both step sites); if it fails, the lead writes a merge job (call 4: "a second world stepping every tick becomes a merge job") and the deletion belongs to engine.phys-delete-custom-backend.
  - Bench fix in the same job: the bench's "sleeping count" must count bodies Rapier reports asleep (critic B), so the dynamic/asleep split in bench output is right.
  - Replay-exact: values round through f32 identically on both paths.
  - Serial on scripts/bench-sim-fight.mjs: this job runs after the previous bench-editing job in the chain 05, 09, 15, 39, 40 so the file has one writer.
- **Build:**
1. Wire readRows/writeRows through the batch module with the per-row mask array unchanged.
2. Test: for 200 random bodies and masks, batch and accessor paths give bit-identical columns and bodies (test/rapier-batch-io.test.mjs extended).
3. Fix the bench sleeping count.
4. Add the one-world-step-per-tick test on the production host.
- **Files:** src/core/rapierBodyIO.js, src/core/rapierBatchIO.js, src/core/physicsBodyTable.js, scripts/bench-sim-fight.mjs, test/rapier-batch-io.test.mjs. **Lane:** sim
- **Deletes:** The class-accessor path for batched body I/O (fallback stays for non-vendored runtimes only).
- **Done means on:** On: every Swarm and Adventure tick reads and writes through the raw batch. No flag, no default-off switch.
- **Check:** node --test test/rapier-batch-io.test.mjs; check:sim and lock through own-tree (replay-exact); bench swarm12 shows lower physics.authority and allocation. Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-39
- **Wave:** 1
