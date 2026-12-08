# Waste audit, second pass — 2026-12-08

**From:** the second-pass auditor.
**Read first:** `.devshots/perf-audit-2026-12-07.md` (64 per-frame/per-tick findings). None of those are
re-reported below. Where a finding here extends one of its families, it says so.
**I changed nothing in the repo.** Everything below is a report plus a mechanical migration plan.
**Scope:** `src/` (3,812 JS modules, ~1.5 M lines), plus the save/worker boundary and the entry route.
**Method:** one static scanner per class, then every reported line read by hand in the working tree at
`5eb670d1017` (some files moved during the sweep; the line numbers are the tree as read on 12-08).

The first audit's "verified clean" bills are accepted and not re-audited: the worker wire, journals,
entity-index internals, catch-up policy, the field accelerator scratch maps, the chronicler tick core,
the HUD dirty-checked writers, the procedural ship caches, the save interval gate.

---

## 0. Scoreboard (what the scanners found)

| Metric | Count | How measured |
|---|---:|---|
| Exported symbols scanned | 30,126 | every `export` in `src/`, one token pass |
| Zero external hits | 4,202 | symbol not named in any other file |
| **Declaration-only (provably unused)** | **652** | name appears exactly once, on its own declaration |
| Approx. source lines in those 652 | ~5,400 | declaration to next top-level declaration |
| Of those, in files no `jobs-v2` job names | **308 / ~2,100 lines** | job `files[]` set match |
| Exact cross-file duplicate function bodies | 244 families | whitespace/comment-normalised bodies ≥120 chars |
| Exact duplicate comment blocks (≥4 lines) | 5 | all local shorthand; no copied design context |
| Player/entity id accessor implementations | 86 in 58 variants | same regex over all `src` |
| `__spacefaceEntityIndexV1` checks | 233 in 124 files | literal string census |
| `entityIndexVersion` private helpers | 9 identical copies | duplicate-body scan |
| `liveSurvivalRun` private copies | 8 | 6 identical + 2 boolean variants |
| Local math helpers (`clamp`, `clamp01`, `lerp`, `smoothstep`, `approach`, `dist2`, `distSq2`) | 379 definitions | name census |
| `deepFreeze` / `freezeDeep` / `freeze` helpers | 56 | name census |
| `JSON.parse(JSON.stringify(...))` sites | 239 | literal census |
| Wall-clock `now()` wrapper copies | 25 exact, 4 shapes | duplicate-body scan |
| `*ForBench` exported seams | 72 (61 test-used, 11 dead) | export + `test/scripts/tools` grep |
| Other `*ForTest(s)` / `__test` seams | 29 | export census |
| Files >1,500 lines | 188 | `wc -l` |
| Direct writers per state bag | story 63, ui 49, world 39, player 39 | `state.<bag>.<field> =` scan |
| Verified zero-consumer event names | 6 families, 30 emit sites | producer/consumer grep + manual check |

The two biggest surprises: 652 provably unused exports sit in **405 live files**, while the generated
inventory classifies only **73 whole files** as dead — it walks entry reachability, so it cannot see
dead exports inside live modules. And the plan of record **under-counts its own cleanup jobs** (see
W20).

---

## 1. Coverage ledger

Code: **C** = swept, clean bill; **F** = finding(s), IDs below; **Q** = verified already queued in
`plans/first-hour/jobs-v2.json` (open job, not re-proposed); **—** = class has no surface in the folder.

| Folder | C1 runtime | C2 dead | C3 competing | C4 fragile | C5 context | C6 shouldn't | C7 save/load |
|---|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| `ai/` | C | F | F | C | C | C | — |
| `audio/` | C¹ | F | F | C | F | C | — |
| `balance/` | — | F | F | — | C | — | — |
| `careers/` | C | F | F | C | C | — | F |
| `characters/` | C | C | F¹ | C | C | C | — |
| `chronicler/` | C¹ | C | C | C | C | C | C |
| `combat/` | C¹ | F | F | F | C | C | — |
| `contracts/` | — | F | F | — | C | — | — |
| `core/` | C¹ | F | F | F | F | F | C |
| `data/` | C | F | F | C | F | F | C |
| `economy/` | C¹ | F | F | C | C | — | — |
| `features/` | C¹ | F | C | C | F | C | F |
| `gallery/` | C | F | C | C | C | C | — |
| `input/` | C | C | C | C | C | C | — |
| `law/` | C | C | C | C | C | C | — |
| `localization/` | C | F | C | C | C | — | — |
| `matter/` | C¹ | F | F | C | C | C | — |
| `missions/` | C | F | F | C | F | — | — |
| `nemesis/` | C | C | C | C | C | C | — |
| `observability/` | C | F² | C | C | C | C³ | — |
| `onboarding/` | C | F | C | C | C | — | — |
| `physicalCargo/` | C | C | C | C | C | C | — |
| `presentation/` | C¹ | F | F | C | C | C | — |
| `render/` | F | F | F | F | F | F | — |
| `response/` | C | F | C | C | C | C | — |
| `runtime/` | C | F | F | C | F | C | — |
| `save/` | C | F | F | F | F | C | F |
| `shipjack/` | C | C | F | C | C | C | — |
| `sim/` | C | F | F | C | C | C | — |
| `sports/` | C | F | C | C | C | Q | — |
| `story/` | C | F | F | C | C | — | — |
| `systems/` | F | F | F | F | F | F | C |
| `testing/` | C | F² | F | C | C | C³ | — |
| `ui/` | C¹ | F | F | F | F | F | — |
| `world/` | C | F | F | C | F | C | C |

¹ First audit already carries the runtime findings for this folder; this pass extended only where stated.
² Tooling folder; dead exports cost context, not the player route.
³ Measured/probe code lives here by design; it is not imported by the shipped route except the save worker.

Clean bills worth naming: `chronicler` tick path, `nemesis`, `physicalCargo`, `input`, `law`,
`observability` (tooling only), `characters` dead code, `localization` runtime lookup (one
`sourceText.js` authority; the two compat entries are findings, see W18), `save` schema/migration
ladder (one `CURRENT_VERSION`, 26 contiguous migrations), the authorititative system manifest
(update ⊆ init; every one of the 67 init-only system modules has at least one `.on(` subscription site),
and the duplicate-comment sweep (the repo does not copy design essays around).

---

## 2. Ranked findings

Ranked by (player-felt benefit × confidence) ÷ (removal risk + migration size). In rough tiers:
W1–W2 are player-felt; W3–W8 are structural risk with a mechanical fix; W9–W22 are context/waste and
cleanup. The order inside a tier is by confidence and removal risk.

### W1 — `heat:add` has four producers and zero consumers: heists do not raise WANTED heat
**[Class 4 / 2]** `src/systems/heat.js` (subscriptions at 358–461), producers at
`src/systems/plants/heistVanesOwnHull.js:155`, `heistWarshipPourPlate.js:104`,
`heistWholeString.js:112`, `jobBorrowedAccordingToYou.js:78`.

**Proof:** `git grep -n "heat:add" -- src` returns only those four `emit` sites. `heat.js` subscribes to
`wreckCourt:lawFact`, `combat:damage`, `contraband:scanned`, `customs:weirBolt`, `faction:aggro`,
`heat:clear`, `heat:scrubRequested`, `law:*`, `bounty:cleared`, `survivorPod:rescued` — no
`heat:add`. The only listeners anywhere are the two tests
(`test/town-jobs-heists-part1.test.mjs:173`, `part2.test.mjs:299`) that assert the event was emitted,
not that heat moved.

**Scale:** one emit per completed heist (four content paths); heat never changes, so the legal
consequence (bounty hunters, `playerWanted`, patrol aggression) never starts from these crimes.

**Convergence:** one intent door. Prefer filing a witnessed law incident from the plant, because the
heat owner's own comment says kills do not write heat directly and `lawSecurity` is "the ONLY door into
this writer". If a direct door is wanted, `heat.js` subscribes `heat:add` and clamps the delta through
`_setHeat` the same way the court listener does at `heat.js:365` (`_setHeat(heat + clamp(delta,-2,4) *
0.02)`). Either way, delete the raw emits the other way. Design call is the owner's; the waste/bug is
not.

**Risk:** double-counting if some other path already raises heat for these jobs (none does today).
**Guard:** a test that runs a heist to completion and asserts `state.player.heat > before`, plus the
existing "emitted" assertion rewritten to assert effect.

---

### W2 — State written every frame or event that no code reads (dead state)
**[Class 2 / 1]** Twelve fields, all proven by `git grep` returning the writer only:

| Field | Writer | Readers | Scale |
|---|---|---|---|
| `state.render.lastPresentedCallbackMs` | `src/core/presentationRunner.js:1873` | none anywhere | every presented frame |
| `state.render.persistentSubmitUploads` | `src/render/renderer.js:31611` | none anywhere (not even probes) | every presented frame |
| `state.render.persistentSubmitLanes` | `src/render/renderer.js:31612` | none anywhere | every presented frame (`diagnostics()` allocates a frozen object) |
| `state.render.titleDwellReport` | `src/main.js:656` | none anywhere | once at boot |
| `state.ui.endgameUnmet` / `endgameEligibility` | `src/ui/comms.js:883,887` | none; `src/ui/screens/missionLog.js:2807` listens to the bus event directly | per endgame event |
| `state.world.owesDripFavor` | `src/systems/plants/jobPlateWithYourName.js:109` | test only | once per ruined plate |
| `state.world.dioneRemembersVaneMark` | `src/systems/plants/jobVanesFavor.js:55` | test only; the live mark is `state.world.vaneMark` (`:54,71`, `pl30TheDoorToll.js:21`, `pl85Known.js:44`) | once |
| `state.ui.corridorFirstDockStationId` | `src/systems/missionShared.js:834` | tests only; the read model uses `corridorFirstDocked`/`corridorFirstDockAtS` (`src/missions/corridorOpeningReadModel.js:17-18`) | once |
| `state.render.foundryEnvAtFlight`, `adventureOpeningMenuWarm`, `foundryHallAdmission` | `renderer.js:21751,24227,25665` | none anywhere | place/load transitions |

**Proof:** each identifier appears exactly once outside its writer in the whole repo (or only in
`test/`), checked with `git grep -n "<field>" -- src test scripts tools`. The `persistentSubmitUploads`
one is the cleanest: `consumePersistentSubmitUploads` actually performs the uploads, but its return
value and `diagnostics()` are stored on `state.render` and read by nobody.

**Scale:** two per-frame allocations and one per-frame `performance.now()` write are pure garbage; the
rest are small, but they are false state (the stashed endgame fields and the "you owe Drip a favour"
story beat are never read; the endgame event itself is read directly by missionLog) and they weaken
trust in `state` as a description of the game.

**Removal:** delete the writes; if a probe needs one, expose it behind `__SPACEFACE_DEV__` and name it
`debug*`. For `endgameUnmet`, either move the codex/station read to the existing event or delete the
stash and its comment. For the plant flags, either consume them in the follow-up job or remove them and
the toast promise.

**Risk:** low; tests that assert the dead field must be rewritten to assert the effect or deleted.
**Guard:** `git grep` ratchet for `lastPresentedCallbackMs|persistentSubmitUploads|persistentSubmitLanes`;
a new test that opens the endgame-ineligible screen and reads the reason from the event path.

---

### W3 — 86 implementations of "get entity by id / get the player": 58 variants, two different "player" objects
**[Class 3]** All of `src/`; representative sites:

- 9 identical `entityById` in `src/data/encounters/1100-breakaway-freight.js:104`,
  `1101:84`, `1102:100`, `1103:92`, `1104:118`, `1105:106`, `1106:107`, `568:109`, `569:112`.
- 4 identical in `src/ai/lootSweep.js:65`, `src/ai/podHunt.js:50`, `src/systems/lootShards.js:358`,
  `src/ui/berthOffer.js:20`; 4 more named `entityFor` in `aftermathWrecks.js:339`,
  `fieldDepletion.js:67`, `wingMorale.js:57`, plus the two-copy `entityFor` family at
  `pirateDisengage.js:671` / `surrenderRecovery.js:1148`.
- 4 identical `playerEntity(ctx)` in `src/balance/careerCohorts.js:528`, `courierPublicRoute.js:188`,
  `hunterPublicRoute.js:124`, `prospectorPublicRoute.js:179`.
- 3 identical in `src/data/inputContexts.js:83`, `src/ui/station/concourseModel.js:55`,
  `src/ui/station/screens/concourse.js:37`; 3 more in `difficultyDirector.js:77`,
  `pirateDisguise.js:382`, `stationServices.js:184`; 3 more in `commsRadial.js:56`, `hailTarget.js:15`,
  `sectorLawPresenter.js:68`.
- 45 singleton variants, including the dangerous ones: `src/ui/pirateParleyPrompt.js:49` uses
  `if (!id)` (id 0 rejected), `src/systems/routeFollower.js:105` uses `state.playerId` truthiness,
  `src/render/vfx/vfxWakeRegistry.js:80` returns `state.player` (the progression record) under the name
  `playerOf`, `src/systems/impoundGrudge.js:314` filters dead/pos, `rockCore.js:35` and
  `spectrum/index.js:25` wrap `get` in try/catch because foreign facades can throw.

**Proof:** a body-hash census over every `function (playerEntity|playerShip|playerOf|entityById|entityFor|entityOf)`
finds 86 functions in 58 distinct bodies. The differences are real: `state.player` is the meta record
(`src/core/gameState.js:14`), while the ship is `state.entities.get(state.playerId)`; the same word
"player" names both, and some helpers return one, some the other. `playerId` handling ranges from
`!= null` to truthiness to `!id`.

**Scale:** 81 of the 86 are in shipped folders; the rest are balance/testing tooling. Called on nearly
every AI, UI and plant path.

**Convergence:** one leaf module `src/core/entityAccess.js`:

```js
export function entityById(state, id) { /* id==null check, entities.get, entityList fallback */ }
export function playerEntity(state) { /* entityById(state, state.playerId) */ }
export function playerRecord(state) { /* state.player; distinct name for the meta record */ }
```

The Map-only variants call the same function (the fallback is one array `find` only when the Map is
absent). Keep the few semantic filters (alive/pos/type) at the call site, not in the helper. Migrate the
9 identical encounter copies first (mechanical), then the 4×/3× groups, then the 45 singletons. Rewrite
the `!id`/truthiness cases to `!= null` and test id 0 explicitly.

**Risk:** medium only because of the count. `state.entities` may be a facade without `.get` in feature
workers; the fallback covers it. The `state.player`-returning sites must be renamed, not changed.
**Guard:** a unit test per variant table (map, missing map, list-only, id 0, dead body), then
`git grep -c "function playerEntity\|function entityById"` as a ratchet to one definition each.

---

### W4 — The entity-index readiness contract is a magic string repeated 233 times, with 9 private version helpers
**[Class 4 / 3]** `src/core/coreSystem.js:991` defines the index object; readers check
`index.__spacefaceEntityIndexV1 === true && index.ready === true` inline in 124 files (233 occurrences).
The version helper is copied identically in nine places:

`src/core/physics.js:3037`, `src/systems/bombs.js:170`, `src/systems/combat.js:72`,
`src/systems/fields.js:178`, `src/systems/mining.js:250`, `src/systems/weapons.js:438`,
`src/world/activityRuntime.js:3251`, `src/world/asteroidField.js:1089`, `src/world/farActorTable.js:103`.

**Proof:** `git grep -o "__spacefaceEntityIndexV1" -- src | wc -l` = 233; the nine helpers have the same
body (`const index = state && state.entityIndex; return index && index.__spacefaceEntityIndexV1 &&
Number.isFinite(index.version) ? index.version : null;`). A private correct gate exists at
`src/world/livingWorldViews.js:43` but is not importable by the systems (cycle direction). If the marker
or the `ready` rule changes, every inline check silently falls back to a full entityList walk — correct
but slower, and no error is raised.

**Scale:** `activityRuntime` has six call sites on the activity-classification path (which the first
audit measured at every tick in Swarm); `combat`, `weapons`, `fields`, `bombs`, `mining` each call theirs
on the hot lane-cache path. The fallback is the full walk that the first audit's S1 is trying to delete.

**Convergence:** one leaf module `src/core/entityIndexRead.js`:
`entityIndexReady(state)`, `entityIndexVersion(state)`, `entityIndexLane(state, lane)`. It imports
nothing. `livingWorldViews` and `entityQuery` use it too. Replace the nine helpers and the inline checks
mechanically (search/replace, then `SF_QUERY_VERIFY=1` run).

**Risk:** low; the semantics are identical. Keep a debug assertion in the leaf when `SF_QUERY_VERIFY=1`.
**Guard:** a unit test that mutates `ready`/`version`/the marker and asserts the helper answers; a grep
ratchet that `__spacefaceEntityIndexV1` appears only in the defining file and the leaf.

---

### W5 — The live-survival-run gate exists eight times; the Swarm twin was already converged
**[Class 3 / 1]** `src/core/runState.js:324` already owns `liveSwarmRun` (and its commit `25c9f0232e6`
says "one shared live-run gate instead of nine private copies"). The broader survival gate was left
behind in eight files:

`src/systems/survivalAnnounce.js:209`, `survivalArena.js:956`, `survivalDraft.js:176`,
`survivalResults.js:40`, `survivalRun.js:106`, `survivalWave.js:146`, `aftermathWrecks.js:449`
(`liveSurvivalRunFor`), `combatOutcome.js:45` (boolean variant).

**Proof:** six bodies are byte-identical after whitespace normalization; the other two differ only in
name/return type. `source` calls `validateRunStateForTick` (`runState.js:289`), which runs ~30 shallow
checks per call; `survivalAnnounce.update` calls it at `:625-627` every tick, and 25 more call sites in
that file sit on event handlers.

**Scale:** eight validators/tick in a live Swarm run (~240 property checks/tick, ~14 k/s) plus the
drift risk; any change to the run envelope has to be made eight times.

**Convergence:** add one `liveSurvivalRun(state)` (returns the run) and one
`isLiveSurvivalRun(state)` in `runState.js` next to `liveSwarmRun`; move the eight callers. Cache the
verdict per `(run, tick)` in the existing `RUN_STATE_TICK_CACHE` shape, or call once per update and pass
the run down.

**Risk:** low; all eight are the same predicate today. `combatOutcome` needs the boolean wrapper.
**Guard:** `test/run-state-tick-gate.test.mjs` extended for the broader gate; grep ratchet.

---

### W6 — 652 exported symbols (≈5,400 lines) with no caller; 308 of them are in files no job names
**[Class 2]** Largest unscheduled clusters:

| File | Dead exports | Approx. lines | Examples |
|---|---:|---:|---|
| `src/data/discoveryPresentation.js` | 27 | 174 | `ABUTMENT_CHALK_TABLE:229`, `MORROW_HUNDRED_TABLE:405`, `TIDE_LEDGER_TABLE:947`, `COLD_FOUR_TABLE:1320` — authored POI pages no builder imports |
| `src/systems/stuntCombo.js` | 11 | — | `STUNT_COMBO_SCHEMA_VERSION:6`, `COMBO_WINDOW_TICKS:7`, `MAX_CHAIN_MULT:9` |
| `src/data/modelTruthMath.js` | 7 | 187 | `outlineFit:54`, `rasterizeSlice`, `carveWedge`, `mouthBearingRad` — dead even to the build scripts that use the file |
| `src/data/alienEcology.js` | 7 | 59 | `ALIEN_ENTITY_STATES`, `infestationModuleById:227`, `alienStrainAt:834`, `evidenceById:1149` |
| `src/data/bloomLadder.js` | 6 | 41 | `bloomLadderFamily`, `hostShadowPattern`, `BLOOM_FILAMENT_RADIUS` |
| `src/data/spectrum/constants.js` | 3 | — | `TRACK_CAP:28`, `BEARING_SPLIT_DEG:40`, `SURVEY_SPEED_WU_S:42` |
| `src/core/math.js` | 4 declared, ~20 effectively | 43 | only `damp` is imported anywhere; the other exports are shadowed by 379 local copies (W20) |
| `src/core/inputRingLayout.js` | 3 | — | `INPUT_HOLD_COUNT`, `DEVICE_SAMPLE_BYTES`, `INTENT_FRAME_BYTES` (the ring was committed 12-07 22:36; see W18) |
| `src/core/timeEffects.js` | 1 | 3 | `readTimeEffectScale` |
| `src/combat/subsystems.js` | 2 | 42 | `countTurretsLost:…`, `destroyTurret` |
| `src/features/rigWorkshop/integration.js` | 3 | — | `RIG_WORKSHOP_MIRROR_KEYS`, `…_MAIN_TO_SIM_EVENTS`, `…_REGISTRY_ENTRY` |
| `src/careers/origins/hunterOriginData.js` | 3 | — | `HUNTER_ORIGIN_STATE_KEY`, `HUNTER_ORIGIN_OFFER_ID`, `isTerminalOfferStatus` |

Two larger dead blocks sit in files a queued job already names, and are cited here only to size that
job: `src/ui/asteroid/asteroidRenderer2d.js:360,609,712` (`paintMachine` 249 lines,
`paintOverlayNetworks` 103, `paintRover` 83 — the 2D board painter; the file is live for
`ORE_TINTS`/`MATERIALS`/`createStrataCache`), and `src/ui/orrery/stopDial.js:320,522`
(`createStopArc` 112 + `createTurntable` 154; the file is live for `createStationRow`/`createStopScale`).

**Proof:** identifier census (declaration-only, no other occurrence in `src/`, `test/`, `scripts/`,
`tools/`). For `core/math.js`, the stronger proof is that `git grep "from '.*core/math.js'" -- src`
returns exactly three files, all importing `damp`.

**Scale:** constant context and review cost; none of it runs. ~2,100 lines are not covered by any job.
The authored content tables (discoveryPresentation) are the only part where deletion is a product call,
not a mechanical one — move them to a content backlog rather than deleting if the owner wants them.

**Removal:** for code exports, delete the declaration and any now-unused private helpers; for content
tables, move to `design/` or delete with the owner's nod. Do not touch the 344 symbols in files a job
already names; the job owns them.

**Risk:** low for code; medium for content (future intent). The census counts identifiers, so a dynamic
string reference would be missed; I checked the top 12 by hand and found none.

**Guard:** add the census as `scripts/check-dead-exports.mjs` with a baseline that only shrinks.

---

### W7 — 61 live `*ForBench` seams plus 11 dead ones ship in gameplay modules
**[Class 6 / 2]** 72 `setXForBench`/`getXForBench` exports in 22 files. 61 are called by tests/scripts;
11 have no caller at all. Examples:

- per-tick flags: `src/systems/bombs.js:158-165` (`BOMBS_EMPTY_QUIET_LATCH` read at `:758`),
  `src/systems/aiEncounter.js:14-21` (read at `:155,:201`), `src/render/shadowCasterPolicy.js:72-78`
  (read at `:86`), `src/render/presentationQueries.js:16-30` (read at `:280,:302`).
- dead to everyone: `setNearWorkAlwaysAwakeSetInsertForBench` / `get…` (`activityScheduler.js:197-203`),
  `setThrustTraceSanitizeFastForBench` / `get…` (`eventTrace.js:122-128`),
  `setCraftMicroMotionSettledSkipForBench` / `get…` (`shipMicroMotion.js:95-101`),
  `setGamepadIdleCleanSkipForBench` / `get…`, `getKilnbackBindScanLatchForBench`,
  `getMothlightBindScanLatchForBench`, `getHullIntegrityQuietLatchForBench`.

**Proof:** export census plus `git grep -l "\b<name>\b" -- test scripts tools`; the 11 dead ones have
zero external hits, the other 61 have a test/script consumer. The job `gameplay.del-bench-setters`
landed for a named subset; this is the same family, extended.

**Scale:** 72 module-level mutable flags, 61 of which can change shipping behavior from a test import;
one branch per flag on its hot path. Constant context cost, and every one is a second behavior mode the
sim has to be reasoned about in.

**Convergence:** delete the 11 dead pairs now. For the 61, either (a) rewrite the test to drive the real
input and delete the setter, or (b) keep the A/B seam only in a dev build behind `__SPACEFACE_DEV__`
with a build-time strip. The owner rule is "delete test hooks from shipping paths"; (a) is preferred.

**Risk:** each test that uses a setter must be rewritten; behavior is unchanged if the flag stays true.
**Guard:** a grep ratchet on `ForBench` exports (baseline 72, only shrinks); run each rewritten test.

---

### W8 — Legacy flight dynamics: 12 dead exports / ~440 lines, and the queued delete would break five live callers
**[Class 2 / 3 / 4]** `src/core/flightDynamics.js` is 603 lines. Only `resolveFlightProfile` has external callers
(`src/ai/capitalBossOrders.js:3`, `src/ai/levelTransit.js:7`, `src/systems/aiPorts.js:26`,
`src/systems/redKite.js:9`, `src/systems/tumbleStates.js:16`). Twelve exports have zero external
callers: `stepPlayerFlight:166`, `stepNpcFlight:187`, `computeFlightFrame:214`,
`stepPhysicsDamping:238`, `stepPlayerYaw:278`, `stepPlayerTranslation:283`, `stepBankPose:288`,
`settleBankPose:306`, `effectivePlayerTurnRate:314`, `npcBankPose:318`, `FLIGHT_MODES:8`,
`DEFAULT_FLIGHT_TUNING:10`. Two of those constants are still used inside the profile builder, so their
fix is to drop the `export`; the four integrators and their private helpers (~350–400 lines) are dead
code.

**Proof:** per-export caller grep outside the file: 0 for all of the above; `flightV3.js` does not
import the module at all. The live controller uses `core/flight/propulsionKernel.js`.

**The plan trap:** the open job `gameplay.flight-legacy-delete` says "Delete flight.js,
flightDynamics.js, flightTuning.js (also imported by ships.js:13)". `flight.js` is already gone;
`flightDynamics.js` still supplies `resolveFlightProfile` to five live systems, and
`src/data/flightTuning.js` is read by `src/systems/ships.js:1427` for `reverseAccel`. A builder
following the brief literally deletes a live profile resolver and a live ship-stat input.

**Convergence:** first move `resolveFlightProfile` into `core/flight/propulsionCatalog.js` (or a new
`flightProfile.js`) and migrate the five callers; move the three `FLIGHT_TUNING` values used by
`ships.js` into the ship tuning table. Then delete the dead integrators and the rest of the file. Update
the job brief to name both callers.

**Risk:** high if the job is built as written; low with the profile move first.
**Guard:** a test that imports each of the five callers and asserts a profile; `check:sim` exact (the
profile is read-only).

---

### W9 — Probe-only state written per frame with no reader, and a per-frame `performance.now()` for a field that does nothing
**[Class 1 / 6]** (Part of W2, called out separately because it is real per-frame work.)

`src/core/presentationRunner.js:1873` writes `state.render.lastPresentedCallbackMs` every presented
frame; `src/render/renderer.js:31609-31612` calls `consumePersistentSubmitUploads` (needed for uploads),
then stores its return and `this._persistentSubmitLanes.diagnostics()` on `state.render` every presented
frame. `diagnostics()` allocates a frozen object (`persistentSubmitLanes.js:115-126`); no field is read
by src, tests, scripts or tools.

**Scale:** ~2 objects + 1 state write per frame = ~120 objects/s at 60 Hz, plus a `performance.now()`
call. Small in ms, but it is exactly the "computed for an audience of nobody" pattern.

**Convergence:** keep the upload call; delete the two `state.render` assignments and the
`diagnostics()` call, or gate the mirror behind `__SPACEFACE_DEV__` if a probe wants it. For
`lastPresentedCallbackMs`, delete it; the real frame-cost input is `perf.recordFrameCallback` and
`autoPresentationCapFor`.

**Risk:** none to gameplay; probes would need a dev flag.
**Guard:** a frame-budget/zero-allocation test is overkill; a grep ratchet plus code review.

---

### W10 — The market's producer/consumer classifier exists three times
**[Class 3]** `src/economy/marketModel.js:562` (`roleFor`), `src/ui/market/tradeLogic.js:221`
(`stationRoleFor`), `src/ui/navigation/cargoDeck.js:69` (`stationRoleForCommodity`). Bodies are
identical: `producedBy.includes(type) → 'produce'`, `consumedBy.includes(type) → 'consume'`, else
`'none'`.

**Proof:** exact-body duplicate scan; callers at `marketModel.js:593` (market rows),
`tradeLogic.js:180` (trade screen), `cargoDeck.js:99` (cargo route hints). The first audit's E3 already
names the duplicate `producedAtStation`; this is the neighbouring classifier it missed.

**Scale:** every market row and trade-screen row; a drift here makes the model tag a station
`produce` while the screen tags it `consume` — a visible contradiction.

**Convergence:** keep `roleFor` in `marketModel.js` (it is the economy authority), export it, import it
in the two UI files; delete the private copies.

**Risk:** low; identical today.
**Guard:** a table test with a commodity and every station type asserting the same role from all three
call sites (or a single-definition grep).

---

### W11 — The save worker exists twice in one file: 22 functions duplicated between the module half and the `SAVE_WORKER_SOURCE` string
**[Class 3 / 7]** `src/save/saveWorker.js`:

- module half: `readSaveVersion:147`, `validateSaveJson:155`, `validateSaveJsonAsync:181`,
  `encodeSavePayloadFinal:190`, `restorePrepareSaveJson:212`, `restorePrepareSaveJsonAsync:234`,
  `cardStandingFromFactions:319`, `cardDataFromEnvelope:345`, `cardEnvFromEnvelope:529`, …
- classic-worker string half (`SAVE_WORKER_SOURCE = String.raw\`` at `:575`, used to build the
  production worker at `saveSystem.js:4848`): the same names at `:821,828,845,865,871,958,1006,1029`, …
- 22 function names appear in both halves. `readSaveVersion` additionally exists a third time at
  `saveSystem.js:9228`.
- the save card projection exists four times: `cardDataFromEnvelope` module `:345` + string `:1029`,
  `cardEnvFromEnvelope` module `:529` + string `:958`.
- only the physics payload has a parity test (`test/save-physics-body-records.test.mjs` pins the module
  copy and the string copy together). The envelope/card copies are tested separately, never against
  each other.

**Proof:** name intersection of the two halves; `node --check` passes because the string is opaque.
The module exports are used by `saveSystem` imports (`saveSystem.js:123-129`) and tests; the string is
used by the real worker.

**Scale:** save/load only, but a divergence silently changes what the worker accepts or what the slot
card shows, and the two halves are 600 lines apart in the same file.

**Convergence:** the open job `audio-save.save-module-worker` already plans a module worker; make it
also (a) import the card projection from one leaf (`src/save/saveCard.js`), (b) keep one
`readSaveVersion` in `src/save/saveVersionRead.js` imported by both realms, (c) add a parity test for
every twin before deleting the string. If the module worker is delayed, generate the string from the
module source at build time (the bundler already exists) and keep the parity test.

**Risk:** high if edited on one side; the parity test is the guard.
**Guard:** byte-compare the module and string bodies for the 22 names, or delete the string as the job
intends.

---

### W12 — Context sinks: eleven files at 7k–38k lines carry multiple responsibilities; one navigation index is stale by thousands of lines
**[Class 5]** Measured (lines / top-level functions / exports):

| File | Lines | Functions | Exports | Responsibilities |
|---|---:|---:|---:|---|
| `src/render/renderer.js` | 37,961 | 265 | 91 | renderer construction, frame loop, entity-view sync, admission/residency, opening warm, menu/title warm, probe mirrors |
| `src/render/partsLibrary.js` | 21,083 | 618 | 197 | procedural part recipes, batching, materials, cache, one dead microbench |
| `src/render/vfx.js` | 18,604 | 83 | 34 | legacy particle integrators + lean pool branch + overlay quartet + storm/route/markers |
| `src/ui/galaxyMap.js` | 13,588 | 185 | 94 | map render, search, route, legend, input, probes |
| `src/audio/audioSystem.js` | 11,836 | 87 | 167 | audio director, mix graph, cue tables, engine/rope/weapon/UI voices |
| `src/save/saveSystem.js` | 10,644 | 75 | 16 | envelope, restore/migrate, worker protocol, slot cards, autosave, import/export (plus the 621-line worker string) |
| `src/systems/world.js` | 9,774 | — | 9 | world residency, records, catch-up, sector materialization |
| `src/systems/lawSecurity.js` | 9,355 | — | 47 | law, incidents, witnesses, jurisdiction, patrol pressure |
| `src/systems/npcJobsRuntime.js` | 7,764 | — | 5 | job runtime, traffic, route service |
| `src/ui/hud.js` | 7,751 | — | 56 | HUD bank, receipts, captions, dock panels, probes |
| `src/core/sg02DynamicBodyOwner.js` | 7,326 | — | 20 | Rapier body ownership, transform sync, validation |

**Professional test:** a senior engineer cannot explain `renderer.js` or `saveSystem.js` to a lead in
one paragraph; the file is a subsystem boundary, not a module. The concrete waste is not only lines: it
is that a change to admission, probe state, opening warm and entity sync all touch one 38k-line file,
so every job serializes behind it (the plan already has to sequence `program-cache` and
`del-dead-listeners` for this reason).

**Doc drift proved:** the `vfx.js` navigation index (`:15-36`) says `_subscribe (L256), update (L1928),
_onFire (L590)`; the actual lines are `_subscribe:2978`, `update:12190`, `_onFire:3044`. The index sends
a reader 1,300–9,000 lines away. Replace line numbers with function names (grep anchors) or delete the
index.

**Convergence:** not a rewrite. Split along the existing seams the code already names:
`renderer.js` → `renderAdmission.js`, `renderResidency.js`, `renderOpeningWarm.js`, `renderProbeState.js`
(each moves existing functions, no behavior change); `saveSystem.js` → envelope/worker/card (W11);
`audioSystem.js` → director/mix/cues (the cue tables are already data); `galaxyMap.js` → chart draw,
input, search, route. The plan already does this for shipworks (`ui-screens.shipworks-split`); extend
the same pattern.

**Risk:** high per split, so do them one seam per job with the existing tests. The immediate low-risk
fix is the stale index. **Guard:** the feature's own tests plus `check:arch`/`check:src-imports` per
moved seam; for the index, a tiny check that every referenced function name exists in the file (grep
anchor), so it cannot point at a missing/renamed function again.

---

### W13 — Event receipts emitted for nobody: six names, 30 emit sites, zero non-test consumers
**[Class 2 / 4]**

| Event | Emit sites |
|---|---|
| `helix:noticeLapsed` | `src/systems/faction_helix.js:1018,1268,1283,1319,1357,1380,1395,1974,1991` (9) |
| `pitborn:marketDelisted` | `src/systems/faction_pitborn.js:1189,1811,1835,1912,1994` (5) |
| `gravedigger:claimClosed` | `src/systems/gravedigger.js:896,912,935,973` (4) |
| `heist:launchScheduleReceipt` | `src/systems/heistFacilities.js:591,600,604,618` (4) |
| `heist:counterweightSceneReceipt` | `src/systems/heistFacilities.js:3524,3532,3537,3559` (4) |
| `encounter:hostileCommitted` | 3 encounter scripts + `encounterDirector.js:3553` (4); only tests listen |

**Proof:** `git grep -n "<event>" -- src` shows only the emit sites and (for two of them) audio cue
tables that do not contain the name; `test/` has listeners. There is no wildcard bus listener and none
of the names is in `mainToSimEventSurface`'s forward set. These are "receipts for tests", the same
pattern as W2.

**Scale:** event-driven, cheap. The waste is the contract: a test pins an event nobody consumes, so the
test passes while the player sees nothing. If these are meant to drive UI/voice later, wire one consumer
now; otherwise delete the emit and the test assertion.

**Risk:** low; verify with the owning content job.
**Guard:** remove the test listener with the emit, or add one real consumer and a test that the
player-visible surface changes (heat rises, the ledger row appears, the voice line plays).

---

### W14 — 25 exact copies of the wall-clock `now()` wrapper, four shapes, against the one-clock invariant
**[Class 3 / 4]** The first audit accepted wall-clock reads in presentation/telemetry by design; this is
the helper duplication, not the reads.

Copies: 9× `taskNow/nowMs` (`src/render/compilePresentSlice.js:431`, `src/render/poseAgeRecorder.js:67`,
`src/ui/comms.js:1016`, `src/render/deepSkyPlates.js:373`, …), 7× `defaultNow`
(`src/core/frameTaskScheduler.js:22`, `src/core/titleDwellRunner.js:28`, `src/render/assetLoader.js:36`,
`src/render/bloom.js:1763`, `src/render/residencyManager.js:439`, …), 6× `defaultNow`
(`src/core/errorBoundary.js:105`, `src/core/frameTruth.js:87`, `src/core/hitchRecorder.js:22`,
`src/core/perfRuntime.js:61`, `src/core/simLaneMain.js:415`, `src/main.js:1845`), 3× `defaultNow`
(`src/core/renderUpdatePhase.js:284`, `src/render/uiStage.js:1506`, `src/ui/stuntCallout.js:302`).

**Proof:** exact-body duplicate scan; all return
`performance.now() ?? Date.now()` with a `typeof` guard. Invariant I3 says "One `now()` lives in
`src/core/clock.js`. No `performance.now` ... outside the clock module, the scheduler and tools."

**Scale:** 25 copies; a change to the fallback or to a fake-time seam must be made 25 times. It also
makes the "one frame clock" test (`test/one-frame-loop.test.mjs`) unable to see these paths.

**Convergence:** a leaf `src/core/wallNow.js` (no imports) exporting `wallNowMs()`; `clock.js` re-exports
`nowMs = wallNowMs`; replace all 25. Worker realms can import the leaf safely.

**Risk:** none; identical semantics. **Guard:** the existing raw-clock lint ratchets the helper count to 1.

---

### W15 — 36 private `injectStyle` helpers and 107 `style.id = STYLE_ID` injections
**[Class 3 / 5]** `src/ui/orrery/barReplyDial.js:50`, `chainBeam.js:136`, `crestOrbit.js:150`,
`deathDial.js:64`, `footprintDial.js:341`, `helpInstruments.js:225`, `helpRig.js:265`, `hullRing.js:40`,
`hullSchematic.js:75`, `ledgerTape.js:98`, `routeOrrery.js:83`, `saveFilmstrip.js:75`,
`saveSortieTape.js:64`, `slotJig.js:39`, `station-shipworksLayouts.js:44`, `waveform.js:47`,
`yardCarousel.js:37`, plus 7 more in flight panels and 12 in screens/layouts. Bodies are identical
(`if (!doc?.head || doc.getElementById(STYLE_ID)) return; create style; append`).

**Proof:** exact-body scan; 36 definitions named `injectStyle`/`inject…Layouts`; 107 sites assign a
style element id. The repo already has `loadCssSidecar` for authored sheets, but no shared inline
injector.

**Scale:** context only; each component self-injects. It is a classic "four clocks" family: a missing
`STYLE_ID` collision or a changed guard is fixed 36 times.

**Convergence:** `src/ui/kit/style.js` exporting `ensureStyle(doc, id, css)`; replace every private
helper; keep the component CSS constants where they are. The queued `ui-screens.kit-helpers-one` covers
`getManager`/`escapeHtml`/`prettyId`/`canvasRoles`, not this.

**Risk:** low; the guard is the same. **Guard:** one definition, and a test that two components can mount
without duplicate ids.

---

### W16 — Dormant faction systems still walk the entity list every Swarm tick
**[Class 1, extends S1]** The first audit swept the §34 five (concord/drift/meridian/helix plus
lamplighter/calendar). The other faction owners repeat the pattern:

- `src/systems/faction_frontier.js:2651-2657` — `state.entityList.some(...)` every tick in Survival
  before the early return; when active, `_tickSiteSeeding` walks twice (`:1084,:1097`), `_tickSiteRestock`
  per site (`:1222`), `_tickRaids` (`:2201`), etc.
- `src/systems/faction_verge.js:1918-1921` — `.some()` every Survival tick; four more full walks when
  live (`:1766,1780,1823,1870`).
- `src/systems/faction_vael.js:2140-2144` — `.some()` every Survival tick.
- `src/systems/faction_understory.js:2136+` — the dormancy test walks the list.
- `src/systems/faction_fulfillment.js:517-523` — **two full walks and an array + Set every tick,
  unconditionally, even with an empty ledger**; `:526` walks again.
- `src/systems/faction_pitborn.js:2165-2167` — stride gates for balls/yard, but `_tickClaims` etc. still
  run each tick.
- `src/systems/faction_choir.js:605` — full walk on a stride-4 gate (acceptable), `_pulse`/`_shatter`
  are event-driven.

**Proof:** the `.some()` is the first statement after the state read; it accepts no cached latch. In a
Swarm round the five dormant systems still do ~5 × `entityList.length` checks/tick; at 300 entities
that is ~90 k checks/s for content that cannot exist in the arena. Fulfillment adds two unconditional
walks regardless of mode.

**Convergence:** the open job `F-FACTIONS-DORMANCY` is exactly this; make sure its brief includes the
Survival early-outs (not just Adventure sectors) and fulfillment's two unconditional walks. Use the
`queryTagged`/census owner from `engine.tagged-census` (S1's fix) rather than adding seven more cached
predicates.

**Risk:** low; membership sets must match the walk exactly (use `queryTagged` or compare in a test).
**Guard:** one test per converted system comparing old/new membership; `check:sim` exact.

---

### W17 — State-bag writers: 63 for `story`, 49 for `ui`, 39 each for `world` and `player`
**[Class 4]** Direct `state.<bag>.<field> =` writers, per bag: story 63 files, ui 49, world 39, player
39, render 19, settings 15, missions 14, input 13, traffic 10, combat 8. Examples: `state.story.flags`
is set from encounters, plants, special500, story and factions; `state.ui` from every screen and HUD;
`state.player` from career models, UI, save, combat.

**Proof:** assignment scan over all `src`. The law says one owner writes each piece of state; at field
granularity many of these still have one owner, but at bag granularity there is no declared owner list,
and `story.flags` is a shared string-keyed bag with last-writer-wins semantics. The four `setFlag`
copies and three `flagsOf` copies (encounters + special500) are the symptom.

**Scale:** saves persist story/world/player; a collision is a save-shape bug that only reproduces on a
specific content path. The scan does not prove key collisions; it proves there is no map of who owns
which key.

**Convergence:** a declared owner table per bag (like `SETTINGS_ROW_OWNERS` in
`src/ui/screens/settings.js:164`) plus one `writeStoryFlag(state,key,value)` in the story owner. Any
second writer then goes through an intent. This is a larger job; the first slice should be
`story.flags` (35 direct writes, plus variable-key writes) and `state.ui`'s transient selection fields.

**Risk:** medium; a key audit is needed before enforcing. **Guard:** a dev assertion that records the
writer call stack per key in `SF_DEBUG` and reports collisions.

---

### W18 — Test-only / unconnected production modules (verified, mostly queued)
**[Class 2]** 63 modules have no `src` importer. Most are entry points (boot/worker), tooling
(`balance/`, `contracts/`, `testing/`, `observability/`), or deliberately pre-built (title attract bake).
The ones worth naming:

- `src/core/inputRing.js` (148 lines) — committed **12-07 22:36** (`8e5923219cb`), zero `src` importers;
  the open `engine.wire-input-ring-core` plans to wire it. **Do not delete; this is mid-build.** The
  production input path today is `src/core/inputCommandSnapshot.js` (a message queue).
- `src/localization/gameLocalization.js` (16) and `fiveLocales.js` (25) — imported only by
  scripts/tests; `sourceText.js` is the live path.
- `src/sim/titleAttract.js` (42) — bake-script only by design.
- `src/ui/orrery/flightPreview.js` (196) — bench shot only (`--shot=orrery-flight`), Phase 0a proof.
- `src/ui/effects/gaugeSettle.js` (81) — test/ui-frame-reference only.
- `src/sports/kineticLeague/workerEntry.js` (15) — no importer at all; the exhibit is queued for
  deletion (`content.purge-kinetic-exhibit`).
- barrels used only by tests/scripts: `src/ai/index.js`, `src/matter/reactive/index.js`,
  `src/response/mercyService/index.js`.

**Proof:** import-graph reachability from all `src` files plus `git grep` in `test/scripts/tools`; the
inventory's 73 "dead" files are almost all this class, not player-route dead code.

**Scale:** context and repo size; the bundler only ships reachable modules, so the runtime cost is zero
for the unreachable ones (except intent: a future import can revive them).

**Removal:** follow the queued purge jobs; do not delete the input ring. For the barrels, either delete
and move the test imports to the concrete modules, or keep one documented public surface per folder.

**Risk:** the input ring is mid-build; the rest is low.
**Guard:** `scripts/check-src-reachability.mjs` (already the reachability authority) extended with the
expected entry/worker/test-only list; add `src/core/inputRing.js` to the entry list when
`engine.wire-input-ring-core` lands so it cannot be mistaken for dead.

---

### W19 — Determinism helpers are duplicated on the paths that decide replay equality
**[Class 3 / 4]**

- `stableSerialize` — identical 844-character implementation in `src/economy/freightCausality.js:500`
  and `src/sim/sector/embodiment.js:426`; used to hash freight intents and embodiment intents.
- `numericParity` — identical in `src/combat/impulseKernel.js:1186` and
  `src/systems/tumbleStates.js:1453`; decides the side of a hit when velocity is degenerate.
- `poseSpanAlpha` + `resolveExtrapolationAlpha` — identical in `src/core/renderTable.js:711,727` and
  `src/render/snapshotFence.js:1573,1597` (comment in renderTable says "B6 moves the fence onto these";
  not moved). Constants `24`/`40` match today, but two copies can drift into a rendered-time judder.
- `readSaveVersion` — three copies (W11).
- `scheduled`/`liveRun` variants — W5.

**Proof:** exact-body scan; the functions are pure and identical. The risk is not current behavior, it
is that a future fix lands in one copy and not the other. For `poseSpanAlpha`, a divergence is a
freeze-then-jump under load (the function's own long comment explains the failure mode).

**Convergence:** `src/core/plain.js` (the open `F-PRIMITIVES` already proposes it) for
`stableSerialize`/`numericParity`/`clone`/`freeze`/`hash`; `src/core/renderTable.js` for the pose alpha
pair, with `snapshotFence` importing it (the planned B6). Do the two determinism copies first: they are
sim-path and cheap.

**Risk:** low; pure functions. **Guard:** a property test that both copies agree over random rows, then
delete one.

---

### W20 — The math/clone/freeze cleanup job is under-scoped by an order of magnitude
**[Class 3 / 5]** `F-PRIMITIVES` says "the 3 deepFreeze copies" and a `core/plain` for clone/freeze/
stable stringify/hash. The tree has:

- **56** freeze helper definitions (`deepFreeze` in 21 files, `freezeDeep` in 17, `freeze` in 18);
- **80** clone-like definitions (`clone`/`clonePlain`/`copy`/`deepClone`) and **239**
  `JSON.parse(JSON.stringify(...))` sites;
- **379** local `clamp`/`clamp01`/`lerp`/`smoothstep`/`approach`/`dist2`/`distSq2` definitions;
  `src/core/math.js` has only **3** real importers, all for `damp`, and 4 of its exports are dead.

**Proof:** name censuses; `git grep "from '.*core/math.js'" -- src` = 3. The 3-deepFreeze claim is
literally true only if it means the three files named in the job (trace, attackSpec,
combatLabBuildCode); the other 53 are outside its scope. A ratchet that starts at 56 and only shrinks
will not reach one if the job only moves three.

**Scale:** constant context and 80 micro-decisions about clone semantics. The math copies also hide
the one place a sim-critical change (e.g. `clamp` NaN handling) must be made; `detMath` is the
sim-critical path, so the ratchet must be per-directory.

**Convergence:** keep `core/math.js` as the scalar/vector/angle authority; delete local copies, starting
with the sim folders (`systems`, `combat`, `ai`) where determinism matters. Add `core/plain.js` for
freeze/clone/stable stringify/hash. Correct the job's count to 56/80/239 so the ratchet is honest.

**Risk:** a local copy may have intentionally different edge behavior (e.g. `clamp` with NaN); audit
each before moving. Use the existing tests around `detMath` and the replay golden.
**Guard:** a per-directory ratchet with the honest baselines 56 (freeze) / 80 (clone) / 239 (JSON) /
379 (math), only shrinking; `check:sim` exact after each sim-folder move.

---

### W21 — Dead exports in *live* modules that a scheduled delete will not reach
**[Class 2, supporting W6]** A few are worth naming because they are in hot or central modules:
`src/core/timeEffects.js` `readTimeEffectScale` (3 lines, no caller),
`src/core/inputRingLayout.js` three layout constants (the ring is mid-build),
`src/systems/stuntCombo.js` 11 constants (`:6-9`), `src/data/spectrum/constants.js` three numbers,
`src/combat/subsystems.js` `countTurretsLost`/`destroyTurret` (42 lines), and
`src/render/vfx.js:preparePictureVfxTextures` (53 lines) + `runProjectileTrailGoalEvidence` (16).
The last pair are probe/evidence helpers exported from the production VFX module with zero callers.

**Proof:** declaration-only census plus manual read of each body. None is referenced by a dynamic
string (checked by identifier + surrounding code).

**Convergence:** delete the declaration and its private helpers; if an evidence helper is still wanted,
move it to `tools/` or `src/testing/`.
**Guard:** the dead-export census as a ratchet; no dynamic reference exists (checked by identifier and
surrounding code).

---

### W22 — Zero-consumer receipts in the save card / `news`-style projection (extension of W11/W13)
**[Class 2]** The save worker's `peekCardDataJson`/`cardDataFromEnvelope` family has two card shapes
(`cardData` for the portrait, `cardEnv` for the slot index) and two realms (module/string). The module
copy is used by `saveSystem.js:3049` and `:5990`; the string copy is used by the worker. The two
projections overlap (player/story/missions/aceMemory/meta/factions) but are not the same shape, and
`slotCardFromEnvelopeData` (the consumer) reads a third shape. This is the same "one concept, N shapes"
family as W11; fix it with the module worker and one `saveCard.js`.
**Risk:** a save/import card silently loses a field on one realm (the slot portrait degrades).
**Guard:** one parity test that runs both projections over the same envelope fixture and deep-equals the
consumed fields; run it before deleting either copy.

---

## 3. Convergence shortlist (top 10 duplicate-family/fragility findings)

Each is "one system wins, callers move, other copies die". Ordered by benefit per risk.

1. **Entity/player access** — `src/core/entityAccess.js` (W3). 86 callers → 2 functions. Start with the
   9 identical encounter copies; then the 4×/3× groups; then the 45 singletons; rename
   `playerRecord` for the meta object.
2. **Entity-index readiness/version** — `src/core/entityIndexRead.js` (W4). 233 inline checks + 9 helpers
   → 3 functions. Mechanical, then `SF_QUERY_VERIFY=1`.
3. **Live survival run gate** — extend `src/core/runState.js` next to `liveSwarmRun` (W5). 8 callers,
   one predicate, one per-tick cache.
4. **WANTED heat intent** — `heat.js` consumes `heat:add` through `_setHeat`, or the plants file a
   witnessed law incident (W1). One door; delete the other side.
5. **Dead state removal** — delete the writes in W2/W9; expose any probe field under `__SPACEFACE_DEV__`.
   No new module.
6. **ForBench purge** — delete 11 dead pairs, rewrite 61 tests to real input or gate them (W7). Ratchet
   the export count from 72 to 0.
7. **Flight profile before legacy delete** — move `resolveFlightProfile` (5 callers) and
   `FLIGHT_TUNING` (ships.js) first, then delete the ~440 dead lines (W8). Update the job brief.
8. **Market role classifier** — keep `marketModel.roleFor`, import it in the trade screen and cargo deck
   (W10). One definition, one test.
9. **Save worker one-sourced** — module worker from real modules, one `saveVersionRead.js`, one
   `saveCard.js`, parity test before deleting the string (W11/W22).
10. **`core/plain` + `core/math`** — one freeze/clone/stable-stringify/hash module and one scalar/vector
    authority, with the honest 56/80/239/379 baselines (W14/W19/W20). Correct the F-PRIMITIVES scope.

Runner-up: UI style injection (`src/ui/kit/style.js`, W15) and the screen-manager/nav helpers, which
`ui-screens.kit-helpers-one` already covers.

---

## 4. Suspicions (unproven; top 3 effort only)

1. **The input ring is built but not connected.** `src/core/inputRing.js` has no production importer as
   of the 12-07 22:36 commit; the live path is the `inputCommandSnapshot` queue. This is scheduled
   (`engine.wire-input-ring-core`, open), so it is not called dead here. If the job is not imminent, the
   invariant I24 "one input ring" is currently aspirational. Confirm the job order.
2. **The `heat:add` design may be intentional.** The heat owner's comment says only a witnessed law
   incident may raise heat. If so, the four heist emits are the bug (delete them) and the heists should
   file an incident after a witnessed theft. The audit proves no consumer, not which side should win.
3. **The `gameplay.flight-legacy-delete` brief is missing its live callers.** The brief says delete
   `flightDynamics.js`; five live systems import `resolveFlightProfile` and `ships.js` imports
   `FLIGHT_TUNING`. This needs a profile move before the delete; if a builder already started, check
   `git status` for a half-moved profile.
4. **Zero-consumer event receipts** (W13) may be consumed by external probes/telemetry not in `src`.
   The six names were checked against `mainToSimEventSurface` and the audio cue tables; `heat:add` is
   the only one where the payload implies a state change.
5. **`state.story` may not actually collide.** 63 writers is a bag-level count; a key-level audit is
   needed before enforcing a single-writer rule. The 35 direct `story.flags[...]` writes plus variable
   keys are the place to start.
6. **The two VFX engines are a known pending cutover.** `EFFECTS_LEAN_DEFAULT=false` means the legacy
   particle integrators run and the lean pool does not; `F4-VFX` is the scheduled flip-and-delete. This
   audit did not measure the GPU/CPU split; the first audit's R2 and the plan already own it.
7. **Faction dormancy is already queued.** `F-FACTIONS-DORMANCY` is open; this audit confirms the code
   still matches the failure at HEAD. Check that its brief covers the Survival `.some()` early-outs and
   `faction_fulfillment`'s unconditional double walk, not just Adventure sectors.
8. **`discoveryPresentation`'s 174 lines of authored tables may be future content.** They are provably
   unreferenced today; deletion is a product call. Move them to a content backlog if the owner wants
   them.
9. **`state.render` probe mirrors** (foundryEnvAtFlight, etc.) may be read by a probe through a
   serialized state dump that greps by name in `scripts/`; none was found in `test/scripts/tools`, but a
   capture tool could read `window.SF.state` generically. Low stakes either way.

---

## 5. Certification

**Class 1 (runtime waste):** extended, not fully re-measured. I accepted the first audit's clean bills
and added the per-frame dead writes (W2/W9), the dormant faction walks (W16, queued), and the
`liveSurvivalRun` validator frequency (W5). The new counts are object/state-write counts, not frame-time
measurements; the T4 boot is still the only way to price them.

**Class 2 (dead code):** full static coverage. Every `src` export was token-scanned; 652 declaration-only
symbols were read in context at the top of the list; 308 are outside every job's file set. Whole-file
dead code was checked by import-graph reachability (63 no-src-importer modules, almost all entry/tooling
or mid-build). Dead state fields were proven by writer-only grep and read manually.

**Class 3 (competing implementations):** full static coverage of duplicate bodies (244 exact families)
and the named concept families (accessors, run gates, sentinel/version, math, freeze/clone, market role,
save worker, wall clock, UI style). The convergence plans reuse an existing better implementation in
every case; no "rewrite it newer" proposals.

**Class 4 (fragile coupling):** full static coverage of order comments/checks, magic constants, state-bag
writers, and one-producer/one-consumer events. The order manifest is better guarded than expected
(`authoritative-manifest.test` and several feature checks pin the named contracts); the finding is the
sentinel/version contract and the unowned story/ui bags, not the tick order.

**Class 5 (context sinks):** measured every file >1,500 lines (188), read the top 12 headers and
function/export counts, and verified one doc-drift case (the `vfx.js` navigation index). The
"professional test" verdict is only asserted for the files named in W12 where the header itself names
multiple responsibilities; I did not line-read the other 176.

**Class 6 (things the game shouldn't do):** static coverage of test seams, env reads, probe state, and
zero-consumer events. I did not measure GPU cost, GC pauses, or load spikes; those need the rationed
runtime lane. The double VFX engine and the faction dormancy are queued, not new.

**Class 7 (save/migration/loading):** full static coverage of the save envelope, version ladder,
migrations, worker protocol, card projections, and the origins clone paths. The save schema itself is
well-built: one version source, 26 contiguous migrations, checksum + preflight, cached previous-envelope
validation, atomic writes. The finding is the module/string twin and the three/four card shapes, not the
migration ladder.

**Not re-audited:** the first audit's 64 findings, its verified-clean hot loops, the worker wire, the
journals, the entity-index internals, the chronicler tick core, the HUD dirty checks, the procedural
ship caches, and the save interval gate. Any of those still open are in that report.

**Boundary for the next reviewer:** the static shapes above are covered for every file, and the named
class 4 contracts are read; that is not the same as an exhaustive audit. What remains only-runtime-
checkable: whether the per-frame dead writes (W9) and the faction walks (W16) actually move frame time
on the T4; whether the VFX lean cutover is worth its risk; whether `heat:add` is dead by intent or by
accident; and whether the 652 dead exports are safe to delete as a batch (the top 12 were read, the rest
are a mechanical census).

---

## 6. Limits (read before calling this exhaustive)

- **"Coverage" means the scanner ran on every file, not that every line was read.** The dead-export
  census is near-complete for *exported* symbols. It does not find non-exported dead code, dead branches
  inside live functions, or code reachable only from other dead code beyond the import-graph pass.
- **The duplicate scanner catches exact bodies.** Semantic duplicates written differently are the main
  gap. I found the large named families by targeted searches (accessors, run gates, market roles, math),
  but another "same idea, different code" family could still be hiding.
- **Dead state was proven field-by-field, not exhaustively.** A field read through a dynamic key
  (`state.ui[key]`, `Object.values`, a facade) would be missed. The reported fields were verified by
  hand; the thousands of other state fields were not each traced to a reader.
- **Data and assets are not traced end-to-end.** I counted dead exports in data modules, but I did not
  walk every GLB, texture, audio file or JSON row to a consumer. The first audit's asset section owns
  that.
- **No runtime measurement.** No boot, GPU timing, GC pause or load-spike run. The per-frame findings
  (W9/W16) are allocation/write counts, not milliseconds.
- **Families are aggregated.** The report gives the count and the exemplars for 652 dead exports, 86
  accessors, 56 freeze helpers, 379 math helpers, etc.; it does not itemise every instance. Full
  appendices can be generated from the same scanners on request.
- **The generated inventory is unreliable in both directions.** It misses dead exports inside live files
  and lists live files as dead (`src/core/fields/fieldStepAccelerator.js` is imported by
  `src/systems/fields.js`; `src/render/selectionSigil.js` is imported by `src/ui/hud.js`). Do not use
  its `destination: delete` list as a work order without this pass's verification.
