# BUILD BRIEF: rebuild.A-ai-core — one AI core: flat rows, one world view per tick, doctrine phases kept, one motor; the layered stack deleted

**Lane:** SIM. Replacement A, in five stages.

| stage | scope | hours |
|---|---|---|
| 1 | the core, plus Swarm rounds 1-12 | 6 |
| 2 | all of Swarm, plus the 60-ship number | 5 |
| 3 | Adventure combat | 6 |
| 4 | Adventure calm roles | 5 |
| 5 | delete the stack | 5 |
| | **total** | **about 27** |

Stages 1-2 are first-hour work. Stages 3-5 cover Adventure and the deletion.

**movesSim: true.** Which replays move:
- Stages 1 and 2 move the 14 Swarm and boss lock replays.
- Stages 3 and 4 move the 3 Adventure replays and the 47-A golden.
- Stage 5 moves nothing.

The lead re-records after each stage that moves something.

**dependsOn:** none.

**Invariants:**
- I13: AI runs in the AI slot, before flight.
- I29: one brain. See question 2.
- I9: the brood's light bodies stay as crowd-core rows and are not touched.
- TARGET.md:49: see question 1.

**Supersedes these plan jobs:**
- `F9-AI-LEASE`
- `F9-ONE-BRAIN`
- `gameplay.ai-steer-kernel`
- `gameplay.ai-perception`
- `gameplay.ai-behaviours-a`
- `gameplay.ai-squadbrain`

**Follow-ups on this core (not replaced):**
- `gameplay.ai-behaviours-b`. Its new scope is to fold the pack role script and the doctrine functions into one data table.
- `gameplay.ai-brood-rows`.
- `F9-FAUNA`.

## QUESTIONS FOR THE LEAD (each has a default the builder takes if no answer comes)

1. **TARGET.md:49 sends "steering motor, separation, time-sliced perception queries" to the crowd core (Rust). This brief keeps them in JS.**
   - **Op count at 60 ships per tick:**
     - grid build: 60 inserts;
     - neighbour tests: 60 rows × 9 cells × about 2 per cell, about 1,100 pair checks;
     - context steering: 60 × 16 slots × about 8 inputs, about 7,700 multiply-adds;
     - motor law: about 150 flops × 60, about 9,000.
   - That is about 20k flops in total, roughly 0.05-0.1 ms in V8 over Float64Arrays. Rust would save at most about 0.05 ms of it.
   - **Cost of moving it now:** the goal that steering flies is picked, row by row, by the doctrine phase functions, which are JS game design. Splitting across WASM adds a second copy of the goal state and a per-tick marshal.
   - Today's 7.23 ms is not arithmetic. It is object graphs, frozen allocations, per-hull port calls and unbounded scans (§2).
   - **Default: all JS.** Every row column is a fixed-stride Float64Array or Int32Array, the layout `CoreTransformTable` already uses (`src/core/crowdCore/coreTransformTable.js:17-28`). The steer and motor loops move into `engine/crowd-core` later only if `ai.steer` + `ai.motor` measure above 0.5 ms at `--crowd=60`.
   - **The lead amends TARGET.md:49 to:** "laid out core-ready; moves when its measured share at 60 ships exceeds 0.5 ms".

2. **I29 says "`ManeuverPlanner` as the motor".**
   - **Default:** the motor is the planner's control law, unchanged: `steerGoalControls`, `desiredAxes`, `yawRateTorqueFor` and `smoothControls` (`src/ai/maneuver.js:1109, 2099, 2017, 2048`).
     - Stages 1-4 import it in place.
     - Stage 5 moves it verbatim into `src/ai/core/motor.js`.
   - The planner's plan half (`maneuver.plan`, `maneuver.js:321` onward) is replaced by goal kinds (§3). The rest of the 2,248-line file is deleted in stage 5.
   - **The lead amends I29 to:** "the ManeuverPlanner control law as the motor".

3. **Decide cadence.**
   - Today the pack brain thinks:
     - every tick within 900 WU of the player;
     - every 2nd tick within 1,800 WU;
     - every 6th tick beyond that (`src/ai/pack/packBrain.js:55-56, 275`).
   - Stack hulls decide every 6th tick (`src/ai/steeringMotor.js:3`).
   - **Default:** keep both through a per-kind column, `decidePeriodNear`.
     - Pack kinds keep 1/2/6 by distance.
     - Doctrine kinds keep 6.
     - Every row rethinks at once on `projectile:hit` and `combat:tumbled`.
     - Steering runs every tick for every row.

4. **The admission seam while both brains exist.**
   - **Default:** the admission rule widens by stage.
     - Stages 1-2 admit `data.runCohort === 'survival'` for any kind with a behaviour row. This is the pack brain's own rule (`isPackCandidate`, `packBrain.js:106-119`), widened from 3 kinds.
     - Stage 3 admits every hostile combat hull.
     - Stage 4 admits every AI hull.
   - This is a data rule that dies in stage 4. It is not a switch.
   - Adventure has no survival-cohort hull, so Adventure replays cannot move in stages 1-2.

5. **Old saves taken mid-fight.**
   - **Default:** a version-1 tactical payload restores the stack's hulls as today, and core rows cold-start. The enemies of that one fight restart from their approach phase.
   - Saves taken from stage 3 on resume exactly (§3, Saves).

6. **The activity classifier's 1.01 ms leaves the AI bracket. It does not disappear.**
   - `ensureActivityClassified` (`src/world/activityRuntime.js:2599`) is world LOD work. Today the AI calls it first each tick (`src/systems/tacticalAI.js:839`), so its rebuild on every membership change is billed to AI.
   - The core never calls it:
     - Swarm rows ignore tiers, as the pack brain does today.
     - Adventure rows skip DORMANT bodies through `physicsBodyNativeReady` and use distance LOD.
   - The stack branch, which is the only AI caller, stops running once every AI ship is a core row (stage 1, §5).
   - From then on the rebuild is paid by the next tier reader: `src/systems/barkDirector.js:1161`, then `src/core/physics.js:770`.
   - **Default:** count the 1.01 ms honestly in the step mean, not as an AI win. Name incremental classification on spawn and despawn as the activity owner's next job. No manifest, registry or factory edit is needed.

## 1. What the player gets, and THE NUMBER

**What the player gets.**

A Swarm room of 19 ships spends 7.2 ms of every 16.7 ms tick deciding what the enemies do. Tactical AI is the largest single system in the sim step, ahead of physics at 5.65 ms. After this job, the same room costs under 1 ms and 60 ships cost under 3 ms. That is the headroom the horde needs: bigger rooms without frame drops.

The job also removes the AI's per-tick garbage. Every think builds and freezes a decision graph. At swarm12 that totals 2.02 MB allocated per tick and 87 garbage-collector pauses per minute (`.devshots/sim-bench/swarm12.json`, fields `allocation` and `gc`). The player feels those pauses as hitches.

Enemies fight the same. They keep:
- the same doctrines and phases;
- the same tells, at least 36 ticks before every dangerous attack;
- the same telegraph and mind events, and so the same barks;
- the same dodge tiers;
- the same withdraw at critical hull.

**THE NUMBER**

*Today*, from `.devshots/sim-bench/swarm12.json` (`systems[id=tacticalAI].msPerTick`):
- `tacticalAI` is 7.234 ms per tick (p50 6.96, p95 13.53, max 50.4).
- Scene: Swarm round 12, 19 ships on average (22 at most), 407 entities.
- Step mean is 24.65 ms (p95 39.75).

*Target:*
- ≤ 1.0 ms at swarm12, which is 7.2× faster;
- ≤ 3.0 ms at 60 AI ships;
- step mean ≤ 20.0 ms at swarm12.

*Commands:*
- `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile`, then read `systems[id=tacticalAI].msPerTick`.
- 60 ships: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile --crowd=60`.

About `--crowd`:
- It is added in stage 1, step 0.
- It is needed because no Swarm round fields 60 ships: `SWARM_CONCURRENT_MAX` is 30 and `SWARM_SPAWN_CAP` is 38 (`src/data/swarmMode.js:93, 96`).
- It is ported from `topUpShips` (`scripts/sim-crowd-stress.mjs:129-152`). It lifts `state.spawnBudget.max` to the crowd size and tops up through `materializeWaveBatch`, outside the timed bracket.
- Nobody has measured the 60-ship number at HEAD. The builder records it before touching src.

## 2. Why the current structure cannot get there (verified on HEAD 5eb670d1017, 2026-12-07)

**Working-tree state.**
- `src/systems/tacticalAI.js` (1,990 lines), `src/ai/*` and `src/systems/aiPorts.js` (2,617 lines) are clean in the working tree.
- `src/core/registry.js`, `src/runtime/nodeSystemFactoryTable.js` and `src/save/saveSystem.js` carry other agents' edits. Their cited lines were re-read with `git show HEAD:`.
- This brief edits none of the three. They import only `createTacticalAISystem`, `PRODUCTION_ENEMY_MIND_CONFIG` and the `aiPorts` object (`registry.js:84-85, 403, 668`, `nodeSystemFactoryTable.js:78, 293`), and all of those keep their names.

**Where today's 7.234 ms goes at swarm12** (profile sub-buckets from the same file), and where each piece goes:

| bucket (ms/tick) | today | after | what it is made of |
|---|---|---|---|
| `tacticalAI.pre` | 0.164 | 0.16 | `emitIncomingMassCue` walks all 398 physics bodies (`tacticalAI.js:96`). The same list is walked again by `packBrain._collectBodies` (`packBrain.js:353`) and `opticLaneBodies` (`aiFireIntent.js:315`). After: the cue's walk also fills the core's fast-body list, and the other two walks go. |
| `tacticalAI.classify` | 1.014 | 0 in AI (1.01 paid by the next tier reader; question 6) | `ensureActivityClassified` (`tacticalAI.js:839`): p50 0.016, p95 3.64, max 23. |
| `tacticalAI.pack` | 0.970 | in core | A second brain with its own grid (`packBrain.js:241-256`) and think. On off ticks it re-submits a fresh maneuver request (`retick`, `packBrain.js:1021`, called at `:277`). |
| `tacticalAI.squads` | 0.402 | 0 | `assignAutoSquadRecipes`, `stepSquadFrames` and `stepFodderCohorts` walk every ship every tick (`tacticalAI.js:914-916`). |
| `think.sensorBatch` | 1.500 | 0.12 (whole world view) | One sensor frame per thinking hull (`stack.js:207-225` → `aiPorts.js:442`). Each covers a 1,600 WU radius (`aiPorts.js:52`) and about 142 candidates, runs `isHostileForAI` per candidate (`aiPorts.js:1648`) and builds 25-field contact bases. 333,763 static-hazard contacts are visited only to be skipped: 77 % of them (`aiDiag.hazardContactsSkipped`). |
| `think.observe` | 0.166 | 0 | `PerceptionMemory.observe` copies each frame into a memory map (`src/ai/perception.js:51-135`). |
| `think.directorAndMind` | 0.370 | 0.02 | `EncounterDirector.update` (`stack.js:242`) plus the EnemyMind object pipeline per hull (`stack.js:262-277`). |
| `think.roster` | 0.356 | 0 | `_listSquads` walks every entity every tick (`aiPorts.js:667`). |
| `think.decisionsAndManeuvers` | 1.009 | decide 0.10 | `actions.list` → `select` → `executor.update` → `maneuver.plan` per thinking hull (`stack.js:417-433`), each returning a frozen object (`stack.js:235, 468, 616, 701, 827`). Off-slot ticks re-run `maneuver.plan` (`stack.js:307-337`). |
| `tacticalAI.apply` | 1.235 | fire 0.10, write 0.05 | Every tick, every decided hull re-runs its firing intent and five gates (`tacticalAI.js:958-973`). These include an O(ships²) friendly-lane scan (`aiFireIntent.js:203`) and an O(ships × bodies) optic scan (`:223`). The choreography and cohort drives then submit more requests (`tacticalAI.js:1103-1105`). |
| remainder | 0.03 | 0.03 | — |
| steering (inside the `aiPorts` system, 0.255) | — | 0.20 | Over 1,800 ticks: 48,567 accepted and 37,166 flushed maneuver requests, about 27 per tick (`aiDiag`). Each is a frozen Map entry (`aiPorts.js:402`), sorted (`:230`), then re-flown by `steeringMotor.js`. |
| **total `tacticalAI`** | **7.234** | **about 0.8 (gate ≤ 1.0)** | |

**Per-ship cost after the rebuild.**
- Per row: about 5 µs to decide, 10 µs to steer and 3 µs to fire.
- Fixed: about 0.15 ms, plus the 0.16 ms mass-cue walk.
- At swarm12 (19 rows) that is about 0.7-0.8 ms.
- At 60 rows it is about 1.4-1.7 ms, against a 3.0 ms gate.
- Cost stays linear because every query goes through a grid:
  - neighbours;
  - the fire lanes, as a cell walk along the segment;
  - hazards, from their own static grid.
- Nothing is O(rows²) and nothing walks the full entity list.

**The honest step total.**
- Tactical AI falls by about 6.4 ms.
- 1.01 ms of that moves to the next tier reader.
- The `aiPorts` flush falls by about 0.2 ms.
- So step mean goes from 24.65 to about 19.0-19.5 ms, before any garbage-collector gain.

**Why trimming fails.**

On 12-04, three agents trimmed AI and found the cost spread evenly with no single cut. The cost comes from the shape of the code.

There are eleven layers, each holding its own state map keyed by entity id:
1. sensor frames;
2. PerceptionMemory;
3. EncounterDirector;
4. SquadCommander;
5. EnemyMind;
6. ShipUtilitySelector;
7. BehaviorExecutor;
8. ActionPort;
9. CombatDoctrineRuntime;
10. ManeuverPlanner;
11. the maneuver port.

On top of that:
- Every pair of layers hands off a frozen object.
- There are two brains (pack and stack), each with its own grid and roster.
- There are four motors: the pack retick, the planner tail, `steeringMotor`, and the held-maneuver replay (`aiPorts.js:259-271`).
- Fire gates re-run at 60 Hz over unbounded scans.

Removing one layer leaves ten. Halving every layer still leaves 3.6 ms and the same garbage. Only one row per ship, one world view per tick and one write per ship gets under 1 ms.

## 3. The replacement (the design call; do not reopen)

**How a shipping game does it.**

Large-crowd action games run AI as data-oriented passes:
- One spatial query structure is rebuilt every frame.
- Agents live in flat arrays.
- Decisions are time-sliced: each agent thinks on its own staggered slot, and damage interrupts it early.
- Steering runs every frame against a held goal.
- Design behaviour lives in per-archetype tables.
- Each agent's controls are written once.

Context steering (interest and danger over 16 directions) is the standard local avoidance at crowd scale, and the pack brain already proved it here. Combat AI in the Halo and Destiny mould keeps authored phase machines per archetype: telegraph, commit, recover. This core keeps ours, the `combatDoctrine` phase functions, and the pack role script, and deletes the plumbing around them.

**The structure.**

There is one owner, `src/ai/core/`. It is stepped once per tick from the tactical AI system's existing slot, the I13 AI slot. `createTacticalAISystem` keeps its signature.

| file (new) | owns |
|---|---|
| `src/core/csrGrid.js` | The one origin-anchored counting-sort grid over typed arrays: `build(xs, zs, n)`, plus `queryRadius` and `walkSegment` into caller scratch. Cells are 160 WU, the pack brain's `GRID_CELL` (`packBrain.js:57`). `F2-GRID` later moves the other readers onto it and deletes `src/core/spatialHash.js`. |
| `src/ai/core/worldView.js` | The per-tick world view (below), and `frameFor(row)`. `frameFor` is the one pooled perception frame, in the `liveFrameFor` shape `{ self, contacts }`. I29's "one PerceptionService". |
| `src/ai/core/brain.js` | The row table, admission and free, and the per-tick passes. |
| `src/ai/core/geometry.js` | Maps goal kinds to a goal point, flags and a face mode. |
| `src/ai/core/steer.js` | Context steering: 16 slots, interest and danger. Ported from `src/ai/pack/contextSteering.js`. |
| `src/ai/core/packScript.js` | The pack role script (approach, windup, strike, recover), ported from the pack think (`packBrain.js:449-849`). |
| `src/ai/core/fire.js` | The fire gate on grid lanes. |
| `src/ai/core/actions.js` | Starts combat actions (mine drop, dodge, boost, ram fuse, specialist verbs). It calls the same combat action owner that `sg03ActionPort.start` calls today. |
| `src/ai/core/save.js` | The version-2 tactical payload, from stage 3. |
| `src/ai/core/motor.js` | Stage 5 only. `steerGoalControls` and its helpers move here verbatim from `maneuver.js`, with `controlFromManeuver` from `aiPorts.js:1172`. |
| `src/data/aiBehaviours.js` | The behaviour table: one row per enemy kind. It absorbs `src/data/packArchetypes.js` row for row (same field names and numbers). It then gains the doctrine kinds (stages 1-2), the fodder-cohort formations (stage 3), the squad-frame recipes and calm roles (stages 4-5), and `IDENTITY_WING_ROLE` and `MANEUVER_SPEED_CAPS` (stage 5). Every phase name and telegraph name stays exactly as it is today. |

**Two phase machines, both kept as they run today.**
- The pack kinds (`wasp_swarmer`, `detonator_dart`, `choir_zealot`) run `packScript.js` with their archetype rows' windup, strike and recover ticks. Their stock doctrine ids are not dispatched today and are not dispatched here.
- Every other kind runs its combat doctrine through `stepCombatDoctrine`, described next.
- Folding the two into one data table is the `gameplay.ai-behaviours-b` follow-up.

**The doctrine call.**

`CombatDoctrineRuntime.update` (`combatDoctrine.js:397-523`) does more than dispatch. In order, it:
1. checks eligibility;
2. picks the target (`selectDoctrineTarget`, `:340`);
3. recreates the record when the doctrine, target or flight profile changes;
4. copies the self flags;
5. applies the grudge hold, the no-target reset, the disabled-target egress and the pressure break;
6. calls the update function for its doctrine (`:492-519`);
7. tracks the egress point;
8. returns `snapshot()`.

Stage 1 splits steps 1-7 out, unchanged, into an exported function: `stepCombatDoctrine(record, { seed, tick, entityId, doctrineId, perception, directive, disabledNonlethalTargetId }) → record | null`.

- **The stack keeps working unchanged.** The class's `update` becomes three lines: look up, call the function, store, then return `snapshot(...)`. The stack path is bit-identical.
- **The core calls the same function** with the row's record and the row's pooled frame. The record is recreated only where `update` recreates it today.
- **The frame must carry what the doctrine code reads.** That code reads only `perception.self` and `perception.contacts` (`git grep -n "perception\." -- src/ai/combatDoctrine.js`). The `self` fields it uses are found with `git grep -n "self\.[a-zA-Z]*" -- src/ai/combatDoctrine.js`, and `frameFor` fills exactly those. They include `pos`, `vel`, `rot`, `radius`, `ai`, `activity`, `factionBehavior`, `swarmTellFloor`, `swarmHunt`, `ramAuthorized` and `noFireResponseWindowS`.
- **Contacts come from a grid query.** They are the ships in the grid query within sensor radius, row or not, written into pooled `POOLED_SENSOR_CONTACT` records with `copySensorContactFields` (both exported from `src/ai/perception.js`). So target picking covers non-row targets such as a raided hauler, a law hull or the player, with no extra rule.
- **Stage 5 deletes the class and `snapshot()`.** `stepCombatDoctrine`, `CombatDoctrineId`, the per-doctrine update functions and the tell constants stay.

**The world view, built once per tick and read by every pass.**
- **Ship columns** for every ship in `indexedShipLikeScan(state)` (rows, other AI ships and the player):
  - `x`, `z`, `vx`, `vz`, `rot`, `radius`;
  - `team` and `rowIndex` (-1 if the ship is not a row);
  - for rows, `hostileToPlayer`, from one `isHostileForAI(state, row, player)` call per row per tick.
- **The ship grid** over those columns.
- **The static hazard grid:** stations, asteroids, props and dressing. These were 77 % of today's sensor candidates.
- **The fast-body list:** rocks, wrecks and thrown hulls above the dodge speed. It is filled by the mass cue's existing walk (`tacticalAI.js:96`), which leaves the cue's own output byte for byte unchanged. It feeds dodge and the danger map.
- **Flights:** pack and wing membership, centroid and leader. This is the pack brain's `_buildFlights` (`packBrain.js:315`), with formations added in stages 3-4.
- **The player fix.**

**Row layout.**

Rows are structure-of-arrays with capacity 128. Capacity doubles at admission, never during a tick. There is no attacker cap (R15, R19).

*Int32Array columns:*
- `slot`, the transform-table slot;
- `kind`, the behaviour row;
- `doctrine`;
- `mode`, one MODE enum: COMBAT, CALM, FLEE, LEASED or SCRIPTED. This is F9-AI-LEASE's enum;
- `phase`;
- `nextDecideTick` and `decidePeriod`;
- `goalKind` and `goalFlags` (the `STEERING_GOAL_FLAG` bits, `maneuver.js:1023`);
- `targetRow`;
- `lastSeenTick`;
- `actionReadyTick[3]`;
- `side`.

*Float64Array columns:*
- `goalX`, `goalZ`, `goalTargetX`, `goalTargetZ`;
- `lastSeenX`, `lastSeenZ`;
- `fear`;
- `hash`;
- the motor's carried state: the heading differentiator, the reversal memory, and smoothed thrust, strafe and turn.

*Persistent per-row objects,* allocated once at admission and then overwritten in place:
- `entity`, a reference;
- `targetEntity`, a reference that holds non-row targets;
- `record`, the doctrine record;
- `frame`, the pooled perception frame;
- `view`, a decision-shaped object (`entityId`, `combatDoctrine {phase, targetId, aimCommit}`, `directive {objective}`). It lets the verb modules that take a decision keep working without allocating: `kilnbackDecision`, `palletJackDecision`, `applyEliteChargeTell` (`tacticalAI.js:1184`) and `committedLaneFireHeld` (`:1289`);
- `control`, the object handed to `writePhysicsControl` (`src/core/physicsAuthority.js:176`).

Variety comes from `hashUnit(seed, id, salt)`, as in `packBrain.js:127`. There are no RNG draws. Rows keep admission order.

**The per-tick passes, all inside `tacticalAI.update`.**
1. **World view build.**
2. **Admission deltas.** These come from `entity:spawned` and `entity:destroyed` queued since the last tick, plus occupant-generation checks. A freed row's index goes back on a free list.
3. **Decide,** for each row whose `nextDecideTick` has arrived or which is marked urgent:
   1. run `packScript` or `stepCombatDoctrine`;
   2. run EnemyMind's pure `updateMorale` and `choosePlan` (`src/ai/enemyMind/decision.js:7, 53`);
   3. call the kind's verb hooks: shove panic, vent press, egress exit, specialist counterplay, mine-layer verb, PD screen and capital boss orders;
   4. map phase to goal kind, then goal kind to a goal point;
   5. update target memory;
   6. start every action whose `actionReadyTick` has passed;
   7. write the stamps that other systems read: `ai.doctrinePhase` and `ai.telegraph`, plus the `ai:telegraph` and `ai:mind:*` events, at the same tick and with the same kinds as today.
4. **Steer,** every row, every tick:
   - context steering over the ship grid (separation, flow, cohesion, side) and the hazard grid (danger);
   - then the motor law on the held goal, from the live pose.
5. **Fire,** only for rows in a fire phase:
   - check the target is alive and hostile;
   - check the friendly lane by walking the ship grid's cells along the segment from self to target and testing only the mates in those cells;
   - check the optic lane with the same walk over the hazard grid;
   - write the fire-intent fields that `applyAIFiringIntent` writes today (`aiFireIntent.js:44`).

   A dead target, or a mate entering the lane, still revokes fire on the same tick.
6. **Write.** One `writePhysicsControl(entity, row.control)` per row that is not LEASED, in row order. There is no request queue, no held replay and no frozen object.

**The stack while it still exists (stages 1-4).**
- Its whole branch at `tacticalAI.js:839-1109` runs only when at least one live AI ship is not a core row. That branch covers the classify call, the quiet latch, squads, `liveStack.update`, apply, the choreography and cohort drives, and body launches.
- The early-out applies only while the core holds rows, so Adventure in stages 1-2 runs exactly as today.
- The counterplay drive and egress-exit pass keep running ahead of the early-out (`tacticalAI.js:845-880`, gated by their own stamps).
- The stack's roster skips `ai.coreOwned`.

**Goal kinds** (`geometry.js`):
- PASS (gun pass);
- RAM;
- HOLD;
- SCREEN (ward link);
- LAY (mine wake);
- ATTACH (tether);
- BROADSIDE (capitals);
- SCORE (attack run on a point).

Stage 4 adds TRAVEL, PATROL, MINE, ESCORT and FLEE.

**Caches, and the event that invalidates each:**

| cache | lives in | invalidated by |
|---|---|---|
| ship grid and ship columns | world view | rebuilt every tick (20-60 inserts, cheaper than tracking moves) |
| static hazard grid | world view | a change of `entityIndexPhysicsStaticVersion`: a rock broken, a station spawned, a sector load |
| fast-body list | world view | refilled every tick by the mass cue's walk |
| flights and formations | world view | row admission or free, a change to the `squadFrameId` or `cohortRecipe` stamp, or the leader's death |
| transform column references (`state.transforms.pos.x` and the rest) | world view | re-read at the top of every tick (six property loads), never held across ticks. `CoreTransformTable.evict()` re-carves them when another GameState takes the core (`coreTransformTable.js:77-105`). Core linear memory never grows (`src/core/crowdCore/loader.js:2`), so nothing else detaches them. |
| row membership | brain | `entity:spawned`, `entity:destroyed`, or an occupant-generation change. A recycled id never inherits a row. |
| kind and doctrine binding | row | `ai.combatDoctrineId`, compared by identity at each decide. This catches switches such as the last-three `pack_pursuit` (`swarmMode.js:369-371`). |
| target memory (`lastSeen*`) | row | refreshed on each decide that sees the target; dropped after 300 ticks unseen (today's `memoryTicks`, `perception.js:40`) |
| steering goal | row | the next decide, a lease claim (mode LEASED), or the row being freed |
| `hostileToPlayer` | world view | recomputed every tick, one call per row |
| pooled perception frame | row | refilled at each decide for that row, and on each `liveFrameFor` call for that ship |

**Outside callers keep their APIs, as thin facades over the core.**

*`helpers.aiManeuver.request`, `claimActivity` and `captureActivity`.* Callers:
- `src/data/encounters/344-opening-hauler-raid.js:372`;
- `358-the-press-camp.js:125-147`;
- `src/systems/encounterScripts.js:1731`;
- `ilexArk.js:286-294`;
- `redKite.js:212-241`;
- `shipControlTransfer.js:90, 156-157`;
- `src/testing/formationRig.js:250`;
- `motionScenarios.js:1662`.

Through stage 3 the facade is the existing port. From stage 4 it writes a SCRIPTED goal, or LEASED mode, on the hull's row, and the core flies it.

*`helpers.aiSensors.liveFrameFor`.* Callers:
- `nemesis.js:150, 325`;
- `redKite.js:234`;
- `ilexArk.js:289`;
- `cinderglassJob/interception.js:58`.

From stage 1 it is answered by `worldView.frameFor`, in the same frame shape.

*Counterplay* keeps its own decide and policy, including occlusion and the 12-tick reaction delay (`src/ai/counterplay/ADAPTER.md`). In stage 5 it moves to flying through core goals.

**What moves into Rust/WASM:** nothing in this rebuild (question 1). Everything stays in JS, laid out core-ready.

**Saves** (from stage 3).

The `tacticalAI` section (`src/save/sectionTable.js:148`) serializes:
`{ version: 2, tick, seed, rows, bindings, stack }`
- `rows` holds a fixed field list per row:
  - entity id, kind and doctrine id;
  - the doctrine record's own fields;
  - `phase`, the timers, `targetId`, `lastSeen*` and `fear`;
  - the goal, the action ready ticks, and the motor's carried state.
- `stack` holds the stack's own `captureTacticalRuntime` payload (`src/ai/tacticalRuntimeSave.js:188-215`) until stage 5 deletes the stack.
- `bindings` keeps today's shape and covers both halves, so the id remap at `saveSystem.js:7703-7716` is untouched.

Restore goes through the existing `restoreRuntime` (`tacticalAI.js:621`):
- A version-2 payload restores both halves.
- A version-1 payload, which is every save from before stage 3, restores the stack half as today, and core rows cold-start. Each one decides within 6 ticks.
- A save written after stage 5 never carries `stack`.

The `enemyMind` section (`sectionTable.js:147`):
- It keeps its key and position. The envelope checksum depends on section order (`sectionTable.js:149-153`).
- From stage 5 it writes `null`, and restore sets `state.enemyMind = null`. `saveSystem.js:7556-7561` (HEAD) already accepts `null`.
- Version-1 contents from old saves load and are then dropped.

## 4. Files owned, and files not to touch

**Owned:**
- `src/ai/core/*` (new);
- `src/core/csrGrid.js` (new);
- `src/data/aiBehaviours.js` (new);
- `src/systems/tacticalAI.js`;
- `src/ai/combatDoctrine.js`, `src/ai/stack.js`, `src/ai/maneuver.js` and `src/ai/steeringMotor.js`;
- `src/ai/enemyMind/port.js` (stage 5: becomes the publisher only);
- `src/ai/perception.js`, `src/ai/index.js` and `src/ai/counterplay/*`;
- `src/systems/aiPorts.js` and `src/systems/aiFireIntent.js`;
- every file this brief deletes;
- `scripts/bench-sim-fight.mjs`;
- the tests in §8.

**Touched by named edits only:**
- `src/ui/map/tacticalMapGrammar.js`: in stage 1, the `PACK_ARCHETYPES` import moves to `aiBehaviours.js`.
- `src/ui/targetPanel.js`: in stage 5, the `IDENTITY_WING_ROLE` import moves.
- `src/systems/lawSecurity.js`: in stage 5, the `MANEUVER_SPEED_CAPS` import moves.
- `src/testing/motionScenarios.js`: in stage 5, the `SQUAD_RECIPE_INTERCEPTOR_SCISSORS` import moves.
- The stage-4 facade callers listed in §3: `ilexArk.js`, `redKite.js`, `formationRig.js` and `motionScenarios.js`.
- `src/ui/gameGraphModules.js` and `src/ui/gameGraphWaves.js`: these are generated. In every stage that deletes a module, regenerate them with `node scripts/gen-game-graph-waves.mjs` and confirm with `--check`. Never edit them by hand.
- `package.json` scripts and `scripts/engine/ratchets.json`: stage 5 only (§5). `ratchets.json` has another agent's edits, so commit only your own hunk.

**Not to touch:**
- `src/core/registry.js`, `src/runtime/nodeSystemFactoryTable.js` and `src/save/saveSystem.js`. They are dirty, and nothing here needs them.
- `src/runtime/authoritativeSystemManifest.js`.
- `engine/crowd-core`.
- `src/world/activityRuntime.js`.

## 5. Stages (each lands alone; the game works after each)

### Stage 1: the core, plus Swarm rounds 1-12 (6 h)

**Steps**

0. **Bench (20 min).**
   1. Add `--crowd=N` (§1).
   2. Record at HEAD:
      - swarm12 `tacticalAI`, step mean and allocation;
      - `--crowd=60` `tacticalAI` and step mean;
      - `--scene=adventure` `tacticalAI`.
   3. Write these under "Review folded".

1. **First commit, by minute 90 (the 90-minute rule).**
   1. Write `csrGrid.js`, `worldView.js`, `brain.js`, `steer.js`, `packScript.js`, `geometry.js` (PASS, RAM, SCREEN) and `fire.js`.
   2. Port the three pack kinds to rows in `aiBehaviours.js` with identical numbers.
   3. The core replaces `pack.step` (`tacticalAI.js:899-905`).
   4. The stamp `ai.coreOwned = true` replaces `ai.packBrain = true` (`packBrain.js:297`) at its four readers:
      - `fodderCohort.js:72`;
      - `squadFrame.js:74`;
      - `aiPorts.js:688`;
      - `tacticalAI.js:1542`.
   5. The motor is `steerGoalControls`, imported in place from `maneuver.js`.
   6. `tacticalMapGrammar.js` imports from `aiBehaviours.js`.
   7. Delete `src/ai/pack/packBrain.js`, `src/ai/pack/contextSteering.js` and `src/data/packArchetypes.js`.
   8. Regenerate the game graph.

2. **Extract the doctrine function.** Split `stepCombatDoctrine` out of `CombatDoctrineRuntime.update` (§3) as a pure refactor; the stack path stays bit-identical. Then add rows for the other round 1-12 kinds, each with its stock doctrine (`src/data/enemies.js` plus `ENEMY_DOCTRINE_OVERRIDES`, `src/data/combatDefs.js:683-699`):

   | kind | doctrine |
   |---|---|
   | `reaver_pirate` | `interceptor_flyby` |
   | `mine_layer_jackal` | `mine_layer_wake` |
   | `lancer_sniper` | `ranged_disengager` |
   | `warden_escort` | `escort_screen`; reads `perception.contacts` for its ward |
   | `corsair_raider` | `shield_breaker`; elite |
   | `quiet_ghost` | `ranged_stalker` |

   - Admission becomes "survival cohort, and has a row".
   - Keep the exclusions for boss, nemesis, `missionTag`, counterplay and the choir singer.
   - Drop the elite exclusion (`packBrain.js:116`) for kinds that have a row.
   - Add the LAY, HOLD and SCORE goals, plus `actions.js`.
   - Route `liveFrameFor` through `worldView.frameFor`.

3. **Fire gate on grid lanes for core rows.** The per-tick revalidation (`tacticalAI.js:958-973`, `revalidateCachedAIFiringIntents` at `:1147`) never sees a core row.

4. **The stack early-out (§3).** The stack branch does not run while the core holds rows and no live AI ship falls outside the core. The core keeps the count of non-core AI ships from the same admission events.

5. **Fast-body list.** The mass cue's walk also fills the fast-body list, and the cue's output is unchanged.

**Files**
- Created:
  - `src/core/csrGrid.js`;
  - `src/ai/core/` `worldView.js`, `brain.js`, `steer.js`, `packScript.js`, `geometry.js`, `fire.js` and `actions.js`;
  - `src/data/aiBehaviours.js`;
  - `test/ai-core-world-view.test.mjs`, `test/ai-core-swarm.test.mjs` and `test/ai-core-fire-gate.test.mjs`.
- Changed:
  - `src/systems/tacticalAI.js`, `src/systems/aiPorts.js` and `src/ai/combatDoctrine.js`;
  - `src/ai/fodderCohort.js` and `src/ai/squadFrame.js` (one predicate each);
  - `src/ui/map/tacticalMapGrammar.js`;
  - the generated graph files;
  - `scripts/bench-sim-fight.mjs`.
- Deleted:
  - `packBrain.js` (1,085 lines), `contextSteering.js` (131) and `packArchetypes.js` (72). Their only other importers are each other, `tacticalAI.js`, `tacticalMapGrammar.js` and the generated graph.
  - Every test that pins their shape (`git grep -l "packBrain\|contextSteering\|packArchetypes" -- test`).
  - `test/wsb-feel-responsiveness-pack.test.mjs` is rewritten against the core, not deleted.

**Checks**
- `node --test` through `node scripts/test-kit/own-tree.mjs --own=<stage files> -- …`.
- `npm run -s check:sim`: the 47-A golden stays exact.
- `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/rebuild-A1`, run twice:
  - the 3 `adv-*` replays stay exact;
  - the 14 `swarm-*` and `boss-*` replays move, and match each other run to run.

**Expected**
- swarm12 `tacticalAI` ≤ 1.0 ms (about 0.8). In swarm12 every AI ship is now a core row, so the stack branch does not run.
- Step mean ≤ 20.0 ms.

### Stage 2: all of Swarm on the core, and the 60-ship number (5 h)

**Steps**
1. Add rows for the wave 13-30 kinds:

   | kind | doctrine | goal |
   |---|---|---|
   | `customs_cutter` | `interceptor_flyby` | |
   | `pd_screen_escort` | `escort_screen` | |
   | `patrol_lawman` | `interceptor_flyby` | |
   | `tether_control_raider` | `tether_control_raider` | ATTACH |
   | `bruiser_brawler` | `brawler_commit` | |
   | `field_anchor_controller` | `field_anchor_controller` | |

2. Bring the choir singer onto the core, with its ward link on SCREEN. `packBrain.js:113-115` used to exclude it.
3. Bring `dreadnought_boss` onto the core:
   - doctrine `capital_broadside`, on BROADSIDE;
   - `capitalBossOrders.js` is called from decide.
4. Delete every survival-only branch left in the stack path. List them with `git grep -n "runCohort\|swarmHunt\|swarmTellFloor\|packBrain" -- src/ai/stack.js src/ai/combatDoctrine.js src/systems/tacticalAI.js src/systems/aiPorts.js`.
   - `swarmTellFloor` becomes a row column.
   - Its 36-tick floor is unchanged.
5. Add the I29 40-ship crowd test.

**Files**
- Created: `test/ai-core-crowd-40.test.mjs`. It checks I29's "no frozen ship, no spectator, no friendly collision", plus "every strike is preceded by at least 36 telegraph ticks".
- Changed: `src/data/aiBehaviours.js`, `src/ai/core/*`, `src/systems/tacticalAI.js`, `src/systems/aiPorts.js` and `src/ai/combatDoctrine.js`.
- Deleted: the survival-only branches and their tests. These are lines of code; no whole file goes.

**Checks:** as in stage 1.
- The Swarm and boss replays move again.
- The `adv-*` replays and 47-A stay exact.

**Expected**
- swarm12 ≤ 1.0 ms.
- `--crowd=60` ≤ 3.0 ms.
- Step mean ≤ 20.0 ms.
- Allocation ≤ 1.0 MB per tick. This is a hint, not a gate.

### Stage 3: Adventure combat on the core (6 h)

**Steps**
1. Widen admission to every hostile combat hull. Add rows for:
   - `interceptor_flyby`, `brawler_commit`, `ranged_disengager`, `ranged_stalker`;
   - `scissorwake` (its update reads `perception`);
   - `shield_breaker`, `mine_layer_wake`;
   - `capital_broadside`, `_tollman` and `_ala`.
2. Fodder cohort formations become data. The recipes (`fodder_crescent`, `fodder_river` and the rest) become formation rows in `aiBehaviours.js`: slot offset from the leader, slot order and break rule. The world view's flights assign the slots.
   - Tokens may assign lanes and slots. They never grant or deny permission to attack (I29).
   - Squad-frame recipes for combat squads are read from `squadFrame.js`'s exported tables until stage 5 moves them.
3. Senses become row columns: `senseRadius` (R15), `alertTick`, `leashX`, `leashZ` and `leashR`. They are ported from `src/ai/adventureSenses.js`; its HUD read helpers stay.
4. The EncounterDirector stays one instance, still on the stack. The core reads its published pressure and breather. Stage 5 moves the instance into the core.
5. Save version 2 (§3).

**Files**
- Created: `src/ai/core/save.js` and `test/ai-core-save.test.mjs`. The test covers two cases:
  - loading a fixture save whose `tacticalAI` section is version 1 works, and every hull flies within 6 ticks;
  - a fight saved at tick 600 and reloaded produces the same digest as the continuous run through tick 900.
- Changed: `src/ai/core/*`, `src/data/aiBehaviours.js` and `src/systems/tacticalAI.js`.
  - `stepFodderCohorts`, `driveCohortMembers`, `gatherCohorts` and `markCheapCohortMembers` go.
  - `stepSquadFrames` and `driveChoreographyMembers` go for core rows.
- Deleted:
  - `src/ai/fodderCohort.js` (1,590 lines). Its only importers are `tacticalAI.js` and `scripts/scratch-genie-packets.mjs`.
  - `scripts/scratch-genie-packets.mjs`.
  - The fodder-cohort tests.

**Checks:** as before.
- The 3 `adv-*` replays and the 47-A golden move; the lead re-records them.
- The Swarm replays stay exact.

**Expected:** `--scene=adventure` `tacticalAI` ≤ 1.5 ms. Today it is about 4.2 ms plus classify (`plans/first-hour/design/neon-adv-sim.md:10-12`). The step-0 figure replaces that estimate.

### Stage 4: Adventure calm roles on the core (5 h)

**Steps**
1. Add rows for traffic, haulers, patrols, miners and escorts, and for fleeing traders (`alwaysFlee`, `defensiveOnly`). They use the goal kinds TRAVEL, PATROL, MINE, ESCORT and FLEE, taken from the utility actions in `ACTION_DEFS` (`src/data/combatDefs.js:96`).
2. Leases:
   - `npcJobs` `claimControl` / `releaseControl` and `aiManeuver.claimActivity` / `captureActivity` set the row to LEASED, and the write pass skips LEASED rows.
   - `crewResponseOwnsFlight` and `ceresTenderOwnsFlight` (`aiPorts.js:239-246`) become LEASED claims at their source.
3. `ilexArk`, `redKite`, `formationRig` and `motionScenarios` stop running `ManeuverPlanner`. They set a SCRIPTED goal through the facade instead.
4. Add the I29 harbour test: calm traffic, no collisions, alert and leash.

After this stage no hull reaches the stack. Its branch never runs, and the classify call leaves AI in Adventure as well.

**Files**
- Created: `test/ai-core-harbour.test.mjs`.
- Changed:
  - `src/ai/core/*` and `src/data/aiBehaviours.js`;
  - the `aiManeuver` facade in `src/systems/aiPorts.js`;
  - `src/systems/ilexArk.js` and `src/systems/redKite.js`;
  - `src/testing/formationRig.js` and `src/testing/motionScenarios.js`.
- Deleted: no whole file.

**Checks:** as before. The Adventure replays move again, and the lead re-records them.

**Expected:** `--scene=adventure` `tacticalAI` ≤ 1.0 ms.

### Stage 5: delete the stack (5 h)

**Steps**
1. Move the motor law and its helpers verbatim into `src/ai/core/motor.js`, together with `controlFromManeuver` (`aiPorts.js:1172`).
2. Move these into `aiBehaviours.js`, and update their one importer each:
   - `MANEUVER_SPEED_CAPS` (importer: `lawSecurity.js`);
   - `IDENTITY_WING_ROLE` (importer: `targetPanel.js`);
   - `SQUAD_RECIPE_INTERCEPTOR_SCISSORS` and the squad-frame recipe tables (importer: `motionScenarios.js`).
3. Move the EncounterDirector instance into the core. Its math in `src/ai/director.js` stays.
4. `enemyMind/port.js` stops importing `runtime.js`. It becomes the `ai:mind:*` publisher only. `enemyMindAllowsFire` and `SPECIALIST_DOCTRINES` move into the core.
5. Cut the `aiPorts` sensor, roster and maneuver-queue sections. The `aiPorts` system object stays, with the `liveFrameFor` and `aiManeuver` facades: about 150 lines.
6. Cut `tacticalAI.js` down to the system shell: create, update, save, restore and listeners, about 300 lines. It keeps exporting `createTacticalAISystem` and `PRODUCTION_ENEMY_MIND_CONFIG`.
7. Counterplay flies through core goals: `live.js`, `adapterPatch.js`, `decide.js` and `policies.js` stop importing `steer.js`.
8. Remove `PerceptionMemory` and its snapshot code from `perception.js`. Keep `targetIdentityGeneration`, `suppressDefeatedLock`, `copySensorContactFields` and `POOLED_SENSOR_CONTACT`, which six other files import.
9. Remove `CombatDoctrineRuntime` and `snapshot()` (§3).
10. Clean up scripts:
    - Delete `scripts/check-sg06-intake.mjs`, `check-sg06-production-ports.mjs`, `check-sg06-live-tether-resilience.mjs` and `check-sg06-maneuver-stability.mjs`.
    - Remove their `package.json` entries: `check:sg06:intake`, `:production-ports`, `:tether-resilience` and `:tether-break`. The tests that `check:sg06:intake` also ran stay in the plain test set.
    - `check-sg06-production-ports.mjs` has another agent's edits, so delete it by path at commit time.
    - Rewrite these imports against the core, without deleting the scripts:
      - `scripts/check-overnight-playable.mjs`, because it is a `check:strict` gate;
      - `check-wingmen.mjs`;
      - `check-ai-movement-doctrine.mjs`;
      - `sim-doctrine-audit.mjs`.
    - Drop the `sg03ActionPort` entry from `scripts/engine/ratchets.json` (your own hunk only).
11. Regenerate the game graph.

**Files**
- Created: `src/ai/core/motor.js`.
- Changed: everything named in the steps, plus `src/ai/index.js`.
- Deleted, 13 files:

  | file | lines |
  |---|---|
  | `src/ai/maneuver.js` | 2,248 (the biggest) |
  | `src/ai/squadFrame.js` | 1,247 |
  | `src/ai/squad.js` | 1,123 |
  | `src/ai/stack.js` | 899 |
  | `src/ai/shipDecision.js` | 602 |
  | `src/ai/sg03ActionPort.js` | 434 |
  | `src/ai/enemyMind/runtime.js` | 325 |
  | `src/ai/tacticalRuntimeSave.js` | 306 |
  | `src/ai/enemyMind/observation.js` | 139 |
  | `src/ai/steeringMotor.js` | 115 |
  | `src/ai/enemyMind/adapter.js` | 89 |
  | `src/ai/counterplay/steer.js` | 73 |
  | `src/ai/inspection.js` | 37 |

  Also deleted: about 1,500 lines of `aiPorts.js`, about 1,700 lines of `tacticalAI.js`, the four `sg06` scripts, and the tests that pin deleted shapes.

  Every deleted file's importers in `src`, `scripts` and `package.json` were listed (`git grep -l -E "[/']<name>\.js['\"]" -- src scripts package.json`), and each one is deleted or changed in this stage. Repeat that grep before committing.

**Checks:** as before. **Nothing moves.** This stage is pure deletion, so a moved hash is a bug in the stage.

**Expected**
- swarm12 ≤ 1.0 ms.
- `--scene=adventure` ≤ 1.0 ms.
- `--crowd=60` ≤ 3.0 ms.
- Step mean ≤ 20.0 ms.

**Totals**
- 17 source files deleted, about 10,500 lines.
- About 3,500 more lines cut from `aiPorts.js`, `tacticalAI.js` and `combatDoctrine.js`.
- About 2,000 new lines in 11 new files.
- One brain, one grid, one motor and one write per ship.

## 6. Kill rule (after stage 1)

Run `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile` once at the stage-1 commit.

The kill rule trips if any one of these holds:
- `tacticalAI` is above 2.0 ms (today 7.23).
- Step `meanMs` did not fall by at least 3.0 ms (today 24.65, so it must be ≤ 21.6).
- Any `adv-*` lock replay or `check:sim` moved. In stage 1 nothing Adventure runs has changed behaviour, so this is a hard bug signal:
  - the doctrine split is a pure refactor;
  - the early-out needs core rows;
  - the cue walk's output is unchanged.
- A `swarm-*` replay is not deterministic run to run.

When it trips:
1. Revert the stage-1 commit, touching only its own paths.
2. Write two lines under "Review folded": which `tacticalAI.*` sub-bucket kept the time, and why.
3. The lead changes the approach. The budget is not extended. For example, the lead might move steer and motor into Rust (question 1), or find that the cost sat in fixed per-tick scans rather than per hull.

The 90-minute rule still applies to step 1.

## 7. Risks and traps

**Determinism.**
- Which replays move:
  - stages 1-2: the 14 Swarm and boss replays: `swarm-r1` through `r4`, `swarm-chain`, `swarm-restart`, `swarm-tether-throw`, `swarm-r12-tape`, and the six `boss-*`;
  - stages 3-4: `adv-47a`, `adv-econ-mining`, `adv-sector-traffic` and the 47-A golden;
  - stage 5: none.
- After each stage, the lead re-records the moved set. The test is "plays the same":
  - deterministic run to run;
  - no crash;
  - event and population digests close to before.
- The core uses only `state.simTime` and `state.tick`, never `Math.random`. Variety comes from `hashUnit`.
- Row and grid order are stable, and float sums run in a fixed loop order.
- Record and check in `.devshots/lock/rebuild-A<n>`. Copy goldens only at commit, after confirming `git log -1 -- design/program/engine/replays` has not moved.

**Saves.**
- From stage 3 the tactical payload is version 2, and the stack half nests inside it until stage 5.
- A version-1 payload restores the stack half, and core rows cold-start.
- The `enemyMind` key stays and writes `null` from stage 5.
- `saveSystem.js` does not change.
- `test/ai-core-save.test.mjs` covers an old save that has the section present.

**What the player might notice.**
1. Former stack kinds now steer every tick with context steering against packmates and hazards. They separate more cleanly and stop clipping friends, which is the intent.
2. AI controls are now written in the AI slot, before flight, as I13 orders. Today the `aiPorts` flush writes them after `flightSlot` (`PRODUCTION_UPDATE_ORDER`, `src/runtime/authoritativeSystemManifest.js:160-161`). If flight reads AI commands, this removes a one-tick lag; that change is part of the Swarm re-record.
3. Adventure formation shapes (stage 3) are rebuilt from recipe data. A V or a crescent must still read as one. The lead judges this with one look at the stage-3 batch play.
4. Old saves taken mid-fight restart that fight's approach.
5. Fire stays gated at 60 Hz for rows that are firing, so shot timing does not change.

**Most likely sinker: the call sites shaped around decision objects, and the outside port users.**
- `tacticalAI.js` hands frozen decisions to a dozen verb modules: `kilnback`, `palletJack`, the elite charge tell, the committed lane, the choreography fire window, and the nemesis, shove-panic and vent-press gates.
- Eleven outside files call `aiManeuver` or `aiSensors` (§3).
- The design answers both with the per-row persistent `view`, the pooled `frame` and the two facades.
- If a verb reads a field the view lacks, add the field to the view. Never rebuild a decision object.
- Second risk: the feel of the stage-3 formations.

**Traps.**
- Never cache transform column references across ticks. Eviction re-carves them.
- Do not call `entityNeedsAiThink` or any activity tier reader from the core. That re-bills the classify rebuild to AI (question 6).
- A doctrine record must be the same object for as long as `update` would keep it. Recreating it more often resets the telegraph clocks.
- Write controls in row order. Never write them by iterating a Map in insertion order while rows are being freed and reused.
- CRLF: some `src` files are stored with CRLF line endings. On a small edit, a numstat of 300+ lines means the line endings flipped; fix that before committing.
- `src/ai/AGENTS.md` and `src/systems/AGENTS.md` describe the stack layers as the contract. They are history. In stage 5, point them at `src/ai/core/`.

## 8. Tests: add, rewrite, delete

**Add.**
- `test/ai-core-world-view.test.mjs`:
  - grid queries match brute force on 500 seeded layouts;
  - the hazard grid rebuilds only when the static version changes;
  - transform columns are re-read after `evict()`;
  - `frameFor` returns the same `liveFrameFor` shape.
- `test/ai-core-swarm.test.mjs`:
  - the pack kinds keep their phase names, telegraph kinds and tell ticks;
  - `warden_escort` screens its ward;
  - a `projectile:hit` forces an urgent rethink;
  - `stepCombatDoctrine` gives the same record as `CombatDoctrineRuntime.update` on recorded inputs. This assertion is deleted with the class in stage 5.
- `test/ai-core-fire-gate.test.mjs`:
  - a mate in the lane holds fire;
  - a dead target revokes fire on the same tick;
  - lane cost is bounded by the cells walked.
- `test/ai-core-crowd-40.test.mjs` (I29, stage 2).
- `test/ai-core-save.test.mjs` (stage 3).
- `test/ai-core-harbour.test.mjs` (I29, stage 4).

**Rewrite.** Rewrite any test that pins player-visible behaviour through a deleted layer so it runs against the core, and state the rule in its message. Examples:
- tells of at least 36 ticks;
- no friendly fire;
- withdraw at critical hull;
- the last-three switch;
- the pack feel test.

**Delete.** Delete tests that pin a deleted object shape, a port payload, a layer order, or frozen-ness. Find them with `git grep -l "<deleted path>" -- test`. About 100 test files import these modules today (tacticalAI 70, aiPorts 93, combatDoctrine 54, maneuver 28, squad 20, stack 11; the sets overlap). Expect about half to be deleted.

## 9. Checks (the builder boots nothing)

- `node scripts/test-kit/own-tree.mjs --own=<this stage's files> -- node --test <tests>`.
- `npm run -s check:sim`.
- `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/rebuild-A<n>`, run twice to prove the result is deterministic run to run.
- `node scripts/gen-game-graph-waves.mjs --check`, in every stage that deletes a module.
- The bench commands in §1, run once per stage. They are headless sims of seconds to minutes.

## 10. Done means (numbers)

**Speed**
- swarm12 `tacticalAI` ≤ 1.0 ms per tick (today 7.234).
- `--crowd=60` `tacticalAI` ≤ 3.0 ms.
- swarm12 step mean ≤ 20.0 ms (today 24.65).
- `--scene=adventure` `tacticalAI` ≤ 1.0 ms.

**Structure**
- `git grep -n "TacticalAIStack\|PackBrain\|ManeuverPlanner\|SquadCommander\|PerceptionMemory\|CombatDoctrineRuntime" -- src` returns nothing.
- For AI hulls, only `src/ai/core/brain.js` calls `writePhysicsControl`. The facade's SCRIPTED goals go through that same pass.

**Tests**
- The I29 crowd and harbour tests pass.

**Allocation (a hint, not a gate)**
- Allocation per tick at swarm12 falls by at least 1 MB.

## Review folded

(The stage-0 bench figures and any kill-rule lines go here.)

## Critic review (Opus, 12-08): required fixes before a builder starts

**VERDICT: SOUND WITH FIXES.** The structure is the right one: flat rows, one world view per tick, decisions on staggered slots, steering every tick, one control write per ship. But stage 1 as written would land a game where the enemies do not fly, and none of the brief's checks would notice. The ≤ 1.0 ms target also rests on a per-ship cost that the code already running contradicts. Fixes 1-3 must go into the brief before a builder starts.

Brief: `C:\Users\93rob\Documents\GitHub\SpaceFace\plans\first-hour\briefs\rebuild.A-ai-core.md`

### Blocking

**1. Flight overwrites every control the core writes.**
- The brief puts steer and write inside `tacticalAI.update`, which runs in `aiSlot`. That is before `flightSlot` (`authoritativeSystemManifest.js:160-161`, HEAD).
- `flightV3.js:356-370` then steps every moving NPC ship with `_stepCraft(entity, intent || neutralInput())`. `_stepCraft` has no early return and ends in `writePhysicsControl(entity, _stepCtl)` at `flightV3.js:720`.
- `writePhysicsControl` replaces the tick's command (`physicsAuthority.js:175-176`), so the last write wins.
- Today the `aiPorts` flush runs after flight and wins (`aiPorts.js:247-252`, `:344-347`). Risk 2 in §7 ("removes a one-tick lag") has this backwards: under the brief's design flight wins and the AI's steering is discarded.
- **Change:** decide and fire stay in `tacticalAI.update`. The steer and write passes run from the `aiPorts` system's `update`, which is where the flush runs today, after `flightSlot`, `cruise`, `redKite` and `ilexArk`. Delete §7 risk 2.

**2. On frames that run more than one sim step, enemies coast.**
- On an overloaded frame the sim runs extra catch-up steps. `aiSlot` runs only on the first step of a frame (`NEAR_CLOCK_IDS`, manifest:615-617). `aiPorts` runs on every step (manifest:655-656) precisely so it can replay controls on the extra steps (`aiPorts.js:202-208`, `:259-271`).
- The brief deletes that replay and forbids editing the manifest. On the owner's laptop 1,562 of 1,800 ticks are over budget, so extra steps are the normal case.
- The bench and the replays are single-step (`simCatchupIndex` is 0), so every listed check passes while the live game loses thrust.
- **Change:** fix 1 cures this, because steering then runs on every step. Add a test that runs two steps per frame and asserts every core row has a non-default control on the extra step.

**3. Stage-1 checks cannot tell "plays the same" from "broken".**
- The Swarm replays are only required to move and to repeat run to run (§5 stage 1 checks, §6).
- **Change:** add a gate in stage 1. On `swarm-r1`-`r4` and `swarm-r12-tape`, count these events and compare with HEAD within ±25%:
  - `ai:telegraph`, `ai:doctrinePhase` and `ai:flee`;
  - damage taken by the player;
  - round-clear tick.
- Also add a 19-row core test: no row stationary for more than 3 s, every row within 400 WU of the player inside 10 s, and every kind strikes. Move this in from stage 2.

### The number

**4. ≤ 1.0 ms is unsupported.**
- The pack brain is already this design: flat arrays, one grid, context steering. It costs 0.970 ms (`swarm12.json`).
- `aiDiag.sensorFrames` is 3,071 over 1,800 ticks at a 6-tick interval, which means about 10 ships on the old stack. That leaves about 8-9 pack ships, so the pack brain spends about 100-120 µs per ship per tick. The brief assumes about 18 µs per ship.
- The brief never says which part of the 0.97 ms goes away. Candidates: the `makeThrusterRequest` and `port.request` allocation every tick (`packBrain.js:285`, `:1008`), and the world-hash hazard query every 3 ticks (`:367`). My estimate after the rebuild is 1.2-1.8 ms at swarm12.
- **Change:**
  - Stage 0 records the pack bucket split (`pack.lastStats` units, thinks, hazard queries; µs per ship).
  - The expected value becomes ≤ 1.5 ms; ≤ 2.0 ms stays the kill line; ≤ 1.0 ms becomes a stretch target.
  - Add an early kill check after the pack port: per-ship pack cost must fall to ≤ 35 µs. That tests the assumption the whole plan rests on after 6 hours instead of after 16.

**5. `--crowd=60` cannot be built as described.**
- `spawnBudget.js:31` sets `HARD_MAX = 40`, and the budget is clamped to it at `:107`, `:173` and `:301`. `sim-crowd-stress.mjs:134-136` therefore lifts the budget only to 40.
- Its top-up mix is pack kinds only (`:125-126`), so the 60-ship number would measure only the pack path.
- **Change:** the bench spawns past the budget directly (`makeEnemySpawnSpec` plus `spawnEntity`, outside the timed bracket), with a mix weighted like round 12. Or the gate becomes `--crowd=40`, matching I29's 40-ship test.

### Correctness

**6. A ships-only perception frame breaks doctrines and outside callers.**
- `combatDoctrine.js` reads more than ship contacts:
  - OBJECTIVE fortify targets at `:349`, which Swarm Fortify fills (`aiPorts.js:1920`);
  - TETHER contacts at `:747`, `:757`, `:773` and `:2277-2289`;
  - HAZARD cover at `:1351-1375`, used by `pack_pursuit`, the last-three doctrine.
- `redKite.js:234` and `ilexArk.js:289` feed this frame to the ManeuverPlanner, which builds its obstacle list from HAZARD contacts (`maneuver.js:1003`, `:1464`, `:1857`). Rerouting `liveFrameFor` in stage 1 removes their avoidance. It can also move Adventure replays, which by the brief's own rule trips the kill rule.
- **Change:** `frameFor` fills:
  - SHIP contacts from the ship grid;
  - the nearest HAZARD contacts from the hazard layer;
  - TETHER contacts from the attachments index;
  - fortify OBJECTIVE contacts.

  `liveFrameFor` stays on `_sensorFrameFor` until stage 4.

**7. The hazard grid drops moving rocks and wrecks.**
- `physicsStaticVersion` covers static bodies only. Dynamic rocks, wrecks and containers go to `physicsDynamics` (`coreSystem.js:1793-1813`).
- The pack brain's hazard query covers every non-ship body (`packBrain.js:367-445`). The fast-body list covers only bodies above 120 WU/s.
- **Change:** the hazard layer is the versioned static grid plus a per-tick insert of non-ship dynamic bodies (about 70 at swarm12).

**8. The motor call contradicts "fight the same".**
- Pack ships fly `PackBrain._motor`, a desired-velocity law (`packBrain.js:987-1019`, constants at `:80-91`), not `steerGoalControls`.
- `steerGoalControls` takes a goal point (`maneuver.js:1109`), not a context-steering direction.
- **Change:** the one motor is `_motor` (desired velocity plus facing), moved into `src/ai/core/motor.js` in stage 1. `geometry.js` turns doctrine goal points into desired velocity. `steerGoalControls` dies in stage 5. Amend I29 to match.

**9. Swarm routing and the steering shapers are missing.**
- Swarm runs inside the Foundry hall. Wall routing and box avoidance live in `levelRoute`, `levelBox` and `levelHold` (`tacticalAI.js:431-468`), applied by the planner (`maneuver.js:471-481`, `:1845-1867`) and the pack brain (`:511-513`, `:664-679`).
- The steering shapers are chained at `tacticalAI.js:546-573`:
  - nemesis counter-maneuver;
  - Adventure senses;
  - heavy turn-carry (the warden is a Bastion hull, in stage 1);
  - capital boss;
  - Foundry seat transit.
- **Change:** `geometry.js` routes every goal through `levelRoute`. Steering uses `levelBox`. Heavy turn-carry becomes per-kind motor columns. The nemesis, capital and senses shapers are listed per stage.

**10. Phase-to-maneuver mapping and stack side effects are not inventoried.**
- `snapshot()` (`combatDoctrine.js:1560` onward) holds every doctrine's phase-to-maneuver mapping: maneuver kind, range, `action_burst`, formation lock, facing.
- Every call in `tacticalAI.js:899-1109` stops in Swarm under the early-out, including:
  - `announcePressureBreak` → `ai:flee` (:381-397);
  - committed-lane cues and held telegraphs (:921-1009);
  - the `ai:doctrinePhase` event and its payload (:1031-1046). It has about 25 listeners, including `hud.js`, `threatHalo.js`, `combatOutcome.js`, `wingMorale.js` and `tetherGameplay.js`.
  - `applyEngagementPosture` (:1342-1364) and `applyTurretEdgeEffects`;
  - `applyNpcBombMirror` and `applyNpcFieldDeploy` (:1088-1096);
  - first-session attacker ownership (:941-946);
  - `kilnback` and `palletJack` decision rewrites (:950, :963);
  - `applySquadTokenFireGate` and `applyCapitalBossFireGate`;
  - `stepHostileBodyLaunches`, which reads `CombatDoctrineRuntime.byEntity` (:146-160), the class stage 5 deletes;
  - `markCheapCohortMembers`, `restoreShovePanics` and `stepVentPressRestores` (:906-911);
  - the pack brain's `ai:targetLost` and `ai:targetReacquired` events.
- **Change:** add a table in the brief with each call, its new pass (decide, fire or steer) or "deleted because …".

**11. The core ignores `ai.activity` and `ai.roe`.**
- `setEntityDoctrine` (`doctrine.js:212-219`) is called from 35 files. Swarm callers: `survivalWave.js:2107/2168/2237`, `swarmBossTricks.js:383`, `swarmFortify.js:942`, and round 12's Delivery riders (`swarmCourseTwists.js:95-116`, `hail_hold`, `forceFlee`). swarm12 *is* round 12.
- **Change:** the row reads activity and ROE at each decide:
  - HOLD_FIRE ROE blocks fire;
  - the flee activity, or `forceFlee`, sets FLEE mode;
  - `attack_run` with a `targetId` forces the target.

**12. Stage 1 strips Swarm formations that only come back in stage 3.**
- The corsair wing (round 10) relies on the squad commander's wedge (`swarmBossTricks.js:309-314`, `:377-381`, `:405-407`). Stage 1 drops the elite exclusion, so the wing leaves the commander.
- Jackals get `cohortRecipe = fodder_river` (`survivalSwarm.js:186-191`).
- Auto squad frames and the squad fire token also apply to weapons-free Swarm squads (`tacticalAI.js:1541-1553`, `:1634`).
- **Change:** flights with formation slots, including wedge and river, move into stage 1. Name the loss of the squad fire token as a balance change.

**13. Enemy Mind inputs are unspecified, and swarm12 comparability is at risk.**
- Enemy Mind is enabled for every stack ship (`tacticalAI.js:217-227`) and draws seven `state.rng` values per new pilot (`enemyMind/runtime.js:37`).
- `updateMorale` and `choosePlan` need inputs and peer reports that `observation.js` builds; stage 5 deletes that file.
- Dropping the draws shifts the shared random stream, so the swarm12 fight itself changes.
- **Change:** traits come from `hashUnit`, inputs from the row's frame, and peers are flight mates. The kill-rule bench must also report ship and entity means within ±10% of HEAD, or compare ms per ship.

**14. "Every swarm12 ship is a core row" is asserted, not checked.**
- Round 5 fields `dreadnought_boss` (`swarmMode.js:471`, `:737`). Round 10 stamps `brawler_commit` on its champion corsairs (`:430`).
- Stage 2 names only `dreadnought_boss` among the bosses, while the capital-score bosses all carry Swarm replays: mirrorjaw_foreman, forge_regent, the_anvil, yardmaster.
- **Change:** stage 0 runs `aiCensus` (`sim-crowd-stress.mjs:153`) at swarm12 with exclusion reasons, and the early-out is confirmed from it before building.

### Hours and false claims

**15. Stage 1 at 6 hours is not credible once fixes 6-12 are in.**
- **Change:**
  - Stage 1a, about 6 h: pack kinds, world view, steering in the `aiPorts` slot; delete `packBrain.js`.
  - Stage 1b, about 10 h: doctrine kinds, the `snapshot` mapping, routing and shapers, the effects table, activity and ROE, formations.
  - The kill rule runs after 1b, with the early check from fix 4 after 1a.

**16. Stage 5 is not pure deletion.** It moves EncounterDirector and changes how counterplay flies. **Change:** stage 5 re-records the Adventure replays.

**17. Callers and claims that are wrong or missing.**
- `nemesis.js:150` and `:325`, and `counterplay/live.js:113`, call `aiSensors.frameFor`, not `liveFrameFor`.
  - Nemesis reads `visible`, `valid` and `confidence` (`nemesis.js:331-335`).
  - `liveFramesFor` and `disabledNonlethalTargetFor` (`aiPorts.js:166-174`) are also unlisted.
  - **Change:** the facade keeps `frameFor`.
- `counterplay/adapterPatch.js` imports `sg03ActionPort.js`.
- The per-tick payer of the classify cost is `physics.js:1477`; `:770` is the restore path, and `barkDirector` runs at 1 Hz.
- Production sets `freezeResults: false` (`tacticalAI.js:430`), so `stack.js:235`, `:616` and `:701` do not freeze. Only `:468`, `:827` and `aiPorts.js:402` do.

**18. Duplicate systems survive the rebuild.**
- `aiFireIntent.js` keeps six importers (counterplay `live.js` and `adapterPatch.js`, `fireDiscipline.js`, `adventureSpeedSetPieces.js`) beside the new `core/fire.js`. Two fire paths remain. **Change:** stage 5 merges them.
- `src/data/enemyJobs.js` is already one row per kind with a brain tier. **Change:** `aiBehaviours.js` keys off it, and its admission rule is the brain tier.
- `scripts/sim-crowd-stress.mjs:158` reads `ai.packBrain` and must be updated.
