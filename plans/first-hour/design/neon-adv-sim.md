# NEON-ADV-SIM: Adventure Step 26.2 -> <= 8 ms (p95 40.8 -> <= 12 ms)

Baseline (`.devshots/sim-bench/adventure.json`, 2026-12-06, 3600t, 195 ents, 33 ships, 162 bodies/100 dyn/**0 sleeping**): mean **26.18 ms** (p95 **40.78**, p99 57.05) = steps **21.75** + tail **4.30** (p95 6.96) + pack/harness 0.13.
- **2 corrections:** (1) `tailMs` (**4.30**) runs *outside* `step()`: `src/runtime/laneSimulationService.js:3610-3627` runs `collectEntityVitals`/`diffAuxTables`/`diffDomains` (`scripts/lib/simReadModel.mjs:2239,2458` `canonicalSignature` on trace 35.8, attachments 10.9, entities 7.9, cloak 3.9, docking 3.0 MB) every tick. (2) `flight` (**1.251**, `src/systems/flightV3.js:313`) and `sg02.worldStep` (**1.250**, Rapier `world.step`, `src/core/sg02DynamicBodyOwner.js:2383` [`sg02`], in `physics.worldStep` 2.85) are separate rows.

## 1. Per-Ship Cost (tacticalAI 5.89 + double flight 1.25 = 7.14 ms / 33 ships)

`PackBrain` (`src/ai/pack/packBrain.js:109`) skips `runCohort!=='survival'`, putting 33 ships on 5-layer `TacticalAIStack` (`tacticalAI.pack` 0.06):
- **classify (1.60):** `src/systems/tacticalAI.js:872` -> `src/world/activityRuntime.js:2599`. 3t stride (`:2627`) is Survival-only; parked latches (`:1334,:1449`) abort at `player.vel^2>0.25`; flying retain (`:1624`) aborts when any craft moves. Runs `rebuildPinFacts` (`:563-799`), `shelvedDiscovery` (`:1020-1239`, /8t walk), 12 container rebuilds (`:2338-2370`), 30-check `marginRetainValid` (`:1878-1925`), string `publishActivityChange` (`:429`) every tick. -> **engine.lod-tiers** (flat `Uint8Array`, I9; delete `activityRuntime.js`).
- **sensorBatch (1.42):** `src/ai/stack.js:201-214` -> `src/systems/aiPorts.js:562-666`. `DEFAULT_SENSOR_RANGE=1600` (`:53`) spans Ceres (~61 contacts/frame, 562k visits). `entityContacts` (`:1618-1676`): `isHostileForAI` (`:1651`), 25-field `_contactBaseFor` (`:859-884`, 269k hits), 28-field `fillSensorContact`, `noteCloakTrackSeen` (`:1675`). `appendDressingObstacles` (`:1859-1872`) is **O(ships x dressing x contacts)** via linear dedupe (`:1868-1871`). -> **F2-GRID + ai-perception + F9-ONE-BRAIN** (10-15 Hz CSR).
- **decisionsAndManeuvers (0.86) + roster/director/observe (0.66):** `stack.js:182-474`. With `simLean` off, off-slot ticks (`:310-352`) re-run `maneuver.plan` (`src/ai/maneuver.js:321`, scans `:408,:478`) while EnemyMind holds a waypoint (`:342`). `decisionIntervalTicks=3` (`tacticalAI.js:443`) thinks at 20 Hz; `liveListSquads` (`aiPorts.js:702,2295-2373`) runs `JSON.stringify` (`:2365`) each tick (0.22). -> **ai-steer-kernel + F9-ONE-BRAIN** (10-15 Hz think, 60 Hz motor, I29).
- **apply (0.66) + pre (0.33) + squads (0.26):** 60 Hz **O(ships^2)** `assessFriendlyFireLane` (`src/systems/aiFireIntent.js:203`), **O(ships x bodies)** `assessOpticAttack` (`:223`), **O(ships^2)** `heardEngagedWingman` (`src/ai/adventureSenses.js:72-91,224-236`), 7 `shipLikeList` walks (`tacticalAI.js:940-950`), 5 apply passes (`:1152-1158`). -> **F2-GRID + ai-perception + ai-squadbrain + F9-ONE-BRAIN**.
- **Double NPC flight (1.25):** `src/runtime/authoritativeSystemManifest.js:161` runs `flightSlot` before `aiPorts`; `flightV3.js:357-372,2488-2498` steps moving NPCs (`vx^2+vz^2>1e-8`), then `aiPorts.js:345-348,1175-1229` overwrites `writePhysicsControl`. -> **F9-AI-LEASE -> gameplay.helm-sweep-ai** (I29).

## 2. Physics Authority at 4.06 ms (physics total 4.93 ms)

`sg02.worldStep` = **1.25 ms** with **0/100 dyn bodies sleeping** (`src/core/simCoreFlags.js:45` `s0BodySleep:false`, `sg02:148,159`). Remaining **3.68 ms** is JS churn:
1. **Static sync + broadphase busted 3600/3600t (syncStatic 0.35 + sweep.setup 0.31 = 0.66):** `_tickWorldOneOffSpin` (`src/systems/world.js:4873`) & `tickMachineLayer` (`src/systems/machineWork.js:213,322`) call `markDressingRowPoseDirty` (`src/world/dressingTable.js:132-143`) -> `publishDressingPhysicsChange` (`:31-38`), bumping `dressingPhysicsVersion` each tick -> triggers `staticChanged` (`sg02:1503`, walk/proxy/prune) & rebuilds `_syncProjectileBroadphase` (`src/core/physics.js:2433-2459`) static hash on shot ticks.
2. **Unbatched Rapier I/O (preStep 0.79 + readback 0.28 + publish 0.37 = 1.44):** `src/core/rapierBatchIO.js` exists, **but `src/core/rapierBodyIO.js:63-132` never calls it** -- per-body calls churn `RawVector`/`RawRotation` + FinalizationRegistry. `sg02` adds single reads (`:5037,:2773,:2786,:2832`), 2 pre-step loops (`:2282,:2359`), rewrites (`:3428,:5409`), dual mirror `ColumnVec3`+`snapshot` (`:5554-5598`), `_publishTelemetry` (`:5600`, `telemetryDemand:false`).
3. **Dynamic sync (0.45):** `sg02:1568-1724` does per-body `Map.get`, 8-field rev/binding & proxy checks, pose resync (`:4855`), `_ccdGateDecide` (`:1722`) each tick.
4. **Dual JS SpatialHash + projectile sweep (post 0.65 + hash 0.13 = 0.78):** `physics.js:2138-2342` -> **F2-GRID + F2-PROJECTILES** (I9).

## 3. The 114 Small Systems (3.99 ms) & Adventure Tail

**No: a shared query alone does NOT remove most of it.** Top 7 = 14.99; rows 8-15 (tetherGameplay 0.36, reactiveMatter 0.35, npcJobsRuntime 0.34, titles 0.34, lawSecurity 0.31, fields 0.27, stuntGrammar 0.25, combat 0.25) = 2.45; other **114 rows = 3.99 ms**. Of 119 non-top/core rows (5.98), only **24 (1.29)** scan `entityList`/`entities.values()` (+12 lane = 0.20). Real tail:
- **12 unseen factions (0.88):** `faction_meridian` 0.22 (`src/systems/faction_meridian.js:705-718`), pitbornCull 0.10, archiveRedaction 0.10, vaelLiens 0.09, choirResonance 0.09, vergeCourt 0.07, +6 (0.21).
- **~30 unseen place/feature rows (~1.2):** `reactiveMatter` 0.35 (2x scan, `src/systems/reactiveMatter.js:142-204`, no Ceres habitat), ruud 0.12, dockingCorridor 0.10, environmentalMachinery 0.08, vesper 0.06, kineticCatalysts 0.05, borrowedSun/latchNine/bracket/morrow 0.14, dup killReplay (0.08 vs killcamRecorder 0.04), +~60 5-25 us rows.
- **plants (1.19):** `src/systems/plants/plantsRuntime.js:850` polls **~239/308 plants at 60 Hz** in Ceres (31 set `sectors`; 147 full-scan).
- **titles p95 bomb (0.34 mean, 4.43 p50, 10.08 p95, 19.81 max):** `src/combat/stuntWitnesses.js:106-183` runs **O(32x8x195xLOS)** /15t.

## 4. Build Order to <= 8 ms Mean / <= 12 ms p95

|#|Plan Jobs|Tier|Saving|Mean|
|-:|---|---:|---:|---:|
|0|Baseline (`adventure.json`)|-|-|**26.18**|
|1|F1-WIRE-4A -> F1-MAILBOXES-API -> F1-WIRE-4B (tailMs)|FH|**-4.1** (p95 -6.5)|**22.1**|
|2|F0-SCHEDULE + meta.scheduler-01 + F-FACTIONS-DORMANCY|FH|**-1.0**|**21.1**|
|3|F-ORIGIN -> F2-GRID -> F2-KERNEL -> F2-PROJECTILES (I9)|FH|**-1.3**|**19.8**|
|4|F9-AI-LEASE -> gameplay.helm-sweep-ai (I29)|FH|**-1.0**|**18.8**|
|5|ai-steer-kernel -> ai-perception -> ai-behaviours-a + **ai-adventure-roles (FH)** -> ai-squadbrain -> F9-ONE-BRAIN|FH|**-3.7** (p95 -5.0)|**15.1**|
|6|F6-BODIES-IDS -> engine.lod-tiers (del activityRuntime)|FH|**-1.5** (p95 -2.5)|**13.6**|
|7|phys-delete-custom-backend -> phys-batched-pass -> phys-material-rows -> phys-sleep-saved -> lod-dormant-rows -> F8-PHYSICS-CONTACT|FH|**-2.6** (p95 -3.0)|**11.0**|
|8|**NEW: engine.adventure-sim-budget** (I17)|FH|**-3.4** (p95 -10.5)|**7.6 (p95<=11.5)**|

**Existing FH jobs plateau at ~11.0 ms / >16 ms p95.** Missing:
1. **New Job: `engine.adventure-sim-budget` ([FH], P2, SIM, stage 3; deps F0-SCHEDULE, F2-GRID, F-FACTIONS-DORMANCY):**
   - **Files:** `src/sim/schedule.js`, `src/systems/{reactiveMatter,world,machineWork,titles}.js`, `src/world/{dressingTable,solidDressing}.js`, `src/systems/plants/plantsRuntime.js`, `src/combat/stuntWitnesses.js`, `src/sim/budgets.json`, `scripts/bench-sim-fight.mjs`, `test/adventure-sim-budget.test.mjs` (new).
   - **Work:** (a) Register ~30 unseen place/feature rows (sec 3) as dormant `schedule.js` rows (0 ms until active) + cadence/sector-gate `world.js` ecology/machine/regrowth *(-1.7)*. (b) Decouple yaw spin (`world.js:4873`, `machineWork.js:213,322`, `dressingTable.js:132-143`) from `dressingPhysicsVersion` via dirty-spin list *(-0.4; kills 3600t syncStatic/broadphase churn)*. (c) Put unmigrated `plantsRuntime.js` polling plants on `activityScheduler` (6-10 Hz hashed + sector table; event plants stay on `eventHub`) until [EX] `content.moments-*` retires them *(-1.0)*. (d) Port `stuntWitnesses.js:46-74,106-183` to `F2-GRID` radius + cached `observerProfile` + LOS cap *(-0.3 mean, -9.5 p95)*. (e) Add `--scene=adventure` to `src/sim/budgets.json` (I17; `budget-table` tracks Swarm/Foundry only).
   - **Acceptance:** `bench-sim-fight.mjs --scene=adventure --profile`: `meanMs<=8.0`, `p95<=12.0`, `syncStatic<20` calls, `sleeping>0`, `plants<=0.20`, `titles p95<=0.50`, unseen faction/place `0.00`, deterministic hash x2 runs, `check:sim` + `behaviour-lock` green.
2. **FH Promo: `gameplay.ai-adventure-roles` ([FH], stage 3, pre `F9-ONE-BRAIN`):** `ai-behaviours-a` ([FH]) is Swarm-only; Adventure archetypes (`interceptor_flyby`, `brawler_commit`, `ranged_disengager` in `ai-behaviours-b`) & harbour roles (`meta.traffic-02`, `npcjobs-01`, `law-orders-01`) are [EX]. Promote to [FH] so `F9-ONE-BRAIN` deletes `TacticalAIStack` in FH.

## 5. What Not to Do (Trims vs Structure)

- **Skip `engine.flags-sim-core-a/-physics/-ai/-classify` ([EX], ~11.5h) & cut [FH] deps** (`flight-legacy-delete`->`-physics`, `F9-AI-LEASE`->`-ai`): edits files deleted by `F9-ONE-BRAIN`, `lod-tiers`, `phys-batched-pass`.
- **Delete `engine.bodies-hot-readers` ([EX]):** depends on `F9-ONE-BRAIN` (deletes `tacticalAI.js`) then edits `tacticalAI.js`; `F2-GRID` moves scans to WASM.
- **No `simLean`/`steeringMotor.js`** on `TacticalAIStack` (keeps classify, sensorBatch, apply, double flight).
- **No extra retain caches/strides in `activityRuntime.js`** or `QUIET_LATCH` in `weapons.js`/`coreSystem.js` (replace via `lod-tiers`).
- **No hand-annotating 239 plants**, tuning `simReadModel.mjs`, or Swarm-only `schedule-partition-trim`; fix both doors via `F1-MAILBOXES-API`/`F1-WIRE-4B`, `F0-SCHEDULE`, `engine.adventure-sim-budget`.
