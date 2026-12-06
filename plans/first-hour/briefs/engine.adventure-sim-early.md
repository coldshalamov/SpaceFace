# engine.adventure-sim-early: spin off physics version, 6 Hz plants, witness cap, adventure bench rows

Lane SIM, stage 1, first hour, P2, ~5 h, movesSim: yes (re-record 47-A golden if `check:sim` moves; state in commit). Depends on: none.
Split of `engine.adventure-sim-budget` (`neon-adv-sim.md` sec 4.1 b-e); part (a) and `<= 8 ms`/`<= 12 ms` stay there.

## What the player gets

Opening Adventure flight drops three taxes/spikes: spinning landmarks stop rebuilding static physics and the projectile broadphase every tick, 239 ambient plants stop polling at 60 Hz, and stunt-witness raycasts stop spiking 14-33 ms every 15 ticks. Spinning props keep aligned colliders, plants/titles work as before, and saves keep loading.

## What exists today (verified on HEAD 2026-12-06)

`--scene=adventure` boots in **`sector_helios_prime`** (`src/data/newGameDefaults.js:13`, `src/core/newGameBoot.js:56`), not Ceres. HEAD bench (`--scene=adventure --profile`, 3600t, 195 ents, 33 ships, 162 bodies/100 dyn/0 sleeping): mean 34.71 ms loaded (26.18 quiet); `sg02.syncStatic` 0.455/0.345 ms (**3600 calls**), `physics.sweep.setup` 0.417/0.305 ms (**3600 calls**), `plants` 1.475/1.192 ms (**3600 calls**), `titles` 0.473 ms / p50 6.398 / **p95 14.712** (10.084 quiet) / max 33.666 (**240 calls**), `world` 0.979/0.737 ms (3600 calls).

- **(b) Spin/version:** `src/systems/world.js:4862-4876` (`_tickWorldOneOffSpin`, `:6003,:6037`) calls `markDressingRowPoseDirty:4873` (dup `markAuxRowDirty:4874`). Helios's `oneoff_answering_buoy` (`src/data/worldOneOffs.js:310-326`, `place_transponder_gate`, `spin:0.08`) is solid (11.3 WU), plus 7 solid spinners elsewhere. `src/world/dressingTable.js:132-143` -> `publishDressingPhysicsChange:31-38,:140` bumps `physical.version++` every tick -> `src/world/solidDressing.js:119-155` bumps `staticVersion` -> `src/core/physics.js:1486-1498` -> `src/core/sg02DynamicBodyOwner.js:1105-1171` runs full `staticChanged` + `records` prune just to rotate 1 body (`_reuseUnchangedStaticRecord:1348-1378`, yaw `:1361-1371`), and `src/core/physics.js:2297-2360` (`_syncProjectileBroadphase`) rebuilds `SpatialHash._syncStaticLayer` (`src/core/spatialHash.js:194-200,380-455`) though it ignores `rot` and `sweepCollisionProxyInto` reads `tgt.rot` live. `src/systems/machineWork.js:213,:322` call `markDressingRowPoseDirty` for text/integrity only. (`world.js` regrowth `:3790,:6422,:6586` gate at 300t `:539`; `:5601`, `:6048`/`:526`, `tickBolus`/`tickFoldAberrant`/`tickMachineLayer` already gate — leave for part a.)
- **(c) Plants:** `ea2a47f7177` added per-(door,sector) lists in `src/systems/plants/plantsRuntime.js` (`plantSectorsOf:664`, `sectorListFor:671`, `_sectorLists:821`, fallback `:850-859`) + 30 `sectors` declarations. HEAD: 309 plants (307 updatable; 269 flight, 38 swarm); **239** undeclared flight plants poll at 60 Hz in Helios (246 Ceres). Zero use `tick%N` or clamp `dt<0.167s`; 11/12 impulse plants scale by `dt` (`plantsPl231` simTime-cooled).
- **(d) Witnesses:** `titles` runs 4 Hz (`[15,5]`, `src/runtime/authoritativeSystemManifest.js:568`); `src/systems/titles.js:695` -> `observeStuntWitnesses` (`witnessSweepDue:30-40`). `src/combat/stuntWitnesses.js:106-183` runs `observerProfile:75-97` (two `Object.entries` scans) on all candidates (`:116`) before `distance<=450`; runs `seesActor:150` when `!timely||!seesSource||root.release`; re-walks ~195 `witnessTargets:64-74,:162-175` per `(root,observer)` (up to 256 walks); calls `witnessLineOfSight:149,:150,:170` unbounded.
- **(e) Bench:** `scripts/bench-sim-fight.mjs:966` drops `<0.004 ms/tick`; `:1103` prints `TOP=34` (`:100`) without `calls`. `src/sim/budgets.json` is absent (`engine.budget-table`).

## Design call (made; do not reopen)

No new engine structure (`F0-SCHEDULE`, `F2-GRID`, `budgets.json`), no strides/caches on `activityRuntime.js`, no hand-annotating the 239 plants.

- **(b) Dirty-yaw list off `dressingPhysicsVersion`:**
  - `dressingTable.js`: add `dirtyYawRows:new Set()` on `physicsDressingState:16-25`, export `dressingPhysicsDirtyYawRows(table)`. Add `markDressingRowYawDirty(state,id)` (visual/journal updates; if `isSolidDressingRow(row)&&physical.rows.has(row)`, adds to `dirtyYawRows` without bumping `physical.version`; on solidity flip, deletes + calls `publishDressingPhysicsChange`) and `markDressingRowVisualDirty(state,id)` (visual/journal; bumps `physical.version` only on solidity flip). Delete dropped rows in `dropDressingRow:145-162` & `dropDressingSector:165-186`. Keep `markDressingRowPoseDirty:132-143` bumping `physical.version` on translation/solidity.
  - `solidDressing.js`: map cached `statics->table` in `LAYER_TABLE=new WeakMap()` (`:141-153`); export `dressingDirtyYawRowsForLayer(statics)` (keep cached `layer` identity).
  - `sg02DynamicBodyOwner.js`: extract `_applySolidDressingYaw(rec,entity)` from `_reuseUnchangedStaticRecord:1361-1371`. In `syncFromEntityLayers:1105-1174`: if `staticChanged`, clear `dirtyYawRows` after reconcile; else `_syncDirtyStaticYaws(staticEntities)` rotates matching fixed records and deletes applied/dead/non-solid rows (unminted stay pending). Skip `sg02.syncStatic` timing on this O(dirty) path.
  - `world.js:4862-4876`: call `markDressingRowYawDirty`; drop dup `markAuxRowDirty:4874` (only if `!live&&!markDressingRowYawDirty(...)`). `machineWork.js:213,:322`: call `markDressingRowVisualDirty`.
- **(c) Hashed 6 Hz flight plants (`plantsRuntime.js`):**
  Export `FLIGHT_PLANT_STRIDE=10` (6 Hz; ~0.15 ms) and `flightPlantPhase(plant,idx)` (FNV-1a of `String(plant?.name||idx)` mod `STRIDE`). Keep `_sectorLists`, `_eventHub` (immediate), `swarm` at 60 Hz. Partition `sectorListFor:671-682` flight lists into `STRIDE` ordered buckets (`{plants,at}`). Track `_flightPhaseAccumDt=new Float64Array(STRIDE)` + last world/sector/tick; zero on sector/world change, `RESET_EVENTS`, rewind, or jump `>STRIDE`; add `dt` to all slots; run `active.buckets[slot]` (`((tick%STRIDE)+STRIDE)%STRIDE`) with `slotDt`, then zero slot. On mid-pass sector change (`:852-859`), zero `_flightPhaseAccumDt`, run remaining same-slot `doorList` entries after `at[k]` with `dt`.
- **(d) Witness prefilter + LOS cap (`stuntWitnesses.js`):**
  Export `MAX_WITNESS_RANGE=450` and `MAX_LOS_CHECKS_PER_PASS=16` (~0.25-0.32 ms max). Prefilter `witnessCandidatesFor:115-118` by `alive`, `id!==playerId`, `point(pos)`, `d2<=202500` **before** `observerProfile`; sort by `d2`, then `String(id)`, slice `LIMITS.witnesses`. In `observerProfile:82,:92`, use `for (const id in subs)` on `runtime?.subsystems`. Normalize episodes (`:129-137`) before skipping `!observers.length` (`bark-fill-reachability.test.mjs:286`). Order roots newest-first (`b.tick-a.tick||String(b.id).localeCompare(String(a.id))`). Hoist target scan (`:161-175`) out of `for (observer)` (one `speedReach`/root, narrow `witnessTargetsFor:64-74` to covered `entityIndex.collidables` + `entities.get(id)` for `threatIds`/`boundaryIds`, squared dist, cap 8). Check `d2<=rangeSq` in `canSee`; short-circuit `seesActor:150` to `(timely&&seesSource&&!root.release)`. Memoize LOS/pass by `${observer.id}|${target.id}|${ignoredId}`, decrement `losRemaining` only on cache-miss raycasts, break at `0`.
- **(e) Adventure bench rows (`bench-sim-fight.mjs`):**
  For `SCENE==='adventure'`+`PROFILE` (`:963-971`), copy `['sg02.syncStatic','physics.sweep.setup','plants','titles','world']` from raw `snap.systems` **before** `.filter(>=0.004)` (zero-defaulted) to `out.adventureRows`; print `adventure rows:` after `:1106` (`mean`, `p50`, `p95`, `max`, `calls`).

## Files owned and not to touch

**Owned (widen `jobs-v2.json` with `solidDressing.js`, `sg02DynamicBodyOwner.js`, `test/plants-activation.test.mjs`):**
`src/world/dressingTable.js`, `src/world/solidDressing.js` (~8L), `src/core/sg02DynamicBodyOwner.js` (~25L; re-anchor by symbol), `src/systems/world.js` (`:4862-4876`), `src/systems/machineWork.js` (`:6,:213,:322`), `src/systems/plants/plantsRuntime.js`, `src/combat/stuntWitnesses.js`, `scripts/bench-sim-fight.mjs` (`:963-971,:1101-1107`), `test/adventure-sim-early.test.mjs` (new), `test/plants-activation.test.mjs` (`:154-232`), 47-A golden via `scripts/reference.mjs record` if `check:sim` moves.

**Not to touch:** `src/core/physics.js`, `src/world/activityRuntime.js`, other `src/systems/plants/*.js`, `src/systems/titles.js`, `src/systems/alienEcology.js`, `src/systems/precursorMachines.js`, `src/combat/lineOfSight.js`, `src/sim/schedule.js`, `src/sim/budgets.json`.

## Steps

1. Run `git diff -- <owned>`; if `sg02DynamicBodyOwner.js` is dirty, use `bash scripts/fleet/own-commit.sh begin src/core/sg02DynamicBodyOwner.js` and re-anchor by symbol. Keep CRLF/LF.
2. Build (b), (c) (+ rewrite `plants-activation.test.mjs`), (d), (e) (+ `adventure-sim-early.test.mjs`).
3. Run checks, `check:sim` (re-record if moved; state in commit), and two `--scene=adventure --profile --hash` runs.

## Traps

- **Determinism:** key cadences/hashes/sorts/caps to `state.tick`, `state.simTime`, plant `name`, entity `id`, integer `losRemaining` - never wall time or `Math.random()`.
- **Saves:** no schema edits; `dirtyYawRows` is WeakMap state; zero `_flightPhaseAccumDt` on sector/world/save/rewind (never `simTime-lastRunAt` across sectors); keep null-proto normalization + primitive-episode replacement at 0 observers (`bark-fill-reachability.test.mjs:276-287`).
- **Moved dressing:** `markDressingRowPoseDirty` MUST bump `dressingPhysicsVersion` on translation (`automation.js:1645`) and `collides` flips (`solid-dressing-physics.test.mjs:209-223`) so `_syncProjectileBroadphase` sees it.
- **Spinning Rapier alignment:** `world-one-offs.test.mjs:214` passes `layer.statics` to `syncFromEntityLayers`; `dressingDirtyYawRowsForLayer` keeps Answering Buoy rotating without caller changes.
- **LOS cap & bench filter:** break at `losRemaining<=0` without zeroing unvisited counters; collect `out.adventureRows` before `.filter(>=0.004)`.

## Tests and checks

- **New `test/adventure-sim-early.test.mjs`:** (1) 60t spin on `oneoff_answering_buoy`: flat `dressingPhysicsVersion`, `0` `_reuseUnchangedStaticRecord` calls, Rapier + `sweepCollisionProxyInto` aligned; `markDressingRowPoseDirty` (`pos.x`/`collides`) bumps version + broadphase; `markDressingRowVisualDirty` bumps `table.version` only. (2) `plantsRuntime`: each active flight plant runs once/`STRIDE` ticks with conserved `dt`, deterministic phases, sector/save reset, 60 Hz Swarm, immediate `_eventHub`. (3) `stuntWitnesses`: skips `observerProfile` >450 WU, keeps 6-tick sampling, caps 32x8 burst at `<=MAX_LOS_CHECKS_PER_PASS` newest-first without wiping unvisited counters.
- **Rewrite `test/plants-activation.test.mjs:154-232`:** advance `state.tick`; assert each tick walks its `STRIDE` bucket of `expectedFor(flight,live)` in door order (full flight coverage/`STRIDE` ticks; Swarm 60 Hz).
- **Checks (no boots/browsers):** `node --check` edited files; watchdog (`pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1`, <=8/call) on B1 (`adventure-sim-early`, `solid-dressing-physics`, `world-one-offs`, `sfq-machine-work`, `plants-activation`, `plants-wiring`, `sim-step-budget-contracts`, `w3-fix-swarm-space`) and B2 (`pq146-narrative`, `r2-flt-02`, `bark-fill-reachability`, `pq-032-03-ng-plus-legacy`, `adventure-place-picture`, `seed-mt-02-ore-shotgun-title-4242`); `npm run -s check:sim` (if moved: `scripts/reference.mjs record --from test/47a.telemetry.save-v27.expected.json --reason "Adventure sim early slice" --ticket engine.adventure-sim-early`); two `bench-sim-fight.mjs --scene=adventure --profile --hash` runs. **Lead:** `node scripts/engine/behaviour-lock.mjs check --jobs=2`.

## Done means

Two `--scene=adventure --profile --hash` runs (3600t): `sg02.syncStatic` **`< 20` calls**; `plants` **`<= 0.20 ms` mean**; `titles` **`p95 <= 0.50 ms`**; **identical `hash`**; **mean reported**; watchdog, `node --check`, `check:sim` green (golden re-record in commit if moved).
