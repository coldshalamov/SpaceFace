# BUILD BRIEF: rebuild.C — one system schedule and one census: systems run on what they own, the full-list walks, the seven private clocks and the per-tick result objects go

Lane SIM (the one sim writer while it runs). Replacement C of the 2026-12-07 rebuild program. Priority P0. About 28 hours in five stages (5 + 6 + 6 + 6 + 5). movesSim: stages 1 and 2 **no** (replay-exact: the 47-A authoritativeHash and all 17 behaviour-lock replays unchanged); stages 3, 4 and 5 **yes** (judged "plays the same"; the lead re-records the 17 behaviour-lock replays and the 47-A golden right after each lands). dependsOn none; it runs beside replacement A (physics) and B (AI) and owns none of their rows. Invariants: I13 (one literal schedule file `src/sim/schedule.js`, built by extending `activityScheduler.js`, read and write sets, no second timing wheel, today's order kept), I6 (no field added to a sealed entity shell after construction), I17 (steady-state zero allocation on worker hot paths), I54 (one pose recorder; the Swarm killcam ships on `killcamTape`), TARGET.md §1-§3. Absorbs the open jobs `engine.tagged-census`, `engine.schedule-file`, `engine.schedule-cadence-one`, `engine.schedule-partition-trim`, `meta.scheduler-01`, `meta.scheduler-02`, `content.moments-scheduler` and the schedule.js half of `F0-SCHEDULE`; mark them absorbed in `jobs-v2.json` when stage 2 lands. **Not absorbed:** `engine.schedule-reorder` (the I13 order change keeps its own golden re-record).

## QUESTIONS FOR THE LEAD (each has a default the builder takes if no answer comes)

1. **The last ~0.25 ms to 2.0 sits in rows that other replacements delete.** `core.preStep` (0.183) is mostly `packCombatTable` (coreSystem.js:732) and the movables prevPos copy: TARGET §1 deletes `combatTable.js` when the transform table exists. About a fifth of `core.lifetimeSweep` is `publishPresentation` (128 of 659 ms in the 12-04 profile), which TARGET §3's render table replaces. **Default:** C does not build more into either path. C is judged at ≤ 2.3 ms after stage 5. The 2.0 line is checked when the TARGET §1 and §3 jobs land, and their briefs carry those two rows.
2. **`aiPorts` (0.255) and `aiEncounter` (0.060) are AI files.** **Default:** stage 5 puts the held maneuver into the flight craft record (flight reads it in its craft pass). It then deletes aiPorts' per-tick flush, sort (aiPorts.js:228-229) and replay. If replacement B holds `src/systems/aiPorts.js` at that hour, C lands the flight half (the record field and its reader) and B deletes the flush in its next commit. The row is then charged to B. `aiEncounter` stays B's.
3. **Swarm room solids are typed `station`.** survivalArena.js:2575 and :2644 (`type: toy.entityType || 'station'`, hull 100000+) make 301 of swarm12's 407 mean entities stations. **Default:** they stay `station`. 51 src files read `entityIndex.stations`, and a type rename is a render and save change. Stage 1 stops every C-owned consumer from walking them: the combat roster becomes an active set, and `ARCHIVE_TAG` stops accepting bare stations. A separate set-piece type is not this job.
4. **Census set order.** **Default:** census sets are JS `Set`s and iterate in insertion order, which is deterministic. Every stage 1 consumer is order-free (a count, an existence test, or an id-sorted array), so stage 1 is exact. From stage 3 on, any pass that moves from `entityList` order to set order is a replay move, judged "plays the same". (`entityList` removal is swap-pop, coreSystem.js:768-770, so list order is not spawn order anyway.)
5. **Plants.** **Default:** the plants slot in the order becomes one schedule group. It holds one child entry per plant that has an `update`, in today's order, at today's position. Plants that only listen to events get no entry.

## 1. What the player gets, and THE NUMBER

In a Swarm fight, the simulation spends 24.65 ms per tick against a 16.7 ms budget. 1,562 of 1,800 ticks run over. The game drops frames and catches up in bursts, and those are the hitches the owner feels. About 8 ms of every tick is neither AI nor physics. It is some sixty game systems, each asking every object in the room every tick whether it has anything to do. On top of that, they mint throwaway objects that the collector then has to sweep up: 2.0 MB per tick and 88 pauses a minute. After C, a system runs only when it owns something: a tagged set that is not empty, a timer that is due, or an event addressed to it. The census answers "who is a Vael hull" or "who is cooling heat" without a walk, and the per-tick result objects are reused. Together with A and B, the tick fits inside 16.7 ms, so the frame stops stuttering under a full room.

**THE NUMBER:** C = `topLevelMsPerTick − tacticalAI − physics` in the swarm12 profile.

- **Today: 8.12 ms** (62 top-level rows). Source: `.devshots/sim-bench/swarm12.json`, 2026-12-07 22:40. Its figures: topLevelMsPerTick 21.02, 1,800 ticks, entsMean 407, shipsMean 19. Allocation was 2,018,849 bytes per tick (1,971 KiB). GC: 65 events, 87.65 pauses per minute, 449.9 ms per minute.
- **Target: ≤ 2.0 ms (4x).** C's own stages are budgeted to **≤ 2.3 ms (3.5x)**. The rest lands with TARGET §1 and §3 (question 1). Secondary number, a hint and not a gate: allocation ≤ 1,000 KiB per tick after stage 4.
- **Exact command** (pin the steps, so every arm measures the same fight):

```
node scripts/bench-sim-fight.mjs --scene=swarm12 --steps=1800 --warm=900 --profile
node -e "const r=require('./.devshots/sim-bench/swarm12.json')[0];const g=id=>(r.systems.find(s=>s.id===id)||{msPerTick:0}).msPerTick;console.log('C',(r.topLevelMsPerTick-g('tacticalAI')-g('physics')).toFixed(2),'ms; alloc',Math.round(r.allocation.bytesPerTickMean/1024),'KiB/tick')"
```

- **Stage decisions use the matched form.** Same-code arms on this machine differ by about ±20%: the 12-05 `swarm12-source-ab.json` BASE arms read C = 20.40 vs 16.73. So every stage verdict uses `--source-baseline=<pre-stage sha> --source-modules=<the stage's changed files> --rounds=2 --steps=1800 --warm=900 --profile`. It is read per row, against the row table in section 4. (Verified: `--rounds` applies to source comparison, bench-sim-fight.mjs:85 and :110.)
- **Limit:** every file named in `--source-modules` must exist both at the baseline commit and in the working tree (`scripts/lib/simBenchSourceOverlay.mjs:35-46` reads both). New files are left unnamed; both arms load them from the working tree, and the baseline arm never imports them. A stage that deletes a file (stage 2's `catchupPolicy.js`, stage 5's `activityScheduler.js`) is measured with that file still on disk but no longer imported, and named in `--source-modules` so the baseline arm loads it. The delete commit follows in the same sitting, before the stage is reported done.

## 2. Why today's structure cannot get there (verified on HEAD 6a41bf47f81, 2026-12-07)

### 2a. Where the 8.12 ms goes (swarm12, ms per tick)

flight .982 · fields .945 · weapons .888 · core.lifetimeSweep .607 · actions .433 · vaelLiens .353 · stuntGrammar .338 · tetherGameplay .303 · survivalWave .299 · survivalArena .291 · swarmArena .273 · aiPorts .255 · plants .209 · input .183 · core.preStep .183 · archiveRedaction .174 · combat .134 · mining .131. Those 18 rows total 6.98. The other 44 rows each cost under 0.1 and total 1.14. The biggest of them: killReplay .098, tumbleStates .082, killcamRecorder .082, core.publishInputCommand .060, aiEncounter .060, gyreSnare .057, swarmElites .050, understoryGardens .042, vergeCourt .040, barkDirector .035, impulseCharges .034, environmentMaterials .031, frontierHomesteads .028.

The rows split into three kinds of cost:

- **(a) Rows paid to discover that a system has nothing to do: about 2.4 ms.** vaelLiens, archiveRedaction and the three faction rows are pure dormant-gate scans in Swarm. Most of actions is walking 301 inert stations. Most of the 44 small rows are polls.
- **(b) Real per-entity work redone every tick when it could be recomputed only on change: about 3.0 ms.** This covers flight's per-craft profile resolve, fields' per-body provenance, the tether preview, stunt threat scans, weapons' projectile evidence, and the survival pollers.
- **(c) Per-tick object minting: about 2 MB per tick of allocation across the step.** The worst cases are `stepPropulsion`'s result tree (K1), impulse provenance (P3), and the spawn and destroy receipts (K3). The GC mean is only about 0.125 ms per tick, but GC lands as the 13-25 ms maxes on whichever row is running. The maxes on the rows are vaelLiens 24.5, lifetimeSweep 17.3, archiveRedaction 15.5, swarmFortify 13.95 and environmentMaterials 13.36.

The function-level split below comes from `.devshots/sim-bench/CPU.20261204.112411.25872.0.001.cpuprofile` (12-04). **It shows composition only; its ms are not today's.**

- lifetimeSweep 659 ms inclusive: self 197, bus flush 191, publishPresentation 128, _removeEntityAtIndex 98.
- flightV3 1147: `_stepCraft` 1001. Inside that: stepPropulsion 366, self 161, `_publishSweptHullAdvisory` 99, profile resolve 97, normalizeCraftInput 70, composePlayerDriveAuthority 51, writePhysicsControl 49.
- weapons 1071: `_serviceShip` 454, sampleProjectileEvidence 295.
- fields 908: runMembershipPass 319, runForcePass 299, `_publish` 112.
- kernel.prePhysics 370: ensureCombatant 94, sortedEntitiesForTick 66.
- tetherGameplay 538, of which `_refreshAcquisitionPreview` is 393.
- stuntGrammar 439, of which stuntFlightEvidence.update is 291 (scanThreat 100).
- plantsRuntime 394: self 125, simStepProfiler.record 74.

### 2b. Seven private clocks decide who runs, and none of them knows what a system owns

1. **Mode partitions, clock tiers and calendar cohorts.** These live in `src/runtime/authoritativeSystemManifest.js` (1,375 lines):
   - `SYSTEM_CLOCK` :396-401, `CALENDAR_CLOCK_PERIOD_TICKS = 30` :404 and the cohorts :417-418;
   - `CALENDAR_CLOCK_IDS` :432-524 and `CALENDAR_CLOCK_TICK_ANCHORS` :526;
   - `NEAR_CLOCK_IDS` :615-639 and `TABLE_CLOCK_IDS` :650-719;
   - `SIM_MODE` and `SYSTEM_MODE_DECLARATIONS` :810 to about :1300.

   They are turned into queues by `src/core/catchupPolicy.js` (441 lines): `partitionUpdateSystems` :139, `selectStepQueue` :351-376, and the `updateDt` calendar stamping.
2. **`SYSTEM_CADENCE_TICKS`** (manifest about :560-598). Its own comments record that vael, archive, helix, meridian and pitborn were audited back to TABLE because they issue one-shot physics impulses.
3. **`strideDt`** (catchupPolicy.js:420-441): 28 calls in 11 files (faction_archive, choir, frontier, helix, meridian, pitborn, vael, verge, lawSecurity, massSignature, plants/otherSide).
4. **`src/core/activityScheduler.js`** (312 lines): hash-phase `shouldRunOnTick`, `nextRunTick`, `takeNearWorkSlice` and `stampNearWorkBudget`, with 9 src importers.
5. **The plants door scheduler** (plantsRuntime.js:874-960): `liveDoorFor`, `_plantsByDoor`, `_sectorLists`, `_flightPhases`, `FLIGHT_PLANT_STRIDE`, owed dt, and a profiler record per plant.
6. **Per-system quiet latches and dormant scans:**
   - weapons `_weaponsQuiet` (weapons.js:818-865);
   - the combat kernel `quietLatch` (kernel.js:158, :248-266, :311-317, 0.5 s rescan :28);
   - combat.js `_combatQuiet` (:1438-1458);
   - the mining latch (mining.js:346-372, never armed in Swarm because pickups exist);
   - the fields idle snapshot;
   - coreSystem `skipQuietClocks` (:26-95, :916-919);
   - the activityRuntime early latch;
   - the five faction dormant gates, below.
7. **`VOLATILE_INDEX_PERIOD_TICKS = 8`**, the refresh of the aiShips and weaponShips lanes (coreSystem.js:2172-2200).

Each clock re-derives "is there anything to do?" by its own method, mostly by walking entities. That costs time, and the seven are also seven ways to drift. Owner rule (memory, 2026-11-29): many clocks are what make the game feel jarring.

### 2c. The census exists, but nothing can trust it, so systems walk the list

- **`state.entityIndex`** (built at coreSystem.js:988 `ensureEntityIndex`; repaired at :1072; cleared at :1162).
  - It has about 40 array lanes with indexOf+splice removal (`removeFromIndexArray` :1666).
  - `byType` and `byTag` are `Map<key, Set<entity>>`.
  - `entityQuery.js` (714 lines) serves `queryLane` / `queryTypes` / `queryTagged` (:612-679), gathered back into list order (`gatherListOrder` :524).
  - After foreign writes it falls back to a full walk (`entityIndexFresh` :422, `walkInto` :443; reconcile at coreSystem.js:2139).
- **Tags are capped at 30** (`MAX_TAGS` :156, one 32-bit mask in a WeakMap), and only 16 are registered.
- **Tags cannot follow faction.** `.factionId` is written at **53 sites** after spawn. So `VAEL_TAG` (faction_vael.js:393-396) says outright that its gates "stay list walks: they select on factionId, which dozens of systems rewrite after spawn".
- **The five dormant gates are full walks every tick:**
  - `faction_vael.js:2129-2141` runs `state.entityList.some(...)` over eight data flags plus `factionId === 'faction_vael'`;
  - the same shape appears in `faction_understory.js:2129-2151`, `faction_verge.js:1911-1925` (its dormant path still runs `_tickTreatment`) and `faction_frontier.js:2647-2658`;
  - `faction_archive.js:2018-2026` calls `_anyArchiveBody` (:1999-2015) over `ARCHIVE_TAG`. That tag (:82-88) **returns true for every `station`**, so the "indexed" gate loops all 301 Swarm room solids every tick.
- **Faction can be live in Swarm.** `dreadnought_boss` (enemies.js:228-229) and `warden_escort` (:451-452) carry `factionId: 'faction_vael'`, so the vael gate has to stay exact and cannot simply be switched off for Swarm.
- **The combat roster walks every combatant every tick.** `kernel.prePhysics` (:248-318) walks `sortedEntitiesForTick()` (:692-726): shipLike + stations + wrecks via `forEachLivingWorldActor`, plus `appendMarkedEnvironment` (:765), sorted by numeric id (:795-809). That is about 330 entities a tick. Only the ones that `combatRuntimeBusy` (:40-59) holds busy do anything: heat > 0, statuses, pending transitions, a non-identity physicsResponse, or no runtime yet. Swarm deaths and spawns keep invalidating the sorted cache, so the 0.5 s quiet latch rarely holds in a fight.
- **Scale:** 1,028 `entityList` lines in 360 sim-side files. `.alive = false` is written at 335 sites, 199 of them in systems; lifetimeSweep's comment says about 168 of those do not mark `DIRTY.MEMBERSHIP`.

### 2d. Per-tick result objects are minted by contract

- K1: `propulsionKernel.js` `makeResult` :1477 builds a whole result tree per craft per tick.
- P3: `impulseKernel.js:700-706` does slice + push + freeze of a history array per provenanced impulse, driven per body per tick by `fieldStepAccelerator.js:1515-1520`.
- K3: `spawnEntity` emits `{id, type, entity}` literals (coreSystem.js:437).
- weapons `heatPerShot` is an IIFE at :1991; input does `new Set()` per tick (:1906); stuntGrammar's `_event` spreads `{...p, tick}` per event.
- The 2 MB per tick is the sum of a design that returns fresh objects. It is not one leak.

### 2e. Why trimming fails

This was already tried. On 12-04, three agents spent about 6 hours trimming AI, fields and flight, and each found the cost spread evenly with no single cut. Every latch in 2b *is* a trim. Each one saved its system's quiet case and added a rescan window, an invalidation rule and a drift risk. And none can hold in a Swarm fight, where something spawns or dies every few ticks: 552 spawns and 524 deaths in 1,800 ticks. The structural fault is that "who has work" is recomputed by the consumer, by scanning, instead of maintained by the writer at the moment it changes. A fourth latch on the old path cannot fix that.

## 3. The replacement structure (design call made; do not reopen)

### 3a. How shipping engines do this, sized for this one

- **Unity DOTS:**
  - a system declares the component sets it reads and writes;
  - `RequireForUpdate` / `RequireAnyForUpdate` skips a system whose query is empty, at the scheduler, for the price of a count check;
  - queries iterate only matching chunks, and structural changes (add/remove component) update the chunk tables at the write.
- **Unreal:** actors register and unregister tick functions (`SetActorTickEnabled`, tick groups and prerequisites). Deadlines go to `FTimerManager` instead of per-tick polling. Subsystems keep their own registries instead of `TActorIterator` walks.
- **Bevy:** `run_if` conditions plus `Added` / `Changed` / `RemovedComponents` filters.
- **Every shipping fixed-step sim:** a frame or pool allocator, so steady state allocates nothing.

Sized for this engine:

- membership sets maintained at the writer (the census);
- one schedule table whose entries declare what they own and skip at dispatch when it is empty;
- per-system preallocated records;
- caches keyed on change events.

It is all plain JS on the worker. The membership columns are laid out so the crowd core can read them later without a second copy.

### 3b. The census: `state.entityIndex`, grown in place, with `src/core/entityQuery.js` as its only API

There is one census and no parallel structure. The existing lanes stay arrays (248 files read them). What changes:

```js
// state.entityIndex (built by ensureEntityIndex, coreSystem.js:988; derived, never saved)
{
  version,                              // bumps on any membership change (exists today)
  byType:    Map<type, Set<Entity>>,    // exists today
  byTag:     Set<Entity>[],             // index = tag bit, 0..61 (MAX_TAGS 30 -> 62)
  byFaction: Map<factionId, Set<Entity>>,   // NEW, maintained by setEntityFaction + spawn/remove
  tagMask:   Uint32Array,               // NEW: 2 words per entity id (ids are recycled positive ints,
                                        // entity.js:150-160), grown by doubling, zeroed at removal;
                                        // replaces the WeakMap mask; the column the core reads later
  timed:     Set<Entity>,               // NEW (stage 3): entities with ttl or despawnAt
}
```

API (entityQuery.js; every reader goes through it):

- `censusCount(state, kind, key)`, where kind is `'type' | 'tag' | 'faction'`;
- `censusAny(state, kind, key, pred)`, an existence test with a hoisted predicate and no array;
- `censusEach(state, kind, key, fn)`, iteration with no copy;
- the existing `queryLane` / `queryTypes` / `queryTagged` (they keep their list-order contract for current callers);
- `retagEntity(state, e)`, which re-evaluates every registered predicate for one entity and moves it between tag sets;
- `setEntityFaction(state, e, factionId)`.

**Single writers, and the event each set rides on:**

| Set reads | Single writer | Invalidating moment |
|---|---|---|
| type | `spawnEntity` (coreSystem.js:425-440), `_removeEntityAtIndex` (:744) and the batch twin (:776) | spawn, remove (exists) |
| factionId | **`setEntityFaction`** (new). All 53 `\.factionId\s*=[^=]` sites in src move to it; spawn literals stay (constructEntity sets the field before `appendEntityIndex`) | the call itself |
| tag predicates over `e.data.*` flags | the owning system, which already writes the flag; it calls `retagEntity` right after (the VAEL and ARCHIVE comments already name these writers: "this file, which syncs after each write") | the call |
| alive | **not a set.** Census membership means "in `entityList`" and ends at removal. A consumer that needs liveness tests `e.alive !== false` on the members it touches (the sets are tiny). This is why the 335 `alive = false` sites need no change | removal |
| team | **no census set** in this job; hostility reads go through radius queries with a per-entity team check at read | — |

**The combat active set** (owned by the combat kernel, kernel.js):

- `activeRoster: Entity[]`, kept sorted by numeric id (binary insert, splice remove; it holds tens of entries), plus a membership `Set`.
- **Joins:**
  - at the kernel's own facades, which already wake the latch: `statuses.schedule` / `statuses.clear` (:105-118), `routeDamage` (:131-134) and `actions.requestAction` (:136-140), each joining its target or actor entity;
  - at the thrown-impact wake (:194): when `statusesRaw.onThrownImpact(payload)` returns true, it joins the impact's struck entity;
  - at the kernel-internal wake sites :423, :478, :522, :604, :624 and :733;
  - on `entity:spawned` for combatant types (:173), so the first `ensureCombatant` lands on the same tick it does today. A recycled id is a new spawn, so the occupant-generation cold path in `ensureCombatant` (runtime.js:66-100) is covered;
  - through `noteCombatantChanged(state, entity)`, exported from kernel.js (a WeakMap from state to the kernel's set). It is called by every live-entity writer of an input to `ensureCombatant`'s warm test, which compares only `data.combatProfileId` (or the type default) and the occupant generation. The writers are listed by `git grep -nE "combatProfileId\s*=[^=]" -- src` (8 files today). A write into a spawn spec before `spawnEntity` needs no call.
- **Leaves:** at the end of its prePhysics pass, when `combatRuntimeBusy(runtime)` is false, or at removal.
- The busy-state writers are all reached through those facades: actions.js:157 (heat), damage.js:591 (heat), statuses.js:241 and :375, and subsystems.js:385 (pendingTransition).
- Rebuilt at kernel init (:171, the one walk) and at load.

### 3c. The schedule: `src/sim/schedule.js`, the one literal file I13 names

```js
// One entry per update system, in today's PRODUCTION_UPDATE_ORDER order.
{
  id: 'faction_vael',
  modes: MODE_BITS,                 // modes where update() is queued (was SYSTEM_MODE_DECLARATIONS)
  listenModes: MODE_BITS,           // modes where the system's bus listeners are in scope; starts as a
                                    // verbatim copy of today's declaration and is NEVER narrowed by a trim
  clock: 'table' | 'near' | 'calendar',
  every: 1 | N, phase: 0..N-1,      // was SYSTEM_CADENCE_TICKS / calendar anchors / hash phase
  dt: 'tick' | 'owed',              // 'owed' = accumulated dt since last run (was strideDt, plants owed dt)
  catchup: 'run' | 'skip' | 'drain',// was the catchupPolicy partitions
  reads: [...], writes: [...],      // I13 read/write sets (names of state roots and census keys)
  idle: null | {                    // the RequireForUpdate rule: skip update() when ALL hold
    modes: MODE_BITS,               //   only in these modes (vael's gate applied to survival runs only)
    owns: ['faction:faction_vael', 'tag:vael'],   // every owned census set is empty
    open(state) { /* the gate's non-census residue, moved verbatim */ },  // returns false
  },
  children: null | Entry[],         // groups: the plants slot
}
```

- `buildSchedule(systemsById)` produces `queues[mode][tick % 30]`, frozen at registry time.
- `scheduledQueue(state)` replaces `updateQueueForThisStep`.
- `entryDt(entry, dt, state)` replaces `updateDt`.
- `isIdle(entry, state)` is a handful of census counts and one call.
- `authoritativeSimStep.js` :87-148 becomes one loop: `for (const e of scheduledQueue(state)) if (!isIdle(e, state)) e.system.update(entryDt(e, dt, state), state);`, then the lifetimeSweep call as today.

**Update scheduling and listener dispatch are separate.** `idle` and `modes` govern `update()` only. Bus listeners keep dispatching through eventBus.js's mode-scoped snapshots (:418-445), which read `listenModes`, never `modes`. A dormant faction still hears `entity:killed`, which is the reason manifest :1222 keeps those systems unscoped. Narrowing a system's listener scope is a behaviour change, so it belongs to a replay-moving stage, with its own handler check.

`authoritativeSystemManifest.js` keeps:

- `PRODUCTION_INIT_ORDER`;
- `SYSTEM_CAPABILITIES`;
- `PRODUCTION_UPDATE_ORDER`, re-exported as `SCHEDULE.map((e) => e.id)` (19 src, 89 test and 15 script importers keep working unchanged).

Every clock table moves into the entries.

### 3d. Pools and change-keyed caches

- Each system keeps one **preallocated per-entity record**, keyed by entity id, created at the join and released at removal. Examples: flight's craft record, which holds the resolved propulsion profile and the propulsion result struct; fields' per-body membership row and provenance ring; weapons' evidence row. The entity shell never grows (I6).
- **Results are written into the record**, never returned fresh. `stepPropulsion(craft, input, out)` fills `out`, and `makeResult` (:1477) is deleted.
- **Caches are keyed on the event that changes their input:**
  - the propulsion profile on loadout or hull change;
  - field constants at field register;
  - the tether acquisition preview on a change of the cursor cell, the player cell or the candidate set version;
  - stunt threat scans on threat-set version or player cell.

  There are no time-based rescans.
- Change detection uses **version stamps** on the owning state, never `JSON.stringify` and never `Object.keys(...).length` (use a `for...in` `hasOwnKeys`).

### 3e. Crowd core vs JS

- Nothing moves into Rust in this job.
- The census membership truth is JS-owned, but laid out as columns (the `tagMask` Uint32Array, and the id-indexed slots) so that TARGET §2's grid can filter `queryRadius` hits by tag by reading the same column. The core never keeps its own membership.
- `queryLane` and `queryTagged` in TARGET §2 *are* these census reads. `queryRadius` is the core grid's, and it is not built here.

### 3f. One structure, no flags, no second path

Each stage deletes what it replaces in the same commit. There is no `SF_` switch between old and new. `SF_QUERY_VERIFY=1` (`auditEntityQueries`) stays as the test-only exactness oracle, extended to the faction sets, the counts and the combat active set.

## 4. Budget table (every row ≥ 0.1 ms gets a mechanism, a stage and an after-value)

| Row (swarm12) | Today | After | Stage | Mechanism |
|---|---|---|---|---|
| flight | .982 | .25 | S4 | per-craft record; profile cached on loadout or hull event (removes the per-tick resolve at flightV3.js:380-391); `stepPropulsion` writes into the record (K1); input normalisation and drive authority into scratch (K12); swept-hull advisory written into the record |
| fields | .945 | .22 | S4 | provenance ring per body replaces slice/push/freeze (P3); K5 scratch arrays; cone constants at register (K4); `_publish` (:1011/:1071/:1099) only on field-set version change; membership pass over the census instead of re-deriving |
| weapons | .888 | .30 | S3 then S4 | S3: `_weaponsQuiet` deleted, the loop runs over the `armed` tag set (written when a loadout gains or loses a weapon) in place of the volatile `weaponShips` lane. S4: projectile evidence recorded on `combat:fire` / impact receipts into a pooled row instead of `sampleProjectileEvidence` per tick (:867, :991); the heatPerShot IIFE (:1991) becomes a function |
| core.lifetimeSweep | .607 | .28 | S3 then S4 | S3: TTL and despawnAt over the census `timed` set instead of the movables clock walk; the `skipQuietClocks` helpers deleted; one POSE-dirty owner. S4: spawn and destroy receipts from a per-tick ring reset after the flush (K3) |
| actions (kernel.prePhysics) | .433 | .05 | S1 | the combat active set replaces the roster walk |
| vaelLiens | .353 | .01 | S1 | gate on census counts; in S2 it becomes the entry's `idle` rule |
| stuntGrammar | .338 | .06 | S4 | threat scan keyed on threat-set version and player cell; `_event` writes into a pooled event row (no `{...p, tick}`) |
| tetherGameplay | .303 | .06 | S4 | `_refreshAcquisitionPreview` (:639/:643/:809) only on a change of the cursor cell, the player cell or the candidate version |
| survivalWave | .299 | .08 | S3 | the wave cohort becomes a census tag set; the dispatch, reinforce, last-three, stragglers, hunt, last-stand and cleared checks (:330-362) run on `entity:killed` / `entity:spawned` of cohort members and on due ticks held in the entry, not as about 15 polls a tick |
| survivalArena | .291 | .10 | S3 | `_containHallScrap` (:1303-1315) and the update polls (:1251-1296) over owned sets (room scrap tag, room solids) |
| swarmArena | .273 | .10 | S3 | the `_holdInViewReleases` walk (:1133) over the held-release set; the brood step over its cohort set |
| aiPorts | .255 | .03 | S5 | the held maneuver lives in the flight craft record; flush, sort and replay deleted (question 2) |
| plants | .209 | .10 | S2 | schedule group entries; door, sector and stride bookkeeping and the per-plant profiler record deleted (the record runs only under `--profile`) |
| input | .183 | .08 | S4 | the per-tick `new Set()` (:1906) and per-tick objects into scratch |
| core.preStep | .183 | .15 | S3 | `refreshVolatileEntityIndex` and its 8-tick period deleted (the tags are written by their owners); `packCombatTable` and prevPos stay for TARGET §1 |
| archiveRedaction | .174 | .01 | S1 | `ARCHIVE_TAG` narrowed to real archive bodies; gate on census |
| combat | .134 | .05 | S3 | `_combatQuiet` deleted; regeneration over a `regenerating` set joined at damage and left at full |
| mining | .131 | .05 | S3 | the latch (:346-372) deleted; the pickup pass over the census `pickup` family; beam work only while firing |
| 44 rows < 0.1 | 1.138 | .30 | S1, S2, S3, S5 | S1: understory, verge and frontier gates (.110 to .03). S2: idle rules for systems whose first statement is already a dormant return; the Swarm partition loses Adventure-only and DOM-guarded systems (update only). S3: killReplay's Swarm branch deleted (I54, .098 to 0); killcamTape closes tracks on `entity:destroyed` (S5 audit). S5: Swarm pollers (swarmElites, swarmChain, swarmDrops, survivalRun and others) on events |
| **C total** | **8.12** | **2.28** | | **3.5x by C alone. TARGET §1 (preStep to about .04) and TARGET §3 (presentation publish out of lifetimeSweep, about −.12) bring it to about 2.05** |

Stage running totals (expected C, quiet machine): S1 **7.15**, S2 **6.7**, S3 **5.1**, S4 **2.7**, S5 **2.3**.

## 5. Stages (each lands alone, wired in, deletes what it replaces, and the game works after each)

### Stage 1 (5 h, replay-exact): the census grows in place, the combat active set, the faction gates

1. **The census.** In `entityQuery.js`:
   - `MAX_TAGS` 30 → 62, with the mask moved to `index.tagMask` (Uint32Array, 2 words per id);
   - `byFaction` plus `censusCount` / `censusAny` / `censusEach` / `retagEntity` / `setEntityFaction`.

   In `coreSystem.js`, `appendEntityIndex`, `removeEntityIndex`, `ensureEntityIndex` (:988), `repairEntityIndex` (:1072) and `clearEntityIndex` (:1162) maintain and rebuild `byFaction` and `tagMask`.
2. **Faction writes.** Move all 53 `.factionId =` writes to `setEntityFaction`. List them with `git grep -n "\.factionId\s*=[^=]" -- src`. Writes to `e.data.factionId`, if any gate reads them, become the same call.
3. **Data-flag writes.** Every system that writes a data flag a tag predicate reads calls `retagEntity` after the write. The vael flags are lienMass, lineHeadId, overrideTender, lienAnchor, vaelPatrol, vaelWritTender, vaelLance and vaelDebtor. List the writers with `git grep -nE "(lienMass|overrideTender|lienAnchor|vaelPatrol|vaelWritTender|vaelLance|vaelDebtor)\s*=[^=]" -- src`. Do the same for the archive, understory, verge and frontier flags in their gates. Widen `VAEL_TAG` (faction_vael.js:393) so it covers every flag in the gate.
4. **The five gates become census tests, logic moved verbatim:**
   - vael :2129-2141: `censusAny(state,'faction','faction_vael',isAlive) || censusAny(state,'tag',VAEL_TAG,vaelGateBody)`, where `vaelGateBody` keeps the lienMass-any-liveness rule;
   - `Object.keys(v.liens).length` becomes `hasOwnKeys`;
   - understory, verge and frontier the same way.

   `ARCHIVE_TAG` (:82-88) drops its bare `e.type === 'station'` acceptance. Its station clause becomes `_deskKind`'s station clause (:669-674): archive faction, `READING_ROOM_STATIONS` or reading-room services. Faction is now single-writer, and stationId and services are spawn-time. The subset keeps list order, so `_scanDesks` tie-breaks are unchanged. Verified: all six `ARCHIVE_TAG` readers are in faction_archive.js (:684, :892, :980, :1706, :1864, :2007). Each one filters by an archive marker or by `_deskKind`, and none uses a plain station.
5. **The combat active set** (section 3b) in `kernel.js`:
   - prePhysics walks `activeRoster`;
   - postPhysics' first-seen ensure walk (:352) walks the same set;
   - joins publish nothing. prePhysics publishes `state.combatRuntime.quietLatched = !sawBusy` every tick, which is what the arming tick publishes today. postPhysics publishes `postPhysicsQuietSkipped = true` when no member lacked a runtime row, and `false` otherwise. The only readers of these two flags are the three tests named in section 10 (`combat.js:85` writes the same `quietLatched` field for its own latch, which stage 3 deletes).

   The oracle (`test/combat-active-set-oracle.test.mjs`, also run under `SF_QUERY_VERIFY=1`) checks every tick of an 1,800-tick swarm12-shaped fight and an Adventure fixture. It walks the full old roster, and for each non-member it runs the old loop body against a structured clone of its runtime. It asserts that the clone comes back unchanged, that no physics response was written and that no status changed. It also asserts that every entity with `combatRuntimeBusy` true, or with no runtime row, is a member.

   **DELETED:** `quietLatch` and `COMBAT_PREPHYSICS_QUIET_RESCAN_S`, `sortedEntitiesForTick` with its cache and revision fields, `ROSTER_LANES`, `combatTickIndexVersion`, `combatTickEntitySource` (only `test/first-use-keys-3-walkers.test.mjs` imports it; rewrite that test against the active set), the `appendMarkedEnvironment` per-tick call (marked environment joins when marked), and `noteCombatPrePhysicsWake`, whose calls become joins.
- **Files changed:** `src/core/entityQuery.js`, `src/core/coreSystem.js`, `src/combat/kernel.js`, `src/systems/faction_vael.js`, `faction_archive.js`, `faction_understory.js`, `faction_verge.js`, `faction_frontier.js`, the factionId and flag writer sites the greps list, and the live `combatProfileId` writers (expect about 45 files).
- **Created:** `test/census-faction-tags.test.mjs` and `test/combat-active-set-oracle.test.mjs`.
- **Deleted:** code only.
- **Checks:**
  - `node scripts/test-kit/own-tree.mjs --own=<files> -- node --test test/census-faction-tags.test.mjs test/combat-active-set-oracle.test.mjs test/entity-query*.test.mjs test/first-use-keys-3-walkers.test.mjs`;
  - `SF_QUERY_VERIFY=1 npm run -s check:sim` (the hash unchanged);
  - `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/rebuild-c-s1` (all 17 exact);
  - the matched bench from section 1.
- **Expected number:** the six stage rows go from 1.07 to ≤ 0.10, and C from 8.12 to about **7.15**.

### Stage 2 (6 h, replay-exact): one schedule file

1. Create `src/sim/schedule.js` (section 3c). It imports the hash-phase helpers from `activityScheduler.js` for now. Move `resolveActiveSimMode`, `SIM_MODE` resolution, `isCatchupPresentationSkip` (saveSystem.js:98), the partition and drain logic and `updateDt` into it. Move `strideDt` across verbatim, for the 10 importers and plants/otherSide.js:20.
2. Move every clock table out of `authoritativeSystemManifest.js` into the entries: `SYSTEM_CLOCK`, `CALENDAR_CLOCK_*`, `NEAR_CLOCK_IDS`, `TABLE_CLOCK_IDS`, `SYSTEM_CADENCE_TICKS` and the `SYSTEM_MODE_DECLARATIONS` rows. Each declaration row is copied into both `modes` and `listenModes`. Re-export `PRODUCTION_UPDATE_ORDER` from the schedule. `eventBus.js` reads listener scopes from `listenModes`, and a test asserts that every system's listener scope equals today's declaration.
3. The stage 1 gates move out of the systems' `update` into their entries' `idle` rules: `owns` plus `open` holding the non-census residue verbatim, such as `state.run?.kind === 'survival'`, `!v.pageNine`, `hasOwnKeys(v.liens)` and the archive traffic timers. Every other system whose `update` *starts* with a dormant early return gets the same treatment, with its own collection as `open`. Only first-statement returns qualify, because then skipping the call equals the return. **In Adventure, vael stays always-run** (it spawns its own traffic): its `idle.modes` is Swarm only, as the gate was.
4. **Partition trim** (`engine.schedule-partition-trim`, first half): Adventure-only and DOM-guarded systems lose the Swarm bit in `modes` only; `listenModes` is untouched. Drop a bit only where the system's `update` returned at its first statement in Swarm, so skipping the call is exact. The duplicate-recorder half moves to stage 3: killReplay and killcamRecorder do real Swarm work today, and dropping it moves replays.
5. **Plants:** the plants slot becomes a group. **DELETED** from `plantsRuntime.js` (no saved state; it lives on the instance): `liveDoorFor`, `_plantsByDoor`, `_profileKeysByDoor`, `_sectorLists`, `_flightPhases`, `_updateFlightSlot`, `FLIGHT_PLANT_STRIDE` and the owed-dt fields. Plant entries carry `modes` (door), a `sectors` set, `every`/`phase` (today's hashed stride) and `dt: 'owed'`.
6. `authoritativeSimStep.js` :87-148 becomes the one loop.
- **Files created:** `src/sim/schedule.js`, `test/schedule-queue-parity.test.mjs`. The parity test stores the HEAD queue id lists for every mode × tick%30 × catch-up state, captured **before** deleting catchupPolicy, and asserts the schedule reproduces them.
- **Changed:** `src/core/authoritativeSimStep.js`, `src/runtime/authoritativeSystemManifest.js`, `src/core/registry.js:316`, `src/core/sim.js:17`, `src/core/saveSystem.js:98`, `src/core/eventBus.js`, `src/systems/plants/plantsRuntime.js`, `src/systems/plants/otherSide.js`, the 10 `strideDt` importers (import path only), `src/ui/gameGraphModules.js:289` (listing), the faction files (gate to entry) and the 12 catchupPolicy tests (re-pointed or deleted where they pin partitions).
- **DELETED:** **`src/core/catchupPolicy.js` (441 lines, whole file)**, about 700 lines of manifest clock tables, the plants door scheduler, and the five in-update gates (now entries).
- **Checks:** the parity test; `npm run -s check:sim` (hash unchanged); behaviour-lock exact; the matched bench; `git grep -n "catchupPolicy" -- src test scripts` returns nothing.
- **Expected:** plants .209 to .10; small rows to about .70; C about **6.7**.

### Stage 3 (6 h, plays-the-same; the lead re-records after): the fight passes run over owned sets

1. **Census `timed` set:** joined at spawn or when ttl or despawnAt is written, left at removal. `lifetimeSweep` (:878-986) walks `timed` for expiry instead of the movables clock walk. **DELETED:** `skipQuietClocks` (:26-95, :916-919). One owner marks POSE dirty: the transform recorder in the sweep, while `collectDirtyIds` stays.
2. **Writer-maintained tags replace the volatile lanes:**
   - `armed` is written by the loadout owner;
   - `aiPiloted` is written where the AI pilot is attached and detached.

   **DELETED:** `refreshVolatileEntityIndex` and `VOLATILE_INDEX_PERIOD_TICKS` (coreSystem.js:2172-2200); the `aiShips` / `weaponShips` lanes become `censusEach` over the tags (`git grep -n "aiShips\|weaponShips" -- src` lists every reader).
3. **weapons:** **DELETED** `_weaponsQuiet` (:818-865); the loop (:940) walks `armed`.
4. **combat.js:** **DELETED** `_combatQuiet` (:1438-1458); regeneration walks a `regenerating` set.
5. **Fight systems:**
   - survivalWave: a cohort tag; its polls run on cohort events plus due ticks.
   - survivalArena and swarmArena: owned sets (sections 2 and 4).
   - mining: **DELETED** the latch; the pickup pass runs over the `pickup` family.
6. **Killcam** (the duplicate-recorder half of `engine.schedule-partition-trim`): **DELETED** killReplay's Swarm branch, including the nearestOther walk per tick (:411-423, I54). killReplay loses the Swarm bit in `modes`. Its `listenModes` are narrowed only where its handlers have no other Swarm consumer; check each handler. The Swarm killcam is `killcamTape` alone. `killcamTape.js:240-253` stops calling `findAlive(list, id)` and closes tracks on the `entity:destroyed` receipt (S5 audit).
- **Files changed:** `src/core/coreSystem.js`, `src/core/entityQuery.js`, `src/systems/weapons.js`, `src/systems/combat.js`, `src/systems/survivalWave.js`, `src/systems/survivalArena.js`, `src/systems/swarmArena.js`, `src/systems/mining.js`, `src/systems/killReplay.js`, `src/sim/killcamTape.js`, the `armed` / `aiPiloted` writers, the lane readers, and `src/sim/schedule.js` (idle rules for the converted systems).
- **DELETED:** code only.
- **Checks:**
  - `node --test` on each touched system's tests;
  - `npm run -s check:sim` deterministic run-to-run (20 repeats);
  - behaviour-lock run-to-run deterministic, with event and population digests close to the stage 2 record;
  - the matched bench;
  - the lead re-records the 17 replays and 47-A.
- **Expected:** C about **5.1**.

### Stage 4 (6 h, plays-the-same; re-record): per-tick results pooled, caches keyed on events

1. **flight:** the per-craft record (section 3d). `stepPropulsion(craft, input, out)`; **DELETED** `makeResult` (propulsionKernel.js:1477) and the per-tick `resolvePropulsionProfile` (flightV3.js:380-391). The profile is resolved on loadout or hull events. Also K12 (driveAuthority :71, :108), K11 (orbitAssist), K13 (pursuitSlotAssist) and K14 (flightTelemetry: the player diagnostics tree only when a reader is subscribed).
2. **fields:** the provenance ring replaces impulseKernel.js:700-706 (P3); K4 constants at register; K5 scratch; K9 numeric comparator; `_publish` on version change only.
3. **weapons and stunt evidence on events:** `sampleProjectileEvidence` is deleted as a per-tick pass, and evidence is written into pooled rows at fire and at impact. `stuntFlightEvidence.update` (:93) scans threats only on a change of threat version or player cell. The stuntGrammar `_event` row is pooled.
4. **tether:** the preview is keyed (section 3d). **input:** scratch instead of `new Set()` (:1906).
5. **Receipts:** the spawn and destroyed receipts come from a per-tick ring reset after `bus.flush` at the end of the sweep (K3). Any listener that keeps a receipt past its call copies it. The test asserts that no listener holds the object.
6. **Ratchet:** tighten `scripts/engine/ratchets.json` `simStepWire.bytesPerTickMeanMax.swarm12` to the measured value plus 10%. The commit message carries the run.
- **Created:** `test/sim-hot-path-steady-alloc.test.mjs`, the I17 gate. Run it under `node --expose-gc`. After a warm fixture (a swarm12-shaped room), it calls each pass 10,000 times in isolation: census `censusEach` / `censusCount`, `scheduledQueue` + `isIdle`, the combat active-set prePhysics, the flight craft pass and the fields pass. It calls `gc()` before and after and asserts that `process.memoryUsage().heapUsed` grows by less than 64 KiB. That is the same coarse counter `simStepProfiler.js:24-27` uses, read over enough calls to see a per-call allocation.
- **Changed:** `src/systems/flightV3.js`, `src/core/flight/propulsionKernel.js` and its flight helpers, `src/systems/fields.js`, `src/core/fields/fieldStepAccelerator.js`, `src/combat/impulseKernel.js`, `src/core/fields/fieldKernel.js`, `src/systems/weapons.js`, `src/combat/stuntProjectileEvidence.js`, `src/combat/stuntFlightEvidence.js`, `src/systems/stuntGrammar.js`, `src/systems/tetherGameplay.js`, `src/systems/input.js`, `src/core/coreSystem.js`, `scripts/engine/ratchets.json`.
- **DELETED:** `makeResult` and the per-tick resolve; the slice, push and freeze history; the per-tick evidence pass.
- **Checks:** as stage 3, plus the alloc test. Secondary: bench alloc ≤ 1,000 KiB per tick.
- **Expected:** C about **2.7**.

### Stage 5 (5 h, plays-the-same; re-record): Adventure owners onto the census, the last private clocks deleted

1. **Take the Adventure baseline first:** `node scripts/bench-sim-fight.mjs --scene=adventure --steps=1800 --warm=900 --profile`. The only Adventure file today (12-07 08:57) has no profile and 120 ticks. This stage's Adventure rows are judged against that baseline.
2. **Census consumers in Adventure.** These do not run in swarm12; they move the Adventure step:
   - the faction quartet's four `entityListOf` copies (S1 audit) become `censusEach`;
   - the calendar-family `_actor()` scans become cached ids, released on `entity:destroyed` (systemic idea 6);
   - lamplighter (S2), rubric `hostileNear` (A3), `playerHoldsLine` (A4, an attachments `heldLines` count kept by the attachments owner), the sim half of the sense-pip scan (U2, `src/ai/adventureSenses.js:191-205`, AI file), and breakwaterSpur's entity-map spread (E1) become census and grid reads.
3. **strideDt is gone:** all 28 `strideDt` calls become entries (`every`, `dt: 'owed'`). Move `activityScheduler.js`'s functions, including `takeNearWorkSlice` and `stampNearWorkBudget` (meta.scheduler-01's budget), into `schedule.js`. **DELETE `src/core/activityScheduler.js` (312 lines)**, and re-point its 9 src importers and 6 tests.
4. **Remaining live latches** (meta.scheduler-02) become `idle` rules. Fold in aiPorts (question 2).
5. **Ratchets:** add `entityListWalkPerFile` (the count of `entityList` walks per sim-side file, tighten-only) and `strideDtCalls: 0` to `ratchets.json`, enforced by `scripts/engine/check-arch.mjs`.
- **Files changed:** the Adventure systems named above (helix S3, reactive matter S4/P1/P7, bombs P2, planetRuntime P9, economy E3/E9, features E2/E5-E7, missions E8; see section 9), `src/sim/schedule.js`, `src/systems/aiPorts.js`, `src/systems/flightV3.js`, `scripts/engine/check-arch.mjs`, `scripts/engine/ratchets.json`.
- **DELETED:** `src/core/activityScheduler.js` and `strideDt`.
- **Expected:** swarm12 C **≤ 2.3**. Adventure: every converted row must fall. The total C-equivalent is reported before and after.

## 6. The kill rule (after stage 1, before stage 2 starts)

Run the matched bench: `--source-baseline=<pre-S1 sha> --source-modules=<S1 files> --rounds=2 --steps=1800 --warm=900 --profile`. Stage 1 stands only if **all three** hold:

1. **Exact.** The `npm run -s check:sim` hash is unchanged, all 17 behaviour-lock replays are exact, and the active-set oracle reports zero busy combatants missing from the set over 1,800 ticks.
2. **The rows moved.** The six stage 1 rows (actions, vaelLiens, archiveRedaction, understoryGardens, vergeCourt, frontierHomesteads) sum to ≤ 0.20 ms in **every** stage arm. Today they are 1.07.
3. **The total moved the right way.** C in each stage arm is below its paired base arm, in both pairs. This is a direction check only. The expected ratio is about 0.88, but same-code arms differ by about ±20%, so a ratio threshold here would fail correct work. The six-row sum in condition 2 is the real signal, since it sits far outside the arm spread.

If any of the three fails, revert stage 1's own hunks only. The lead then changes the design: a writer-maintained census that cannot carry these six rows will not carry the other fifty-six. **No second attempt at the same design, and no tuning loop.** Each later stage carries its own row check in the same form: its listed rows at or under the section 4 after-values in both arms. Otherwise that stage reverts and the lead decides.

## 7. Risks

- **Determinism.** Stages 1 and 2 must not move the 47-A hash or any of the 17 lock replays. A moved hash there is a bug in the change. Stage 3 moves replays: the order changes from list to set, killReplay's ring goes, and stunt evidence timing shifts. Stages 4 and 5 move replays too: the evidence timing and receipt pooling in 4, the aiPorts fold and the Adventure census reads in 5. Each is judged "plays the same" (deterministic run-to-run, nothing crashes, event and population digests close to the previous record). The lead re-records the 17 replays and the 47-A golden right after each.
- **Saves.** The census, the tag masks, the schedule queues and the combat active set are all derived. They are rebuilt at load (`ensureEntityIndex` and the kernel init walk). The plants scheduler state lives on the system instance. **No saved shape changes, so no migration.** If the builder finds a scheduler field under `state.*` that the save serializes, that field is dropped by a migration step in `saveSystem.js` in the same commit.
- **Player-visible failures if a join is missed:**
  - a ship stuck overheated or a status that never expires (a missing combat join);
  - a Vael, Understory or Archive contract that never starts in Adventure (a missing faction or retag call);
  - a Pit plant that never fires (a wrong plant `sectors` or `modes`);
  - a projectile or pickup that never expires (a missing `timed` join).
- **The one thing most likely to sink it: a writer that changes what a set means without telling the census or the active set.** A system then silently does not run, no error is thrown, and the bench looks great. The defences:
  1. single writers (`setEntityFaction`, `retagEntity`, and the kernel facades);
  2. `SF_QUERY_VERIFY=1` extended to the faction sets, the counts, the `timed` set and the combat active set, so that under test every tick compares the census with a full walk;
  3. the dual-run oracle tests;
  4. the behaviour-lock replays, which run the Adventure routes.

  The greps in stage 1 steps 2 and 3 are the writer audit. A writer outside them is the bug to look for first.
- **Collisions with other replacements:**
  - `src/systems/flight.js` (legacy) is deleted by F8-PHYSICS-CONTACT, not here. C edits `flightV3.js` only.
  - killReplay is I54's job; C deletes only its Swarm branch, which I54 already rules.
  - `combatTable.js` is TARGET §1's job; C does not touch it.
  - aiPorts and `adventureSenses.js` belong to replacement B; see question 2.
- **In-flight working-tree edits, as of 2026-12-07.** Uncommitted trims of audit items sit in `lamplighter.js` (S2), `matter/reactive/step.js` (S4), `fields/thermalFields.js` (K8), `breakwaterSpur/runtime.js` (E1), `bombs.js` (P2), `planetRuntime.js` (P9), `economy.js`, `input.js`, `simLaneMain.js` and `combat/attachments.js`. Read them at HEAD with `git show HEAD:<path>`. Run every check through `own-tree.mjs --own=<your files>`. When stage 4 or 5 reaches one of these files, land on top of whatever has committed by then, and edit only your own hunks.

## 8. Files owned, and files not to touch

- **Owned across the job:**
  - `src/sim/schedule.js`, `src/core/entityQuery.js`, `src/core/coreSystem.js` (census, sweep and preStep hunks), `src/core/authoritativeSimStep.js`, `src/runtime/authoritativeSystemManifest.js`, `src/core/catchupPolicy.js` (deleted), `src/core/activityScheduler.js` (deleted);
  - `src/combat/kernel.js`;
  - the systems named per stage, and the writer sites the stage 1 greps list;
  - `scripts/engine/ratchets.json` and `scripts/engine/check-arch.mjs` (ratchet rows only).
- **Not to touch:**
  - `src/systems/physics*` and the Rapier owner (A);
  - `src/ai/**`, `tacticalAI`, `src/world/activityRuntime.js` `classifyWorld` (:2247, physics and AI rows);
  - `src/combat/combatTable.js`, the presentation publisher, `src/render/**`, `src/ui/**` (except the one listing line at gameGraphModules.js:289);
  - `src/systems/flight.js`;
  - the I13 reorder.

## 9. The 64 audit findings (`.devshots/perf-audit-2026-12-07.md`), mapped

Sim-side, every finding has a stage:

| Finding | Stage | How |
|---|---|---|
| S1 (the hand-rolled scan family) | S1 (the five gates), S5 (faction quartet `entityListOf`, calendar `_actor()`) | census reads |
| S2 lamplighter (in flight) | S5 | census |
| S3 helix `JSON.stringify` | S5 | version stamp |
| S4, P1, P7 reactive matter (S4 in flight; Adventure) | S5 | pooled sort keys, no template strings |
| S5 killcamTape `findAlive` | S3 | `entity:destroyed` receipt |
| K1 propulsion result tree | S4 | |
| K3 spawn receipt | S4 | |
| K4 cone constants | S4 | |
| K5 impulse budget arrays | S4 | |
| K6 and P5 massline def | S4 | normalised once at attachment creation; `combat/attachments.js` is in flight |
| K8 thermal (in flight) | S4 | |
| K9 fieldKernel comparator | S4 | |
| K11 orbitAssist | S4 | |
| K12 driveAuthority | S4 | |
| K13 pursuitSlotAssist | S4 | |
| K14 flightTelemetry | S4 | |
| P3 impulse provenance | S4 | |
| K10 eventBus single-receipt wrappers | S4 | pooled with the receipts |
| K15 `coreFreeFlight` brute test | none | fallback only; wasm runs; left |
| K16 staged-spawn copy | none | quest-scoped by design; left |
| K2 collision proxy sweep | replacement A | charged to physics |
| K7 `leanTransport` | none | worker boundary and publication; not a step row |
| P4 AI decision records | replacement B | |
| P2 bombs (in flight) | S5 | |
| P6 spectrum | S5 | |
| P8 missile seeker O(C²) | S5 | the weapons.js:2306-2316 volley dedupe uses a per-volley id set |
| P9 planet influence (in flight) | S5 | |
| A3 rubric `hostileNear` | S5 | |
| A4 `playerHoldsLine` | S5 | |
| E1 breakwaterSpur (in flight) | S5 | |
| E2 to E9 | S5 | version stamps, cached ids, census reads |
| U2 sense pips | S5 for the sim half | AI file, with B; the HUD half is the UI lane's |

Not C's: R1-R5, U1 and U3-U6, G1-G6, A1, A2 and A5-A8 run on the main thread (render, HUD, audio). They go to the render and screens lanes and are not part of this number.

## 10. Tests: add, rewrite, delete

- **Add:**
  - `test/census-faction-tags.test.mjs`: `setEntityFaction` moves sets; `retagEntity` after a flag write; tags 31 to 62 work; `tagMask` is zeroed on id recycle;
  - `test/combat-active-set-oracle.test.mjs`;
  - `test/schedule-queue-parity.test.mjs`;
  - `test/sim-hot-path-steady-alloc.test.mjs`;
  - one idle-rule test per converted system: the system is skipped when its sets are empty and runs on the first member.
- **Rewrite:** `test/first-use-keys-3-walkers.test.mjs` (against the active set); `test/combat-prephysics-quiet-latch.test.mjs`, `test/combat-postphysics-quiet-skip.test.mjs` and the combat cases in `test/fb-quiet-latch-five.test.mjs`, which now pin the active set's flag publication (section 3b); and the catchupPolicy and activityScheduler tests, re-pointed to `schedule.js`. A test that pins a deleted latch, a partition list or the 30-tag cap is rewritten with the new rule in its message.
- **Delete:** tests whose only subject is `catchupPolicy` internals, `sortedEntitiesForTick` caching, quiet-latch rescan windows, or `VOLATILE_INDEX_PERIOD_TICKS`.

## 11. Done means (numbers)

- swarm12 C **≤ 2.3 ms** after stage 5, and about **2.05** once TARGET §1 and §3 land. Every section 4 row is at or under its after-value in a matched run.
- `catchupPolicy.js` and `activityScheduler.js` are gone. `git grep -n "strideDt\|_weaponsQuiet\|_combatQuiet\|quietLatch\|skipQuietClocks\|VOLATILE_INDEX_PERIOD_TICKS\|sortedEntitiesForTick" -- src` returns nothing.
- The `entityListWalkPerFile` ratchet is pinned at its stage 5 value, and the five faction gates hold zero walks.
- The I17 steady-allocation test is green. swarm12 alloc is ≤ 1,000 KiB per tick (a hint), and the `simStepWire` ratchet is tightened.
- The schedule is one file. Every update system is one entry with modes, clock, cadence, dt rule, catch-up rule, read and write sets, and an idle rule or none. No system keeps a private clock.

## Review folded

Advisor review before writing, folded in:

- the per-row budget table, with the 2.0 gap named as question 1;
- the 301 stations traced to their consumers;
- the I13 file name and the absorbed job ids;
- a single writer for every set field, with `alive` deliberately not a set;
- the 12-04 profile labelled as composition only, and the in-flight files marked;
- GC budgeted against the maxes;
- importers listed for every deleted path, and the collisions named;
- stage 1 kept replay-exact, with the steps pinned; the kill rule rests on the six-row sum (1.07 to ≤ 0.20, far outside the arm spread), and the total is checked for direction only.

Advisor review after writing, folded in:

- the kill rule's total condition is now direction-only;
- schedule entries carry separate `modes` (update) and `listenModes` (bus scope), so stage 2's partition trim cannot unsubscribe a listener, and the duplicate-recorder trim moved to stage 3;
- the combat active set's join list now includes the thrown-impact wake (kernel.js:194) and live `combatProfileId` writers, the oracle asserts that the skipped body is a no-op, and the flag publication and latch tests are named;
- the matched bench's `--rounds` support and its file-existence limit are verified, with a fallback for stages that add or delete files;
- the `ARCHIVE_TAG` readers are verified to filter by marker.

## Critic review (Opus, 12-08): required fixes before a builder starts

VERDICT: UNSOUND

Stages 1 and 2 are a sound base, with the fixes in items 4-11 and 15-16 below: one census, one schedule file, empty-set skipping, and the combat active set. Stages 3 to 5 cannot reach 2.3 ms. Their after-values contradict the composition data the brief itself quotes. Four of the stage 4 caches would break play, and stage 3 deletes a data source that a live system still reads. The number also leaves out 3.3 ms of the measured tick, and hitches are never gated. Realistic C after all five stages is about 4.5-5 ms, roughly 1.7x, not 3.5x.

Defects (file:line evidence, then the change to the brief)

1. Stage 4's after-values cannot be reached from the brief's own composition data.
   - **flight .982 to .25 needs 75% of the work gone.** The 12-04 split (brief §2a) is stepPropulsion 366, self 161, swept-hull advisory 99, profile resolve 97, normalizeCraftInput 70, drive authority 51, writePhysicsControl 49, out of 1147. Pooling removes allocation, not arithmetic. The profile resolve is already cached at HEAD (propulsionCatalog.js:420-460: `MERGED_PROFILE_CACHE` plus `hydrateDerivedRuntimeProfile`). Realistic floor is about .55.
   - **fields .945 to .22 is unsupported.** The nested rows are fields.forces .367 and fields.members .312. Membership is spatial: fieldStepAccelerator.js:1145-1200 calls `helpers.queryRadius` and runs per-field distance tests. A type, tag or faction census cannot answer "which bodies are inside this field".
   - **core.lifetimeSweep .607 to .28 contradicts §2a.** Bus flush 191, publishPresentation 128 and `_removeEntityAtIndex` 98 are 63% of the row, about .38 ms. C leaves all three in place (bus.flush at coreSystem.js:986, publish at :942-948, publish deferred by question 1).
   - **Allocation caps what pooling can save.** GC is 333.7 ms over 1,800 ticks, about 0.19 ms per tick.
   - **Change:** re-budget stage 4 to about −0.8 ms. Charge flight math, fields forces and membership, and the spatial rows to the TARGET §1/§2 jobs. State C's honest target as about 4.5 ms.

2. Stage 4's change-keyed caches break play, or do not touch the row they claim.
   - **Tether preview** (tetherGameplay.js:1252-1300). The ranking in `stabilizeMasslineSelection` depends on candidate positions, which move every tick. A key of cursor cell, player cell and candidate-set version misses that motion, so the highlighted tether target goes stale on the core F verb. The row is spiky (p50 .056, p95 1.61), so the cost is each refresh, and a cache does not make a refresh cheaper.
   - **Stunt threat scan** (stuntFlightEvidence.js:93-140). It computes the swept minimum clearance of each threat once per tick and opens tracks when intercept time is between .2 and 1.2 s. Skipping ticks loses near-miss stunts.
   - **fields `_publish` only on field-set version change** (fields.js:2985-3030). It copies `center`, `dir`, `phase` and `engaged` every tick for fields that move. VFX and HUD would freeze on moving fields.
   - **`sampleProjectileEvidence`** (stuntProjectileEvidence.js:51-75). It records the player pose history and surface histories every tick. Emission later reads them (`flightSolution(state, record.playerHistory, owner)` and `surfaceSolution`), so the evidence cannot be "written at fire and impact".
   - **stuntGrammar `_event`** runs inside bus dispatch (stuntGrammar.js:114 and :222), not in the stuntGrammar update row. Pooling it moves none of the .338.
   - **Change:** delete these mechanisms from stage 4. Spatial scans go to TARGET §2's per-step grid (`queryRadius`). Pose histories read the one I54 pose ring (killcamTape), at emission.

3. Stage 3 deletes a live data source.
   - survivalResults.js:22 and :1113 call `captureKillReplay`, which reads `samplesFromRing()` (killReplay.js:114-138).
   - Only the Swarm branch feeds that ring (killReplay.js:411-423), and the branch is what stage 3 deletes.
   - Its output feeds the share-code black box (runShareCode.js:85-91) and the unique-wreck black box (uniqueWrecks.js:1418-1422).
   - I54 (INVARIANTS.md:100) and F-TAPE-SCARS (:191) allow deleting the ring only after survivalResults moves to the sealer.
   - **Change:** stage 3 builds the black-box sealer over the killcamTape ring and moves survivalResults.js in the same commit, or keeps the branch.

4. The stage 1 kill rule rests on a vael composition nobody has measured.
   - Swarm enemy specs take the definition's faction (enemySpawnSpec.js:185 and :353). `warden_escort` is a Swarm specialist (specialistPlans.js:158, waveMaterialization.js:506) and carries `faction_vael` (enemies.js:451-452). While one is alive, the vael gate is open and the full update runs.
   - `ensureVaelState` (faction_vael.js:219-370) runs before the gate every tick. It is a save-normalization pass: `Object.keys` over six maps and `dropMalformed` over six arrays. The other four gated systems also do work before their gates: `ensureUnderstoryState`, `ensureAuthoredReceiver` and `_reseedDestroyedReceiver` (faction_understory.js:2130-2132), `ensureArchiveState`, `ensureVergeState` and `ensureFrontierState`.
   - The 12-04 cpuprofile shows all five faction files under 2 ms in total, so there is no composition at all for vael's .353 (p50 .361 per call).
   - **Change:** have the stage 1 oracle test count gate-open ticks in swarm12. Move the ensure*State normalization to load and to the writers. Base kill condition 2 on actions plus archiveRedaction (.607 to ≤ .08), and judge vael only on gate-closed ticks.

5. Stage 2 cannot stay replay-exact under its own "first-statement return" rule.
   - understory runs two receiver methods before its gate (faction_understory.js:2130-2131).
   - verge's dormant branch still runs `_tickTreatment` (faction_verge.js:1922).
   - vael, archive and frontier call their ensure*State before the gate.
   - Moving any of the five gates into an `idle` rule skips that work.
   - **Change:** hoist the pre-gate work first (item 4), or keep these five gates inside `update`.

6. Stage 2's −0.45 ms is largely profiler artifact.
   - Skipping a system whose first statement returns saves only the call, plus the profiled `now()` pair and record (authoritativeSimStep.js:127-133).
   - Plants' per-plant record runs only under `--profile`. In the new loop, each plant child entry is profiled again by the stepper.
   - The proposed one-loop rewrite of :87-148 also drops the split between the measured and unmeasured paths.
   - **Change:** stage 2 claims 0 ms and is gated on parity and exactness. Keep both stepper paths.

7. Importers the brief misses.
   - **activityScheduler.js has 11 src importers, not 9.** They include src/ai/stack.js:20 (`shouldOwnerThink`, replacement B's think clock, a file §8 forbids) and src/world/activityRuntime.js:30, which §8 also fences off. Two scripts import it as well: scripts/probe-catchup-cost.mjs and scripts/scratch-genie-packets.mjs.
   - **The manifest's clock exports** (TABLE_CLOCK_IDS, NEAR_CLOCK_IDS, CALENDAR_CLOCK_IDS, SYSTEM_CLOCK, getSystemClock, systemCadenceTicks) are imported by src/core/bootSystemInit.js, src/runtime/registryLifecycle.js, src/systems/secondRinse.js, src/core/sim.js and scripts/engine/inventory.mjs. About 25 tests import them too (TABLE_CLOCK_IDS 8, getSystemClock 10, SYSTEM_CLOCK 5). None are in stage 2's changed list.
   - **strideDt** is 17 calls in 10 files. The "28" counted the import lines and the definition. otherSide.js:20 imports `resolveActiveSimMode` and `SIM_MODE`, not strideDt.
   - **Change:** list all of these in stage 2 and stage 5. Stage 5 either goes through replacement B's lane for stack.js or keeps `shouldOwnerThink` exported from schedule.js.

8. The combat active set misses type changes after spawn.
   - `ensureCombatant`'s warm test compares against `data.combatProfileId || DEFAULT_COMBAT_PROFILE_BY_TYPE[type]` (runtime.js:78-81).
   - Live type flips exist:
     - farEncounterOutcomes.js:206, ship to wreck, which changes the default profile from `standard_ship` to `tether_anchor` (combatDefs.js:630-634);
     - world.js:4450 and :4802;
     - missionSpawningOps.js:715.
   - Today's roster walk rebuilds these entities. The active set would not.
   - **Change:** call `noteCombatantChanged` from `syncEntityTypeLaneMembership` (coreSystem.js:1748) and route every type flip through it. Add a type-flip case to the oracle.

9. The faction writer audit grep is wrong.
   - Many of the 53 `.factionId =` hits are not live entities:
     - damage packets (damage.js:766);
     - chronicler records (normalize.js:538, :558);
     - pre-spawn specs (for example 1100-breakaway-freight.js:129);
     - aceMemory records (:1046, :1285);
     - heat packets (heat.js:972);
     - sectorSim impulses (:545);
     - a UI stamp (ui/sim/stableSelection.js:61);
     - save restore (saveSystem.js:9510);
     - presentationSources.js:974.
   - Routing all 53 through `setEntityFaction` would introduce bugs.
   - **Change:** enumerate the roughly 15 live-entity sites explicitly and leave specs, packets and records alone.

10. The brief duplicates an existing API, and part of stage 1 is scope creep.
   - `syncEntityTags` / `syncEntityTagsInIndex` (entityQuery.js:224-251) already re-evaluates every tag for one entity, so `retagEntity` is a second copy.
   - `byTag` is `Map<tag, Set>` (entityQuery.js:181-186), not `Set[]`.
   - 16 tags are registered under a cap of 30, and stage 1 adds at most about 5. Raising the cap to 62 and moving the mask to a `tagMask` Uint32Array is not needed in the kill-rule stage.
   - **Change:** use `syncEntityTags`. Drop the 62-tag and Uint32Array work from stage 1 and leave it to the TARGET §1 column job.

11. Census reads do not say what happens when the index is stale.
   - `queryTagged` falls back to a full walk when `entityIndexFresh` is false (entityQuery.js:422-428 and :667).
   - **Change:** specify the same fallback for `censusCount`, `censusAny` and `censusEach`. Without it the gates are not exact after a foreign write to the entity list.

12. THE NUMBER leaves out 3.3 ms of the tick.
   - swarm12.json has meanMs 24.65 against topLevel 21.02. `replyClocks.tailMs` mean is 3.30 (p95 9.2).
   - §1's line "together with A and B, the tick fits inside 16.7 ms" ignores this, and no replacement owns it.
   - **Change:** name the tail's owner (TARGET §3) and show the arithmetic for the whole step.

13. Hitches are never gated.
   - C is a mean. The owner's hitch target is about maxes, which here are GC: vaelLiens max 24.5, lifetimeSweep 17.3, swarmFortify 13.95.
   - Allocation is only "a hint" in the brief.
   - **Change:** gate stage 4 on GC pauses per minute (87.65 today, ≤ 10), step p99, and the I17 zero-allocation test.

14. The "done" conditions cannot be met.
   - The grep for `quietLatch` matches `quietLatched` in about 20 files, including tacticalAI.js:375 and lawSecurity.js:1053, which are out of scope. Use `\bquietLatch\b`.
   - "No system keeps a private clock" stays false while tacticalAI's `decisionIntervalTicks` and `shouldOwnerThink` remain, and both belong to replacement B. Scope the claim to C's systems.

15. Stage 1 is too big for 5 hours.
   - It combines the census rework, the 53-site faction audit, the flag writers, the `combatProfileId` writers, the active set, five gates and two oracle tests, across about 45 files.
   - **Change:** split it.
     - Stage 1 covers the combat active set, the `ARCHIVE_TAG` narrowing and the gates, built on the existing `byType`, `byTag` and `syncEntityTags`.
     - Stage 1b covers the single faction writer.

16. The stage 2 parity test checks only queue ids.
   - **Change:** also assert each entry's dt (calendar `updateDt` stamping and owed dt) for every mode, tick % 30 and catch-up state.

17. Stage 3 and 4 work overlaps TARGET.
   - Stage 3's `timed` set handles projectile TTL, which TARGET §2 moves into the core (bullet expiry).
   - Stage 4's per-craft flight records and the spatial caches overlap the ship motor and the grid, which "replaces every per-system entity scan".
   - The brief's own question-1 rule ("C does not build more into a path TARGET replaces") applies here.
   - **Change:** apply that rule.

18. Small factual errors.
   - The `packCombatTable` call is coreSystem.js:727, not :732.
   - The `skipQuietClocks` use is at :906-910.
   - input's `new Set()` is :1887 at HEAD; the brief cites the working-tree line :1906 while telling builders to read HEAD.
   - flightV3.js has uncommitted edits in the working tree but is missing from §7's in-flight list.

The design I would build instead
1. Keep stages 1 and 2 as a structure stage, judged at about 1.0-1.3 ms: the combat active set, the narrowed archive tag, and census-gated idle rules in one schedule.js. Stage 2 claims 0 ms.
2. Build one per-step uniform spatial grid (TARGET §2, first in JS over the transform slots with a counting sort, ported to the core later). Make it the only answer for every "who is near X" pass: tether preview, stunt threat and surface sampling, fields membership, arena scrap and holds, and mining and pickups. It answers every tick, so nothing goes stale.
3. Take content-state normalization (ensureVaelState and its siblings) off the per-tick path: normalize at load and at the writer. Wake the Adventure faction systems on their own markers, not on a hull faction a Swarm enemy borrowed.
4. Make allocation the gate for the event layer. Events carry integer ids into per-tick rings (I13). The one I54 pose ring is the only history source for stunt evidence and for the killReplay black box. Gate on zero steady-state allocation, GC pauses per minute and step p99.
5. Leave flight and fields math to the TARGET §1/§2 columnar ports, and set C's honest target at about 4.5 ms mean with GC pauses ≤ 10 per minute, instead of a 2.3 ms mean the listed mechanisms cannot deliver.
