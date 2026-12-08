# BUILD BRIEF: rebuild.B-body-authority: one body table, typed passes around Rapier, and the integrator switch deleted

**Header.**
- **Lane, stage, priority:** lane SIM, stage 3, priority P0 (frame time).
- **Size:** about 12 hours, in two stages of 6 hours each.
- **movesSim:** false. Every replay stays exact: `npm run -s check:sim`, the 17 behaviour-lock replays and the 47-A golden. A moved hash in either stage is a bug in that stage, not a re-record.
- **dependsOn:** none. It absorbs `engine.phys-batched-pass`, which the lead deletes, and it takes the B3 half of `engine.phys-delete-custom-backend` (question 3).
- **Invariants:**
  - I9: Rapier owns every interacting rigid body. One batched typed pass runs per step. No body changes integrator. `SF_PHYS_CORE` is deleted.
  - I10: the structural give is split. The coincident-centre guard and tumble ricochet stay.
  - I6: no fields are added to entity shells after construction.
  - I26: saves keep loading.

## QUESTIONS FOR THE LEAD (each has a default the builder takes if no answer comes)

1. **The premise "move integration into the core" conflicts with I9, and the evidence sides with I9. Default taken: Rapier stays the only rigid-body integrator, and B3 (the core integrator) is deleted here.**
   - B3 already exists: `src/core/crowdCore/coreFreeFlight.js` (493 lines), `engine/crowd-core/src/flight.rs` (434 lines), and the block at `src/core/physics.js:1636-1975`. It sits behind `SF_PHYS_CORE=1`, which is off.
   - By its own rules it excludes every body that may sleep in Rapier (`mayRapierIslandSleep`, `src/core/sg02DynamicBodyOwner.js:140`) and every ship, because ships carry controls. On swarm12 it would take about zero of the 92 dynamic bodies.
   - Rapier's own solve is 0.996 ms of the 4.26 ms the owner spends. The cost is the JavaScript bookkeeping around the solve, not the integration.
   - Moving integration buys nothing and adds the integrator switch that I9 bans.
2. **"No copy" is bounded. Default taken: one raw, wrapper-free read or write per field per body, with no JavaScript objects, through the vendored raw exports.**
   - True zero-copy would compile Rapier into `engine/crowd-core` as one wasm module. That needs crates.io downloads (`engine/rapier-bulk/pins.json` lists them as awaiting approval). It also needs moving the roughly 40 systems that reach into `physics._sg02`: `records`, `world`, `committedBodyPose`, and `RAPIER.Ball`/`Cuboid` queries.
   - That is the follow-up `rebuild.B2-rapier-in-core`. It is written only if the kill rule fires on `body.out`.
3. **B3 deletion moves into this brief, as stage 1a. Default taken: yes.**
   - Every B3 hook sits in a hunk this brief rewrites: `physics.js:683-684`, `773`, `804`, `831`, `857`, `1200`, `1212`, `1497-1503`, `1577` and `3254-3278`, plus the helpers `coreFlightResync` through `coreOwnerBoundIds` (about `3438-3560`).
   - The lead strikes "the SF_PHYS_CORE ... env paths, the JS twin" from the intent of `engine.phys-delete-custom-backend`. That job keeps the circle solver, the diagnostics world, `SF_PHYS_CHAOS` and `physicsBackend`.
4. **The figure in the assignment double-counts.** The `sg02.*` rows are nested inside `physics.worldStep` and `physics.sync`: dotted profiler ids are nested phases (`isNestedPhaseId` in `simStepProfiler.js`). The whole physics row is 5.652 ms, not about 10. The part this brief owns is 4.260 ms (section 1).
5. **The Rapier microbench promised by the absorbed `engine.phys-batched-pass` (0, 100, 300 and 600 rocks) goes to F8-PHYSICS-CONTACT**, whose gate it is (I9 "measured by"). Default taken: this brief measures with the existing swarm12 bench.

## 1. What the player gets, and THE NUMBER

**What the player gets.**
- A Swarm tick today averages 24.65 ms against a 16.7 ms budget, and 1,562 of 1,800 ticks run over (`.devshots/sim-bench/swarm12.json`, 2026-12-07 22:40). The simulation falls behind, and the world stutters and catches up.
- Physics is the second-largest row after AI. This brief takes about 2 ms off every Swarm tick.
- It also removes most of the garbage physics makes each tick: hundreds of short-lived wasm wrapper objects, each registered with a `FinalizationRegistry`. That garbage feeds 87.65 GC pauses and 449.9 ms of pause per minute, which land as spikes inside physics. Today `physics` max is 55.86 ms, `sg02.publish` max 22.81, `sg02.preStep` max 17.98 and `sg02.syncDynamic` max 16.57.
- How a rock, a ship or the rope feels does not change. The replays prove it bit for bit.

**THE NUMBER: body-authority ms per tick on swarm12.**
- **Definition:** `physics.authority + physics.pre − physics.impacts.fanout`. The fanout is listener time owned by the I10 consumers.
- **Today:** 4.260 ms.
- **Target:** ≤ 2.3 ms, which is **1.9x**.
- **Expected:** about 2.25 ms. The slack is in `body.out`, budgeted at 0.15 ms against an estimated 0.08 to 0.12 ms for 92 bodies × 4 raw reads plus the column writes.

Readings beside it (not gates):

| Reading | Today | Target |
|---|---|---|
| `physics` row | 5.652 ms | ≤ 3.7 ms |
| `physics.authority` p95 | 10.36 ms | ≤ 5 ms |
| Allocation per tick | 2.02 MB | falls |
| GC pause per minute | 449.9 ms | falls |

**The command.** It is headless, boots no game, and takes about two minutes. Write to your own file, never to the shared `swarm12.json`.

```
node scripts/fleet/game-lock.mjs run -- node scripts/bench-sim-fight.mjs --scene=swarm12 --profile --out=.devshots/sim-bench/body-authority-S1.json
node -e "const o=require('./.devshots/sim-bench/body-authority-S1.json');const r=Array.isArray(o)?o[0]:o;const m=id=>(r.systems.find(s=>s.id===id)||{msPerTick:0}).msPerTick;console.log('bodyAuthority',(m('physics.authority')+m('physics.pre')-m('physics.impacts.fanout')).toFixed(3),'body.out',m('body.out').toFixed(3),'physics',m('physics').toFixed(3),'sleeping',r.physics&&r.physics.sleeping)"
```

Run against today's file, the one-liner prints `bodyAuthority 4.260`.

**The floor, and who takes the rest.**
- Rapier's solve (`sg02.worldStep`, 0.996 ms) stays.
- After this brief the physics row is about 3.65 ms. Three further jobs take it to about 2.4 ms (2.4x against today):

| Remaining part | Cost today | Owner |
|---|---|---|
| The projectile sweep | 0.783 ms, including 0.422 ms of `projectile:hit` listeners | F2-PROJECTILES (I9: swept segments against the core grid) |
| `physics.hash` | 0.184 ms | F2-GRID |
| `sg02.contacts` plus `physics.impacts` | 0.574 ms, including the 0.300 ms fanout | `engine.contact-buffer` |

- Those three jobs do not reach zero: the sweep and the contact records still cost something.

## 2. Why the current structure cannot get there (verified on HEAD, 2026-12-07)

The swarm12 profile, in ms per tick: 92 dynamic bodies, 391 bodies in all, 19 ships.

| Row (nested under) | mean | p95 | max | What runs there |
|---|---|---|---|---|
| `physics.pre` | 0.119 | 0.353 | 1.22 | reconcile machinery and latch (`physics.js:386-387`), then again per sync (`1472-1473`) |
| `physics.sync` | 0.749 | 1.457 | 16.69 | `_syncSg02DynamicAuthorityEntities` `1471` |
| `sg02.syncDynamic` (sync) | 0.636 | 1.352 | 16.57 | `syncFromEntityLayers` `1316-1370` |
| `sg02.preStep` (worldStep) | 1.056 | 1.781 | 17.98 | `_stepFixed` pre-step loops `2039-2134`, and `_refreshSleepPolicy` `2033` |
| `sg02.worldStep` (worldStep) | 0.996 | 1.814 | 12.50 | `world.step`: Rapier itself |
| `sg02.contacts` (worldStep) | 0.175 | 0.437 | 5.39 | `_captureContactImpacts` `4337` |
| `sg02.readback` (worldStep) | 0.326 | 0.733 | 12.55 | `readRows`, then give on every awake row, `2167-2205` |
| `sg02.publish` (worldStep) | 0.570 | 1.033 | 22.81 | plane, clamp, write, entity, telemetry, sleep, `2228-2266` |
| `physics.impacts` | 0.399 | 1.473 | 23.57 | own 0.099 plus fanout 0.300 |

The owner visits every dynamic body five times per tick as a JavaScript object. Several of those visits cross into wasm through class accessors that allocate a wrapper:

1. **The roster pass** (`sg02DynamicBodyOwner.js:1316-1370`) runs every tick, even when nothing changed. For every dynamic entity it does:
   - `this.records.get(id)`, `table.owns` and `_playerNativeRebuildBackedOff`;
   - `_syncBoundRow` (`1405-1472`): binding checks, an 18-slot proxy key compare (`physicsBodyTable.js:306`), a Ceres workfleet verdict, and a pose compare through `ColumnVec3.tableOf/slotOf`.
   - A sleeping body always takes the full `_maybeResyncBodyPose` (`4618`), even when nothing moved.
2. **The two pre-step loops.**
   - **Loop 1** (`2039-2102`) runs for every record. It calls `openPreStepYaw` and `stepLatchNative`, makes four `setZero3` calls on rec sub-objects, polls the command and continuation WeakMaps, and calls `_sleepingRecordSkipsCpu` and `_applyBodyResponse`.
   - **Loop 2** (`2116-2134`) checks sleep again for every record, then runs `_captureExpectedKinematics` (`2528-2613`): four wrapper reads per body (linvel, angvel, rotation, translation).
   - **`_refreshSleepPolicy`** (`2411`) rebuilds the held and reeled sets from every attachment and loops every record each tick.
3. **The readback pass.** `readRows` (`rapierBodyIO.js:63`) calls `body.translation()`, `rotation()`, `linvel()` and `angvel()`, which is up to four wrappers per body. Then `_applyStructuralGive` (`3189`) runs for every awake non-floor row, contact or not.
4. **The publish pass.** It runs for every awake row:
   - `_planeRow` (`5172`) re-enforces a plane that the axis locks set at creation already hold (`3441-3442`: `enabledTranslations(true,false,true)`, `enabledRotations(false,true,false)`);
   - `_clampSpeed` (`5275`), `writeRows` (class setters), `_syncEntityFromKinematics` (`5317`), `_publishTelemetry` (`5363`) and `_stampPublishedSleep`.

Two facts settle it:
- **The wrapper-free path was built and never wired.** `src/core/rapierBatchIO.js` (`readPlanar` and `writePlanar`, 236 lines) has one caller, `test/rapier-batch-io.test.mjs`. `rapierBodyIO.js` says that backend "drops in here without the owner changing a line". Dropping it in alone saves only the crossing cost of readback and publish, about 0.3 ms. The rest is the five per-body passes, which is why this is a rebuild of the passes, not a backend swap.
- **Trimming was tried and failed.** On 12-04, three agents trimmed AI, force fields and flight, and each found the cost spread evenly (AGENTS.md, "Build, don't tune"). Here too the cost is a few microseconds per body per pass, times 92 bodies, times five passes. No single cut exists, so the shape has to change.

**The bench's sleeping count is a broken readout, not a measurement.** It reads `physics._diag.dynamicSleeping` (`scripts/bench-sim-fight.mjs:904`), which physics never fills, so it shows 0; the owner counts sleepers at `sg02DynamicBodyOwner.js:1600`. Stage 1 fixes it.

## 3. The replacement structure (decided; do not reopen)

**One owner, one table, one step shape. No flag and no second path: the old passes are deleted in the commit that replaces them.**

```
body.roster   per tick: one typed loop in record order. Rows change only on mint, remove and
              spec/shape change; an unchanged row costs a few column and pointer compares.
body.in       ONE loop (was two): commands and latches, force reset only where dirty (as today),
              per-step scratch zeroed by column fill, then the prediction as one raw read.
body.solve    world.step, unchanged (6 solver iterations, prediction 3.5, CCD 4 substeps).
sg02.contacts unchanged here (engine.contact-buffer owns it).
body.out      one raw read of the awake rows; typed tests pick give candidates; clamp inline;
              one raw write of dirty rows; publish into the entity transform columns.
```

**What is Rust or wasm, and what stays JavaScript.**
- **Rust / wasm:**
  - Rapier (vendored `@dimforge/rapier3d-compat` 0.19.3, Rapier 0.30.1) does all rigid-body integration, contact generation, the solve and island sleep. Nothing about it changes.
  - `engine/crowd-core` holds the transform columns `body.out` writes into (the `ColumnVec3` views). It loses `flight.rs` and gains nothing.
- **JavaScript:**
  - The body table (`src/core/physicsBodyTable.js`, typed columns).
  - The passes, and the give and consequence rules (unchanged rules).
  - The special-row hooks, each over its own list: latch motor, Ceres workfleet slides, Anvil Orchard, floor law, springs and attachments, and anchored recoil.
- **The boundary is `src/core/rapierBodyIO.js` alone:** raw `rawrigidbodyset_rb*` exports and no wrapper objects. `rapierBatchIO.js` merges into it and is deleted.

**Table rules.**
- **The table.** `physicsBodyTable.js` stays and becomes the only per-body state the step touches.
  - It already holds the f32 pose mirror, the post and staged blocks (`POST_STRIDE` 13, the same as `PLANAR_STRIDE`) and the proxy cache.
  - New columns:
    - `handle` (Float64, for the raw exports);
    - `slot` (the entity's transform slot);
    - `pred` (Float32, 13 per row: the prediction);
    - per-step scratch as Float64 columns (applied force and torque, control force and torque, `maxSpeed`) plus a flags byte (tumbling).
  - The rec object keeps getters onto those columns for its cold readers.
- **Order (the exactness rule).**
  - Every loop that touches Rapier walks `this.dynamicRecords` (Set insertion order) and builds its row array in that order, as the readback already does (`2171-2192`).
  - **Row index order is not record order.** `PhysicsBodyTable` reuses the lowest free row (`_heap`). Sorting by row index would reorder Rapier writes, and wake order decides Rapier's active-set order and so the solver order.
  - Never iterate by row index or by Rapier's active set.
- **The sleep verdict stays `_sleepingRecordSkipsCpu`, exactly as written** (`2454-2473`: eligibility, then `isSleeping()`, then the held and commanded exemptions). `isSleeping()` returns a boolean and allocates nothing. The verdict is still taken at the same three points. Only the redundant second pre-step check changes, in stage 2.
- **The cold API stays.** The `rec` objects remain for the roughly 40 systems that read `physics._sg02`. No field is added to an entity shell (I6).
- **Mirrors hold `Math.fround` values**, exactly what Rapier stores, so the post columns compare exactly.

**Where each old piece goes.**

| Today | Replacement |
|---|---|
| `_captureExpectedKinematics`, four wrapper reads per body | One raw read into `pred`, at the same point in the step (after springs, recoil and the saucer write) and for the same rows. The control-force term is added with the operations in the same order. `rec.expected` becomes a getter over `pred`; the journal reader at `2206-2216` uses it. |
| `_applyStructuralGive` on every awake row | Called only for candidate rows (stage 1, step 4). The rules inside it are unchanged. |
| `_planeRow` every tick | Deleted. The locks hold the plane, and the write boundary zeroes y. Stage 1 proves it never writes first. |
| `readRows` / `writeRows` class accessors | Raw reads and writes over the `handle` column, with the same masks, field order (translation, rotation, linvel, angvel) and wake flag. |
| `_refreshSleepPolicy` rebuilding sets every tick | Held and reeled sets are rebuilt only when the attachment revision moves. The per-row eligibility read and the wake hammer for ineligible sleep-capable bodies (`2447-2450`; the compat build has no body `setCanSleep`) stay, the hammer through the raw `rawrigidbodyset_rbWakeUp`. |
| Two pre-step loops and the sleep check run twice | One loop. The second check runs only for rows touched between the two halves, found from the lists that touch them: the player (saucer velocity), attachment endpoints (springs), `recoilRecords` and `tumbleChanges`. |
| `_syncBoundRow` and the per-entity roster bookkeeping | A typed loop: binding identity, the proxy key compare, and transform columns at `slot` against the mirror. Only rows that fail take `_syncRecord` or `_maybeResyncBodyPose`. |

## 4. Files owned, and files not to touch

**Owned:**
- Core:
  - `src/core/sg02DynamicBodyOwner.js`;
  - `src/core/physicsBodyTable.js`;
  - `src/core/rapierBodyIO.js`;
  - `src/core/rapierBatchIO.js` (deleted);
  - `src/core/rapierCompatRuntime.js` (the one import of `rapierBatchIO` only).
- `src/core/physics.js`: the B3 block and hooks, `_updateSg02DynamicAuthority`, `_syncSg02DynamicAuthorityEntities`, and the per-tick reconcile in `update()` only.
- The crowd core:
  - `src/core/crowdCore/coreFreeFlight.js` (deleted);
  - `engine/crowd-core/src/flight.rs` (deleted);
  - `engine/crowd-core/src/lib.rs` (`mod flight`, and the `cc_free_*` and `cc_near_*` exports);
  - `engine/crowd-core/src/tests.rs` (the B3 tests only);
  - `src/core/crowdCore/crowd_core.wasm` (rebuilt).
- `scripts/bench-sim-fight.mjs`: `TAIL_IDS` at `674-675` and the diag copy at `904` only.
- Tests:
  - new: `test/body-authority-passes.test.mjs`, `test/body-authority-writers.test.mjs`;
  - deleted: `test/core-free-flight-parity.test.mjs`, `test/core-free-flight-roster.test.mjs`, `test/core-free-flight-save.test.mjs`;
  - folded into `test/rapier-body-io.test.mjs`: `test/rapier-batch-io.test.mjs`;
  - rewritten: the 14 tests listed in section 7.

**Do not touch:**
- In `physics.js`: the custom circle solver, the diagnostics world and the `physicsBackend` branches (`engine.phys-delete-custom-backend`); `sweepProjectiles` and `_syncProjectileBroadphase` (F2-PROJECTILES); `physics.hash` (F2-GRID).
- `_captureContactImpacts` and the impact fanout (`engine.contact-buffer`).
- `src/core/physicsAuthority.js`: the command API stays as it is.
- `src/save/*` (`engine.phys-sleep-saved`).
- `src/core/simCoreFlags.js`. The `physicsLeanStep` key goes with `engine.flags-sim-core-physics`; this brief only stops reading it in the owner.
- `src/core/worldActivityManager.js` (`engine.lod-dormant-rows`, which adds DORMANT rows to this table after this lands).

Need another file? Say so in the report.

## 5. Stages (each lands alone and wired; the game works after each)

### Stage 1 (6 h): delete the integrator switch, then build the out-pass. Body authority 4.26 → about 3.15 ms.

**S1a (1.5 h, its own commit): delete B3.**
- **Delete:**
  - `src/core/crowdCore/coreFreeFlight.js` (493 lines);
  - `engine/crowd-core/src/flight.rs` (434 lines), with `pub mod flight;` (`lib.rs:36`) and the `cc_free_*` and `cc_near_*` exports (from `lib.rs:1020`, by name);
  - the three `test/core-free-flight-*.test.mjs` files (617 lines);
  - in `physics.js`: the block `1636-1975`, the helpers and constants around `3438-3560` (by name), every hook in question 3, and the `physicsCoreEnabled` and `FreeFlightSet` imports (`77-82`).
- **Rebuild:** `cargo build --release --target wasm32-unknown-unknown` in `engine/crowd-core`, then copy to `src/core/crowdCore/crowd_core.wasm`. Run `cargo test`.
- **Saves:** `payload.coreFlightAttitude` was written only under `SF_PHYS_CORE=1`, which no player build sets: a browser has no `process.env`. On load the key is ignored, and bodies missing from `bodyOrder` already take the ordinary adoption path. One assertion goes in `test/body-authority-passes.test.mjs`: a payload with `coreFlightAttitude` loads.
- **Check:** `check:sim` is exact, because the default never ran B3.

**S1b (4.5 h): the out-pass.**
1. **Prove, then delete.** These checks live in `test/body-authority-passes.test.mjs` and run over the 17 lock replays plus the check:sim tape. Run them once and commit them green before the old call goes.
   - (P1) `_planeRow` returns a zero mask on every row of every tick.
   - (P2) `_applyStructuralGive` and `_applyPlayerStructuralGive` write nothing on any row that fails the candidate test in step 4.
   - If (P1) shows a write, fix the writer that de-planes at the write boundary (zero y and the x/z spin) and still delete the pass.
   - If (P2) shows a write, widen the candidate test to the branch that wrote. Never go back to giving every row.
2. **Move `rapierBatchIO.js` into `rapierBodyIO.js`.**
   - `readRows` and `writeRows` call the raw paths over the `handle` column with today's masks, field order and wake flag. The batch module pins these as bit-identical to the class path.
   - Keep the layout self-check, but make it throw under `node --test`, so a layout drift fails a test instead of slowing silently.
   - Delete the class-accessor row bodies and `rapierBatchIO.js`, and point `rapierCompatRuntime.js` at `rapierBodyIO.js`.
3. **The prediction is one raw read into `pred`,** at `_captureExpectedKinematics`'s point and for its rows (section 3 table). It replaces `_captureExpectedKinematics` and its four wrappers per body.
4. **`body.out` replaces the readback and publish passes.** The rows come from `dynamicRecords`, in record order, filtered by today's `_sleepingRecordSkipsCpu(rec, true)`. For those rows:
   - one raw read with today's masks (`POST_READ_PLAYER` or `POST_READ_BODY`);
   - a typed candidate test against `pred`. A row is a candidate if it is the player, is `_tumbling`, has `_hadContactTick === tick`, or departs from the prediction by more than the smallest threshold any give branch uses. The constants are `MAX_CONTACT_DV` 40, `CONTACT_DV_NO_CORRECTION` 39, `CRAFT_CONTACT_YAW_EPS` 0.05, `SANE_MAX_YAW_RATE` 6.0 (an absolute ceiling, so `|wy| > 6` is a candidate whatever the prediction), `SANE_MAX_SOLVER_POSE_JUMP` 128 and `TUMBLE_MAX_CONTACT_DV` 160. Read `_applyStructuralGive` (`3189-3313`) and `_applyPlayerStructuralGive` (`2882-3104`) end to end, and list every branch that can write;
   - give for candidates only;
   - the `_clampSpeed` rule inline on the post columns;
   - one raw write of the dirty rows (wake true, record order);
   - publish into the entity transform columns through `slot`, with `_syncEntityFromKinematics`'s expressions (the yaw from the quaternion included);
   - `_publishTelemetry` and `_stampPublishedSleep`, unchanged.
   - Floor bodies, recoil records and `_canonicalizeManualSpringBody` keep their own calls, in today's order.
5. **`_refreshSleepPolicy`:** the sets are rebuilt on attachment revision, and the hammer runs through the raw wake.
6. **Profile rows and the bench.**
   - `body.in` replaces `sg02.preStep`, `body.solve` replaces `sg02.worldStep`, and `body.out` replaces `sg02.readback` plus `sg02.publish`. Only the owner and `bench-sim-fight.mjs` use these ids: `git grep` shows no other reader.
   - Update `TAIL_IDS` (`674-675`).
   - Make the diag copy (`904`) read the owner's sleeping and awake counts.

**Files in stage 1:**
- Created: `test/body-authority-passes.test.mjs`.
- Changed: `sg02DynamicBodyOwner.js`, `physicsBodyTable.js`, `rapierBodyIO.js`, `rapierCompatRuntime.js`, `physics.js`, `lib.rs`, `tests.rs`, `crowd_core.wasm`, `bench-sim-fight.mjs`, `rapier-body-io.test.mjs`, and the stage 1 rewrites from section 7.
- Deleted: `coreFreeFlight.js`, `flight.rs`, the three core-free-flight tests, `rapierBatchIO.js` and `rapier-batch-io.test.mjs`. That is 7 files and about 2,050 lines. Also deleted in place: about 400 lines of B3 in `physics.js`, `_captureExpectedKinematics` (86), `_planeRow` (92), the class row bodies (about 75) and the old readback and publish loops (about 100).

**Checks:** section 8, plus `cargo test`.

**Expected:**

| Row | Today | After stage 1 |
|---|---|---|
| `body.out` (was readback + publish) | 0.896 | about 0.15 |
| `body.in` (was preStep) | 1.056 | about 0.70 |
| Body authority | 4.26 | about 3.15 |

### Stage 2 (6 h): the in-pass and the roster. Body authority about 3.15 → about 2.25 ms.

1. **One pre-step loop instead of two.**
   - Per-step scratch moves from rec sub-objects into the table columns and is zeroed with one `fill` per column: `appliedForce`, `appliedTorque`, `controlForce`, `controlTorque`, `maxSpeed`, `_tumbling` and the control receipt.
   - The command and continuation WeakMap polls stay. They cost about 50 ns each, and the command API belongs to the authority.
   - The second sleep check runs only for rows touched between the halves (section 3 table).
   - Prove it with (P4) in the passes test: for every row outside those lists, the second verdict equals the first on every tick of every replay.
2. **The roster.** One typed loop over the rows in record order (or, when the activity roster's order is what decides mint order, the dynamic list `syncFromEntityLayers` receives).
   - An unchanged row costs the binding identity checks (they catch swaps made outside the owner), the proxy key compare (data fields change in place, so it stays a full compare) and the column-versus-mirror pose compare at `slot`.
   - Rows that fail take `_syncRecord` or `_maybeResyncBodyPose`, exactly as today.
   - A sleeping row whose columns match its mirror skips `_maybeResyncBodyPose` only after (P3) proves that call writes nothing on such a row. If (P3) fails, sleeping rows keep the call.
   - The removal sweep runs only when the roster count changed (today's `liveCount` rule, kept).
   - Deleted: `_syncBoundRow` (68 lines), the per-entity Map lookups, `table.owns` on unchanged rows, and the `dynamicLive` Set traffic for unchanged rows.
3. **One reconcile per tick.** Delete the per-tick second `reconcileMachineryBeforePhysics` / `reconcileLatchBeforePhysics` (`physics.js:1472-1473`), and keep them on the non-tick entry points (restore, rebuild). The replays prove the second call was a no-op.
4. **Delete the `LEAN_STEP` reads and `refreshLeanStep` in the owner.** Lean is the only behaviour, and every non-lean arm goes.
5. **A writers ratchet.** `test/body-authority-writers.test.mjs` lists, by `git grep`, the src files that write `e.pos` or `e.vel` of a body Rapier owns, as an allowlist that may only shrink. Under I13, scripted movers become kinematic bodies or helm leases, each in its own job. The pose compare keeps them correct until then.
6. **Profile row:** `body.roster` replaces `sg02.syncDynamic`.

**Files in stage 2:**
- Created: `test/body-authority-writers.test.mjs`.
- Changed: `sg02DynamicBodyOwner.js`, `physicsBodyTable.js`, `physics.js`, `bench-sim-fight.mjs` (one id), `test/body-authority-passes.test.mjs` (proofs P3 and P4), and the stage 2 rewrites from section 7.
- Deleted in place: `_syncBoundRow`, the second pre-step loop, the rec scratch zeroing, the duplicate reconcile, and `refreshLeanStep` with its arms. About 450 lines.

**Checks:** section 8.

**Expected:**

| Row | Before stage 2 | After stage 2 |
|---|---|---|
| `body.roster` (was syncDynamic) | 0.636 | about 0.20 |
| `body.in` | about 0.70 | about 0.30 |
| `physics.pre` | 0.119 | about 0.06 |
| Body authority | about 3.15 | about 2.25 |

## 6. Kill rule (after stage 1, one bench run)

- **The gate.** Stage 1 must show **body authority ≤ 3.5 ms AND `body.out` ≤ 0.25 ms** on one swarm12 bench, using the command in section 1.
- **If either misses:**
  - Revert S1b only. B3 stays deleted, because I9 requires that on its own.
  - The lead stops this brief and writes `rebuild.B2-rapier-in-core`.
  - Do not trim S1b, and do not re-run hoping for noise. The expected drop of about 1.1 ms is far outside run-to-run noise, so a miss means the boundary cost is not where this brief says it is.
- **If a replay moves:**
  - Find the cause within 45 minutes, or revert S1b.
  - Report the first differing tick from `node scripts/engine/behaviour-lock.mjs check`.
- **The 90-minute rule applies inside each stage.**

## 7. Risks

- **Determinism, the biggest sinker.** Stage 1 must stay exact through the give and prediction path, for the player and for helm-locked ships.
  - The prediction moves from class reads to raw reads of the same f32 values, at the same point and for the same rows. The control-force term must keep `_captureExpectedKinematics`'s operation order.
  - The candidate filter is proven by (P2) before the old call goes.
  - The other traps:
    - Record order everywhere, never row order.
    - Mirrors hold `Math.fround` values.
    - The wake flags pass through unchanged.
    - The yaw expression is copied, not re-derived.
- **Saves.** Body records schema 5 (`exportBodyRecords` `766`, `normalizePhysicsSavePayload` `7177`) is unchanged. `coreFlightAttitude` is ignored on load. No migration is needed.
- **What a player could notice:** nothing, if the replays are exact. Telemetry, the sleep verdict and the proxy key compare all keep today's semantics.
- **Tests.**
  - 273 test files import the owner. Most use the public API, which stays.
  - 14 call internals this brief replaces. Each is rewritten onto the new rows, or deleted where it pins a deleted mechanism: `_maybeResyncBodyPose`, `_clampSpeed`, `_captureExpectedKinematics`, `_refreshSleepPolicy`, `_sleepingRecordSkipsCpu`, `readRows`/`writeRows`, `_syncEntityFromKinematics`, `_applyStructuralGive`. They are:
    - `anvil-orchard-exact-root-resync`, `anvil-orchard-post-step-continue`, `d191-sleep-force-reset`, `fun-critic`, `physics-body-table`;
    - `physics-performance-cache`, `pq-204-advanced-perf`, `pq022-reauthor-h1-manifests`, `propulsion-spawned-ship-authority`;
    - `rapier-body-io`, `runtime-native-commit`, `sg02-player-contact-give`, `sg02-pose-readback`, `velocity-vectoring`.
- **Other lanes.**
  - `engine.lod-dormant-rows` edits `physicsBodyTable.js` and lands after this.
  - `engine.contact-buffer` edits the owner's impact emission block, a different hunk.
  - Whoever lands second applies on top. Never stash and never revert another job's hunk.

## 8. Checks (each stage; no game boot)

- `node --check` on every changed `.js`.
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test` on:
  - the two new tests and that stage's rewritten tests;
  - `test/rapier-body-io.test.mjs` and `test/physics-body-table.test.mjs`;
  - `test/save-physics-slice.test.mjs` and `test/bounded-autosave.test.mjs`.
- `npm run -s check:sim`: exact.
- `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/body-authority`: all 17 exact.
- The bench and one-liner in section 1, once per stage, under `game-lock`.

**Done means:**
- Both stages have landed.
- Body authority is ≤ 2.3 ms on swarm12, and every replay is exact.
- `rapierBatchIO.js`, `coreFreeFlight.js` and `flight.rs` have zero importers (`scripts/engine/inventory.mjs`).
- The bench prints true sleeping counts.
- No step code calls a Rapier vector accessor.

## 9. Findings for the lead (not this job's work)

- **`physics.sweep.hitEmit` max is 48.06 ms.** A `projectile:hit` listener chain runs synchronously inside physics, which is a hitch source in its own right. F2-PROJECTILES and `engine.contact-buffer` should record hits and run listeners after the step.
- **Every bench report has shown 0 sleeping.** Any past conclusion that "nothing sleeps" rests on a broken readout. Stage 1 fixes it. If the true count is low, `engine.phys-sleep-saved` is the next lever on the 0.996 ms solve.
- **`engine.phys-batched-pass` said Rapier steps in 0.57 ms.** That is stale: swarm12 shows 0.996 ms.
- **The worker captures physics telemetry for every body every tick** (`physics.js:3186`: the default is on without `window`). Demand-only telemetry is a small separate job.
  - Readers: 8 in src, 12 test files, 16 scripts.
  - One gameplay reader: `survivalArena.js:2551` shutters, requested at `2615`.
  - Kept out of this brief so it stays exact.

## Critic review (Opus, 12-08): required fixes before a builder starts

VERDICT: UNSOUND. Three parts are worth keeping as small jobs that can land now: S1a (delete B3), wiring the wrapper-free reader into readRows/writeRows, and the bench sleeping-count fix. The rebuild itself cannot reach 1.9x: it mostly re-specifies passes that already exist at HEAD, and it has to keep their exact bits.

Brief reviewed: C:\Users\93rob\Documents\GitHub\SpaceFace\plans\first-hour\briefs\rebuild.B-body-authority.md (HEAD 35ceadcfa58). Nothing was booted or benched. Every microsecond and allocation figure below is an estimate unless it cites a file.

DEFECTS (most severe first)

1. Apart from the boundary swap, most of the work is already built at HEAD.
   - The brief prices the boundary swap itself at about 0.3 ms (section 2). So about 1.7 ms of its 1.96 ms has to come from reshaping the passes, and the code shows that reshaping is largely done:
     - Roster: `_syncBoundRow` (sg02DynamicBodyOwner.js:1405-1472) already does the binding identity check, the 18-slot proxy-key compare (`cachedProxyId`, physicsBodyTable.js:306) and the transform-column-versus-f32-mirror pose compare. Unchanged rows already avoid `dynamicLive.add` through `table.stamp` (1330, 1346). Stage 2's "typed loop" lists the same three checks.
     - Second sleep check: already skipped for rows the first loop found awake (`rec._preStepAwakeBody !== rec.body` at 2127, set at 2465).
     - Prediction: only linvel is always read (2534). Angvel, rotation and translation come from mirrors (2542-2545, 2590-2591, 2599-2600). It is not "four wrapper reads per body".
     - Sleeping rows in the roster: `_maybeResyncBodyPose` returns at its first test (4621-4625). It is not "the full resync".
     - readRows is already one record-order batch into typed post columns (2167-2198). `_planeRow` and `_clampSpeed` already stage into `table.staged`, and writeRows already batches (2257).
   - Change: before relaunching, the lead runs one headless `node --cpu-prof scripts/bench-sim-fight.mjs --scene=swarm12 --profile` at HEAD (about 2 minutes, no boot). Every stage number must then name the function-level cost it deletes. Strike the stage 2 roster and "second check" savings, which have no named source.
   - The only CPU profiles on disk are .devshots/sim-bench/CPU.20261204.*.cpuprofile. They predate the row-batch code (old names `_enforcePlane`, `_readPostStepKinematics`, `_syncBoundDynamicRecord`) and their scene is unknown. In them the Rapier glue (`__wrap`, `__destroy_into_raw`, linvel, rotation, free, addForce, applyImpulse) totals about 430 ms, against about 2.2-2.4 s of owner self time. That ratio agrees with the brief's own 0.3 ms figure.

2. The target maths does not close, and the kill rule will probably fire.
   - From .devshots/sim-bench/swarm12.json, the part the brief does not touch is about 1.44 ms:
     - Rapier's step (`sg02.worldStep`) 0.996
     - `sg02.contacts` 0.175
     - `physics.impacts` own time 0.099
     - `physics.worldStep` remainder 0.119 (3.242 − 3.123)
     - smaller pieces
   - So ≤ 2.3 ms needs the owned JS to fall from about 2.82 to ≤ 0.86 ms, a 3.3x cut, while keeping every bit the same.
   - Using the brief's own 0.3 ms figure, stage 1 lands near 3.9 ms, which fails its own ≤ 3.5 gate after 6 hours.
   - Even in the best case the sim tick goes from 24.65 to about 22.6 ms (1.09x). The chosen number is about 17% of the tick.
   - Change:
     - State the 1.44 ms floor in section 1.
     - Also gate on the `physics` row and the step mean, so work cannot leave the measured window (for example into `physics.post`).
     - Re-set stage expectations from the profile in item 1.

3. `_planeRow` cannot be deleted.
   - It publishes the step's results:
     - `table.setKinematics` (5260), which `_syncEntityFromKinematics` reads;
     - `_setBodyPose` (5233, 5236), the pose mirror the roster and the prediction rely on;
     - the yaw, from the quaternion or from the trusted mirror (5192-5217);
     - `markPreStepYawAuthoritative` (5261), which lets the next prediction skip the rotation read.
   - Hidden caller: `_enforcePlane` (5160-5164) calls it for every recoil record (2266), and the brief says those keep "their own calls". `test/anvil-orchard-post-step-continue.test.mjs:22` also calls it.
   - Change: delete only the plane-write branches (P1). Move the publishing work into `body.out` and keep a recoil path; do not list `_planeRow` as deleted.

4. The rotation-read mask is missing.
   - `POST_READ_BODY` is translation, linvel and angvel only (line 88). Non-player rows that rotate get their yaw from a lazy per-row rotation read.
   - That read is decided after the give: the skip test depends on `POST_Q_DIRTY`, `POST_W_DIRTY` and `_hadContactTick` (5192-5202). "One raw read with today's masks" therefore cannot publish yaw.
   - Change: specify a second raw rotation read, in record order and after the give, over the rows that fail the skip test.

5. The candidate filter must catch NaN.
   - Today a non-finite velocity is corrected through `!(|dvx|+|dvz| <= 39)` (3210) and `!rawDvFinite` (3212-3216). A candidate test written with `>` silently drops NaN rows.
   - The replays contain no NaN, so proof P2 cannot catch this.
   - Change: write every threshold in the negated `<=` form, add a non-finite post column as a candidate, and add a NaN-row unit test.

6. The "Done" criterion "no step code calls a Rapier vector accessor" cannot be met by the listed work. These wrapper calls remain and no stage touches them:
   - `_applyCommand`: `addForce`, `bodyAngvel`, `addTorque`, impulses (4799-4838), about 3 per commanded ship;
   - the give's `setBodyLinvel`/`setBodyAngvel` (3307-3311) and the tumble ricochet's `bodyTranslation` ×2 (3285-3286);
   - `_canonicalizeManualSpringBody` (2512-2524), `_applyProjectileContinuation` (4869-4877), `_stepAnchoredRecoil` (2326-2336);
   - the journal reader (2209, 2215) and `_maybeResyncBodyPose` (4697-4713).
   - Change: either convert these to raw calls in stage 1 (with the hours added), or drop the criterion.

7. The `_refreshSleepPolicy` "attachment revision" does not exist.
   - `git grep` finds no revision counter in the owner. One would have to be built and bumped at every attachments set/delete/clear, at the `reelRevision` writes (1882, 1894) and at record swaps (`_parkRecordAttachments` 3915, `_resumeSuspendedAttachments` 3938). A missed bump lets a held body sleep.
   - The function was about 0.1% of CPU in the old profiles.
   - Change: drop this item.

8. The GC and hitch promise is overstated.
   - The bench's GC is 333.7 ms over 1,800 ticks, about 0.185 ms per tick, for the whole sim. Allocation is 2.02 MB per tick, also sim-wide, and physics wrappers are an estimated few percent of that.
   - The 55.86 ms `physics` max sits beside `sweepProjectiles` max 48.72 and `hitEmit` 48.06, which this brief does not own.
   - Change: remove the GC/hitch claims from section 1, or measure the physics share of allocation first.

9. Stage 2's "one loop" wording needs one clarifying line.
   - The prediction must stay after tumble material, recoil and springs (2104-2107), which run after every row's commands.
   - Change: say explicitly that `body.in` is a command pass, then a batched prediction read after the springs.

10. Small factual errors.
    - rapierBatchIO.js has a second importer: rapierBodyIO.js:23-27 imports its constants.
    - The rapierCompatRuntime direction is reversed: rapierBatchIO.js:25 imports `rapierRawWasmExports` from rapierCompatRuntime.js:39, and the runtime only mentions the batch module in a comment (:15-27). Change: rapierBodyIO imports `rapierRawWasmExports` and rapierCompatRuntime stays as it is.
    - B3 in physics.js:
      - Its helpers span 3302-3614, not 3438-3560: the `CORE_*` constants, `createCoreFlightState` 3314, `coreMaterialOf` 3357, `coreDynamicRadius` 3379, `coreStaticBounds` 3402, `coreOwnerStepShape` 3603, and `finiteNumber` 3353, which only B3 uses.
      - The hook at physics.js:871 (`prepareBackend`) is missed.
      - B3 is about 650 lines in physics.js, not about 400.
    - The second reconcile (1472-1473) is timed under `physics.sync` (recorded at 1202), not `physics.pre` (388). The stage 2 line "physics.pre 0.119 → 0.06" is wrong.
    - bench-sim-fight.mjs:1049 also reads `sg02.worldStep` and `sg02.preStep`.
    - The `telemetryDemand` switch already exists (simCoreFlags.js:24; owner 5366-5368), so the telemetry finding in section 9 is a flag flip, not a separate job.
    - Saves: `'coreFlightAttitude'` must stay in the key whitelists at src/save/physicsSaveValidation.js:58 and src/save/saveWorker.js:624. `only()` rejects unknown keys, so removing it would stop old payloads from loading. Say so in S1a.
    - S1a rebuilds the crowd_core.wasm binary that other crowd-core jobs also rebuild. Name `node scripts/engine/build-crowd-core.mjs` and say whoever lands second rebuilds.

11. `movesSim: false` is a costly choice, not a rule.
    - Bit-exactness is stricter than the "plays the same" standard the designer was allowed.
    - It is why the passes keep their shape: record order everywhere, the sleep verdict at the same three points, never iterating Rapier's active set, telemetry and sleep stamps unchanged.
    - Change: make the choice explicit. Where the shape change needs it, take the one re-record of the 17 replays and the 47-A golden.

12. S1b does not fit in 4.5 hours.
    - It holds the P1/P2 proof harness over 17 replays plus the check:sim tape, the input/output merge, the out-pass, the recoil path and 14 test rewrites.
    - Two more tests are missing from the list:
      - test/sg02-player-compound-wall-motion.test.mjs:184, 226 and 262 call `_applyPlayerStructuralGive` directly.
      - test/sg02-scalar-contact-episode.test.mjs:15-16 builds a record with its own `expected` field, which breaks if `expected` becomes a getter over `pred`.
    - Change: split S1b and add both tests.

SALVAGE (land now as small jobs)
- S1a: delete B3 (about 1.5 h), keeping the save whitelist entries.
- Wire rapierBatchIO into readRows/writeRows/readRow and the prediction's linvel read (about 2 h, replays stay exact). This is the 0.3 ms the brief prices.
- Bench sleeping fix: copy `sdiag.dynamicSleeping` into `_diag` at physics.js:1246.

DESIGN I WOULD BUILD INSTEAD (within TARGET.md:50, which says prebuilt Rapier fed by column buffers)
1. The typed body table becomes the only per-body state the step touches. The `ColumnVec3` x/z setters (transformTable.js) stamp a per-slot write-generation column, and mint, remove and spec changes arrive as activity-roster and body-revision events. The per-tick roster then visits only dirty slots and events, instead of polling all 92+ rows.
2. Each step:
   - apply the command buffer to commanded rows only, through raw exports including add-force, add-torque and impulse;
   - one raw batch read of linvel for awake rows as the prediction;
   - `world.step`;
   - one raw batch read of translation, rotation, linvel and angvel into the table;
   - the give as a typed, NaN-safe sweep over the contact rows from the event queue plus the absolute ceilings;
   - one raw batch write of the dirty rows;
   - one typed publish into the transform columns.
3. The `rec` objects become getter views over the table for the 43 src files outside physics.js that reach into `._sg02` (counted with `git grep -l`).
4. It ports "plays the same": deterministic run to run, digests close, and the lead re-records the 17 lock replays and 47-A once.
5. Number: the brief's body-authority measure on swarm12, 4.26 → ≤ 2.0 ms (2.1x), after a 2-minute `--cpu-prof` at HEAD attributes each stage.
   - Stage 1 (dirty-slot/event roster plus raw I/O) is reverted unless body authority ≤ 3.3 ms and the roster row ≤ 0.10 ms.
   - Going below the 1.44 ms floor would need Rapier built into the core. That needs the lead to amend TARGET.md:50 and the owner to approve the source downloads listed in engine/rapier-bulk/pins.json.
