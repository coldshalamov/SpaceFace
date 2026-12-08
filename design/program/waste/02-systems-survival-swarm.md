# Waste audit 02 — survival / swarm / run / kill / chain / title / moment / achievement

**Scope:** all `src/systems/` files whose basename starts `survival`, `swarm`, `run`, `kill`, `chain`,
`title`, `moment`, `achievement`; plus `src/combat/chainKills.js` and `src/sim/killcamTape.js` (45 files).
**Read first:** `.devshots/perf-audit-2026-12-07.md` (64 findings) and
`.devshots/waste-audit-2026-12-08.md` (22 findings). Their findings are not re-reported; where this
pass extends a family it says so. `plans/first-hour/jobs-v2.json` was checked per finding.
**I changed nothing.** Read-only. No boots, no builds, no long suites.

**Tree state caveat:** this is a shared checkout. Between my first and second read of `survivalRun`,
`survivalWave`, `survivalArena`, `survivalAnnounce`, `survivalResults` and `survivalDraft`, another
agent landed the second-pass W5 convergence (`liveSurvivalRun` now imports from `src/core/runState.js`
at :355/:372). All line numbers below were re-verified against the current working tree after that
edit. If a line is `≈`, the identifier is the anchor.

---

## 1. Coverage ledger

**Read** = whole file. **Scanned** = header, exports, update/step functions, and the hot paths called
from them, for files judged by size. No file skipped.

| File | Lines | Status |
|---|---:|---|
| `src/combat/chainKills.js` | 196 | read |
| `src/sim/killcamTape.js` | 560 | read |
| `src/systems/achievements.js` | 1,332 | scanned (read 1-200, 423-532, 698-1,331; boot/install path is the surface) |
| `src/systems/killReplay.js` | 430 | read |
| `src/systems/momentDetector.js` | 291 | read |
| `src/systems/runSession.js` | 1,155 | read |
| `src/systems/runawayKilnRuntime.js` | 439 | read |
| `src/systems/survivalAnnounce.js` | 1,380 | read (pre-edit line set rechecked) |
| `src/systems/survivalArena.js` | 3,119 | scanned (read 950-1,090, 1,120-2,739, 2,920-3,119; 1-950 = plan/install helpers; 2,740-2,920 = storm graph) |
| `src/systems/survivalCircuit.js` | 833 | read |
| `src/systems/survivalDraft.js` | 2,600 | scanned (read 1-260 + every `currentOffers`/spend caller; event-only, no tick) |
| `src/systems/survivalEndless.js` | 34 | read |
| `src/systems/survivalExtraction.js` | 73 | read |
| `src/systems/survivalMutators.js` | 356 | read |
| `src/systems/survivalRecords.js` | 2,396 | scanned (read 1-459, 795-894, 1,100-1,319; settlement 1,600-2,396 skimmed for hot calls) |
| `src/systems/survivalResults.js` | 1,539 | read (pre-edit line set rechecked) |
| `src/systems/survivalRewards.js` | 486 | read |
| `src/systems/survivalRun.js` | 1,229 | read (re-read after the live-gate edit) |
| `src/systems/survivalStyle.js` | 25 | read |
| `src/systems/survivalSwarm.js` | 376 | read |
| `src/systems/survivalUnlocks.js` | 237 | read |
| `src/systems/survivalWave.js` | 2,769 | scanned (read 150-2,769; 1-150 = imports/constants) |
| `src/systems/survivalWavePlanner.js` | 1,067 | scanned (read 1-240; pure planner) |
| `src/systems/swarmArena.js` | 2,967 | scanned (read 1,080-1,279, 1,765-1,790, 2,765-2,884; head skimmed) |
| `src/systems/swarmBank.js` | 84 | read |
| `src/systems/swarmBossTricks.js` | 771 | scanned (read 126-350; rest = per-trick steps) |
| `src/systems/swarmBrood.js` | 4,615 | scanned (read 1-120, 1,494-1,753; header declares typed-buffer discipline; step verified allocation-free) |
| `src/systems/swarmCallins.js` | 455 | scanned (read 100-260) |
| `src/systems/swarmChain.js` | 464 | read |
| `src/systems/swarmCourseTwists.js` | 850 | scanned (read 100-359, 430-749, 760-850) |
| `src/systems/swarmCoverSeek.js` | 122 | read |
| `src/systems/swarmDiveSeek.js` | 110 | read |
| `src/systems/swarmDrops.js` | 710 | scanned (read 60-279, 430-519) |
| `src/systems/swarmElites.js` | 1,049 | scanned (read 150-449; scan/aura/ride/cover/dive passes) |
| `src/systems/swarmEvents.js` | 400 | scanned (read 80-309) |
| `src/systems/swarmFloor.js` | 1,037 | scanned (read 1-120, 920-1,037) |
| `src/systems/swarmFortify.js` | 1,005 | scanned (read 100-429, 800-980) |
| `src/systems/swarmFortifyEffects.js` | 434 | read |
| `src/systems/swarmHangar.js` | 36 | read |
| `src/systems/swarmJuice.js` | 793 | scanned (read 1-99, 100-339, 700-793) |
| `src/systems/swarmLegendaries.js` | 541 | scanned (read 130-230) |
| `src/systems/swarmSafety.js` | 649 | read |
| `src/systems/swarmSpaceLevelRuntime.js` | 57 | read |
| `src/systems/swarmSupply.js` | 334 | read |
| `src/systems/titles.js` | 1,311 | scanned (read 405-1,309; 1-405 = candidate comparators/helpers) |

---

## 2. Ranked findings

Ranked by (player-felt benefit × confidence) ÷ (risk + migration size).

### X1 — [Class 1] `src/systems/runSession.js:74` — every wallet/counter event JSON-clones the whole run envelope, then deep-validates the clone
**What:** `cloneRun(run)` is `JSON.parse(JSON.stringify(run))`. Every `award` (:457), `spend` (:535),
`setThreat` (:663), `transition` (:394), `end` (:424), `purchase` (:613), `recordModifier` (:697),
pilot offer/choose/reroll (:732/:764/:812) and deal (:1059) pays a full stringify+parse of the run
envelope, then `_commitRun` (:1111) calls `validateRunState(next)` on the fresh object.
**Proof (traced):** the player-kill path emits `run:awardRequested` at `survivalRewards.js:244` and
again from `_payStipend` (:431 when a style delta is owed), and `swarmChain.js:333` emits a third
per kill; every kill also calls `_publishThreat` (`survivalWave.js:696`) → `run:threatRequested` →
`setThreat`, a fourth clone. `RUN_STATE_TICK_CACHE` (`runState.js:288-313`) cannot help: it is keyed
by the run object, and each commit replaces it.
**Scale:** 3-4 clones + validations per kill; a 60-200-kill wave = ~200-800 full-envelope
serialisations, and the envelope grows through the run (`draftHistory`, `shopHistory`, `modifiers`,
`telemetry`). All inside the sim step, where the GC budget matters.
**Convergence:** keep clone-validate for *phase* transitions (rare) and make the high-frequency
counters a targeted commit: copy the envelope shallowly and replace only the touched sub-records
(`credits/xp/score/level/pilot/telemetry`), reusing the untouched `modifiers/draftHistory` by
reference (they are append-only by contract). Or batch all run intents received in one tick into
one commit. Do not change the published event payloads.
**Risk:** medium — consumers that hold a `run` reference across an emit already must re-read (the
comments at `survivalRun.js` ≈1196 document two cases written around this); a shallow copy keeps the
same replacement semantics. Object identity is not in the sim digest.
**Guard:** instrument `_commitRun` and assert one commit for a scripted kill burst; `npm run -s
check:sim` exact (events and fields unchanged).

### X2 — [Class 1, extends first-audit S1] `src/systems/survivalWave.js:320-361` — 6-7 full cohort walks per active tick, with a `String(id)` per member per walk
**What:** `update()` calls `_shapeSwarmFire`, `_commitLastThree` (:2036), `_commitStragglers` (:2186),
`_commitHunt` (:2116), `_commitLastStand` (:2257), `_swarmPackCalls` (:2312) and `_checkCleared`
(:2375) every active tick. Each walks `this._cohort`; `_checkCleared` adds
`_actionableCohortCount()` (:2366). `_isCohortMemberActionable` resolves the member, then
`_isCohortMemberDisabled` resolves it again and reads `state.combat.entities[String(id)]` (:1977).
**Proof:** the call list is the first 30 lines of `update()`; every listed method is a `for (const
[id, member] of this._cohort)` loop; `_shapeSwarmFire` (:1655) is a separate cohort walk just to
write two AI fields.
**Scale:** late waves hold 20-40 hulls; 6-7 walks × 30 = ~200 member reads and ~200 `String(id)`
allocations per tick ≈ 12k/s each, every active Swarm tick, plus 2-3 weak-map/map gets per member.
**Convergence:** compute one cohort census at the top of `update()` (rows with entity, actionable,
disabled, offscreen distance, boss flag) and pass it to the five commit passes and the clear check;
store the combat runtime reference on the member at admission rather than re-keying by String(id).
**Risk:** medium — several passes `return` early on the 4th row and one uses `continue`; the census
must preserve those semantics. `check:sim` plus focused wave tests are the guard.
**Guard:** a cohort fixture with mixed disabled/offscreen/boss members asserting identical commit
decisions, and `check:sim` exact.

### X3 — [Class 1 + 7] `src/systems/survivalRun.js:269-319` (call :418) — every round rewrites the entire Crucible profile, ghost tapes and history included, from the sim lane
**What:** on every `draft` transition of every Swarm run `_writeSwarmResume(run)` is called. It
builds a resume record from the run (modifiers, draftHistory, shopHistory, pilot, telemetry) and
calls `writeSwarmResume` (`survivalRecords.js:872-878`), which loads the whole profile, sets
`profile.resume`, and calls `saveCrucibleMeta` (:1152-1176): `JSON.stringify` of the *entire* bag
(unlocks, 40 history rows, ghosts with up to 20 tapes × 3,600 frames, cabinet) plus a queued lane
storage op / shared-store push.
**Proof:** `_onTransitioned` calls it when `phase === 'draft'` (:418); the phase machine's own
comment (`survivalRun.js` ≈412-415) says every non-shop Swarm round passes *through* `draft` and
resolves on arrival, so this is every round, not only shop rounds. `savedAt` is `new
Date().toISOString()` (:316) — wall clock inside a sim module, against the one-clock rule (the value
only lands in the meta bag, so it is a rules violation, not a sim divergence today).
**Scale:** ~30 writes per run; each serialises a bag whose ghosts dominate the size (a 10-minute
tape alone is 3,600 frames), relays the string over the lane wire, and main-thread `setItem`s it.
**Convergence:** give the resume slot its own small storage key (`sf.save.crucible_resume`, a few
KB) written alone; leave the profile bag to settlement. Pass `savedAt` in from the save/presentation
side, or use simTime — the resume contract only needs ordering, not wall time.
**Risk:** medium — the write exists so a closed window (which emits nothing) can resume. A small
eager key preserves that; do not defer the write to pagehide. Adjacent job:
`audio-save.save-namespaces-move-a` (save namespace move) owns the bag's shape; this is the write
cadence, not the shape.
**Guard:** a storage spy asserting a draft transition touches only the resume key and stays under a
size budget (≈16 KB), plus the existing resume round-trip test.

### X4 — [Class 1, queued under F-TAPE-SCARS] `src/systems/survivalResults.js:845` — a 300-object kill replay is built on every kill, and only the last one is ever read
**What:** `_onEntityKilled` calls `captureKillReplay(this.state, victim)`. That pushes one sample
and then `samplesFromRing()` allocates a fresh array of up to `CAP = 300` four-field objects
(`killReplay.js:59-68,114-138`). The record is stored in `_lastKillReplay`; result publishing reads
only that last one (:1368). Death builds a second copy for the black box (:1103).
**Proof:** `captureKillReplay` has no gate on the results screen being open; it is called from the
kill handler traced above. The ring already holds the samples, so the object array is derived data
that can be made at publish time.
**Scale:** 300 objects/kill → 18k-60k objects/wave; doubled at death. The ring is 5 s, and results
publish 1.2 s after death, so a pinned tail copy is safe.
**Convergence:** at kill time store `{head,count}` plus a cheap typed-array copy of the tail; build
the object list once in `_publish` / `_onPlayerDeath`. Keep `replaySampleAt` working on typed arrays
(it only needs one sample at a time).
**Risk:** low; queue is `F-TAPE-SCARS` (killcamTape/killReplay/killcamStage), which already owns this
surface. Cite this finding into that brief rather than opening a second job.
**Guard:** a scripted kill+death test comparing replay frames before/after; `test/killcam-tape.test.mjs`
and the replay tests.

### X5 — [Class 1] `src/systems/survivalArena.js:986-1077` — per-tick sorts of every ship and projectile with a String-minting comparator, plus per-body object churn in the toy/trap passes
**What:** `_tickToys` (:2041) begins with `liveArenaBodies(state)` (:994) and
`liveProjectiles(state)` (:1058); both `list.sort(compareEntityIds)` (:1018, :1077) and
`compareEntityIds` (:986) calls `String(a.id)`/`String(b.id)` per comparison. The Foundry start
press then calls `_tickPressTrap` (:2182) every tick, which iterates all `index.physicsDynamics`
and reads provenance per body in the bed; the ram/crusher branches allocate `toyBodyOf` per body
(:2098/:2146). Cryo does `{ ...bodySnapshot(entity), statuses }` per body per tick (:1919-2033).
**Proof:** `_tickToys` is called unconditionally from `update()` (:1280); the default Swarm arena
installs the Foundry hall and the `foundry_start_press_ram` toy with `toy.trap`
(`data/foundryArenaPlan.js:246-279`), so the full dynamic-body walk runs every tick. The sort is
only for iteration order, not physics.
**Scale:** ~150 shipLike + ~150 projectiles in a busy Foundry room → ~2,200 comparisons/tick and
~4,400 transient strings/tick ≈ 260k strings/s; plus one `toyBodyOf` object per in-reach body while
the press surges, and a body snapshot per ship in Cryo.
**Convergence:** delete the per-tick sort — the toy math is per-body local; where deterministic
order is required, use the index lane's stable order or sort ids once on spawn. Traverse
`index.physicsDynamics`/`index.projectiles` directly. Retain one scratch body/snapshot per pass
(the file already uses module scratch arrays at :1005/:1069).
**Risk:** medium — determinism of the toy writes depends on order today; prove with `check:sim`
and the arena tests. No player-visible behaviour should change.
**Guard:** a two-spawn-order test asserting identical toy/impulse outcomes + `check:sim` exact.

### X6 — [Class 1, extends S1] `src/systems/swarmBossTricks.js:335-342` — a full entityList walk every tick for a five-body formation
**What:** `update()` calls `_stepFormation(st)` for the Corsair Wing trick; `_stepFormation` calls
`_refreshWing(st)` (:337) every tick, and `_refreshWing` (:288-300) loops `st.entityList` looking for
members not yet stamped (`_refreshBodies` at :248 already gates its own call with `_wing.length === 0`).
**Proof:** traced call chain above; the wing is collected on wave start/save, and spawn receipts
stamp members, so the per-tick re-scan finds nothing after the first pass.
**Scale:** one full entity walk/tick during every formation boss round; ~150-300 checks × 60/s.
**Convergence:** run `_refreshWing` only on activate/save/`_onSpawned` (the same rule
`_refreshBodies` uses), or ask a tagged wing lane.
**Risk:** low. **Guard:** a wing test that spawns members by receipt and asserts the same collected
set; `check:sim` exact.

### X7 — [Class 1] `src/systems/swarmCourseTwists.js:332-336` and `:591-596` (call :617) — two course rounds scan the whole entity list every tick
**What:** Highway Robbery's `update()` loops `host.state.entityList` and calls `stampIfThief` on every
body every tick. Chain Gang's `update(){ sweep(); drain(); }` does the same for gang members.
**Proof:** both modules are returned by `MODULES` and ticked from `swarmCourseTwists.update(dt)`
(:837-838); both already have `onEntitySpawned` and an `activate()` path for the tick-0 package.
**Scale:** full list walk per tick on waves 18 and 22 (the Chain Gang scan is redundant after the
first pass — every eligible body carries `swarmGangMember`).
**Convergence:** keep the `activate()` sweep (add one for robbery) and delete the per-tick sweep;
`drain()` stays (queue-only). This is the same "lazy stamp on spawn, one catch-up scan on activate"
pattern the file's own comments describe.
**Risk:** low. **Guard:** a tick-0 spawn fixture asserting all members are stamped after activate and
that a later spawn is stamped by receipt.

### X8 — [Class 1] `src/systems/killReplay.js:228-277` — the Adventure tape builds a full pose object graph at 10 Hz for the whole flight, whether the capture/replay UI is open or not
**What:** `recordTape` runs every flight tick; `adventureTapeRecording` is created in `init`
(:360), so `recordEntityPoses` runs every 6th tick always. It walks `state.entityList` and
`world.dressing.rows`, allocates a candidates array of `{entity,distance}` rows, then a pose object
per actor (max 12) each with a fresh `replayVisualData` object, a scene object, a forces object, and
a `state.replay.latestPoseSample` mirror with an `events.map(spread)`.
**Proof:** `state.replay.recording` is created unconditionally in init; the only consumers are
`ui/flightFootageCapture.js:119`, `ui/clipCaptureRuntime.js:35` and the moment-machine ingest
(ADAPTER.md), i.e. surfaces a player opens.
**Scale:** 10 samples/s × (~13 pose objects + 13 nested visualData + 4 wrapper objects + one full
entity walk) ≈ 1,500-2,000 short-lived objects/s and ~2k list checks/s in every flight session,
including when capture is closed.
**Convergence:** keep the typed tape and the marks; make the *object* graph lazy — record ids +
poses into the existing ring and build `poses`/`latestPoseSample` on demand when a capture surface
registers (it can ask for the last window at open). This is inside `F-TAPE-SCARS`; feed it there.
**Risk:** medium — history must be available when the UI opens; keep the ring, defer the graph.
**Guard:** open capture after N ticks and compare against today's graph.

### X9 — [Class 4] `src/systems/survivalResults.js:919-941` — the file that declares "never writes state.run" writes `state.run.telemetry` directly, as a second run-envelope writer
**What:** `_recordRecentKiller` mutates `run.telemetry.recentKillerLabels`, inserts a row per kill,
and allocates `Object.keys(ledger)` per kill to prune. The file header (:1-7) says it never writes
`state.run`; the comment at :926 explains the field was moved onto telemetry to dodge schema
rejection — which confirms the bypass rather than removing it.
**Proof:** direct assignment at :929-930; `runSession` is the declared sole owner of `state.run`
(`runSession.js:1-9`) and reaches it only through clone-validate. `recentKillerEntry` reads the
ledger from `playerDefeat.js`; nothing else writes it.
**Scale:** one envelope sub-object write + one 96-key array + up to 96 deletes per kill; a second
writer invalidating the "one owner" contract and the memoised validation assumptions.
**Convergence:** move the ledger to the run-lifetime side bag (`state.stunts.*` or a WeakMap keyed
by run, the same posture `survivalRewards` uses for its reward ledger), or add a
`run:telemetryNote` intent handled by `runSession` on its clone. Prefer the side bag: it is not save
state.
**Risk:** low; `recentKillerEntry` must read the same home. **Guard:** a grep ratchet that only
`runSession` assigns `state.run`/its fields in `src/systems`, plus a test that a kill and a
posthumous killer label still resolve.

### X10 — [Class 4, extends W5] live-run gate residuals in this area (six systems already migrated; six variants remain)
**What:** `runState.js:355/:372` now owns `isLiveSurvivalRun`/`liveSurvivalRun`, and
`survivalRun/Wave/Arena/Announce/Results/Draft` already import it (in-flight edit). These still carry
private variants with different validation:
`killReplay.js:39-42` (`liveRun`, no validator), `killcamTape.js:489` and `:542` (inline, no
validator), `survivalRewards.js:118-121` (`liveRun`, validator), `survivalSwarm.js:227-230`
(`survivalRunIsLive`, no validator), `achievements.js:50-55` (`inLiveSwarmFight`, no validator),
`swarmSpaceLevelRuntime.js:13-18` (`spaceRun`, ruleset + arena predicate).
**Proof:** the six remaining definitions are still present after the W5 landing; the shared gate is
memoised per (run, tick) while the unvalidated copies are not.
**Drift risk:** a malformed run is "live" for the tape/announce/achievement paths and not for the
phase machine; the tape and kill-cam then record and speak for a run the owner has refused.
**Convergence:** finish W5 — migrate the six to `runState.liveSurvivalRun`, keeping
`survivalRewards`' phase filter (`phase !== 'ended'`) local. **Risk:** low. **Guard:** the W5 gate
test plus a grep ratchet for `run.kind === 'survival'` outside `runState.js` (allowlisted
composites such as `capitalBossRuntime`/`flightV3` stay).

### X11 — [Class 5 + 2] `src/systems/runSession.js:114,348-362` — a permanent-off perk switch still loads and normalises the loadout, then throws it away
**What:** `SWARM_PERKS_REACH_RUN = false`. Inside `begin()`, for every Swarm run the code calls
`crucibleEarnedPerkIds(profile)` (loads and migrates the Crucible profile again — `loadCrucibleMeta`
was already read at :338), `normalizePerkLoadout(pick, earned)`, then discards the result because the
`if` can never be true.
**Proof:** the flag is a file-local `const false`; the only read is :361. `run.telemetry.perks` is
never set in production, while `survivalResults.js:1371-1373` still reads it (always empty).
**Scale:** once per run start, one extra profile load/migration + a small array.
**Convergence:** delete the block, the flag and the three now-unused imports; keep the "stars unlock
options, never stats" comment on the profile side. If perks return, they belong on the profile, not
the run envelope. `new-off-switches` is not in play (the flag is old, but it is dead code).
**Risk:** none to gameplay. **Guard:** a begin test asserting no `telemetry.perks` key; delete or
justify the results read; `check:sim` exact.

### X12 — [Class 2] 10 exports with zero callers anywhere (`src`, tests, scripts, tools), verified by identifier census over 12,368 files
`achievements.js` `useAchievementStorage` (:103), `getActiveAchievementLedger` (:776);
`survivalRewards.js` `KILL_SCORE_PER_LEVEL` (:18); `survivalSwarm.js` `swarmRoleEnemyId` (:107);
`survivalUnlocks.js` `isUnlockAvailable` (:183); `swarmCallins.js` `swarmCallinRackSpace`;
`swarmCourseTwists.js` `activeSwarmTwistId` (:848); `swarmSafety.js` `SWARM_ARRIVAL_GRACE_S` (:15);
`swarmSpaceLevelRuntime.js` `isSpaceLevelRun` (:20); `titles.js` `qualifiedStuntWitnesses` (:367).
**Proof:** declaration-only token census (name appears only on its own declaration) across
`src test scripts tools`; no dynamic-string reference found on manual read of each site.
**Scale:** 10 symbols; +143 more exports are self-only (declared and used only inside their own file)
and should drop `export`, not be deleted — e.g. `chainKills` ring helpers, `swarmSafety.findSpaceGateArrival`,
`survivalRecords` ghost constants.
**Convergence:** delete the 10; de-export the internal constants as part of the W6 dead-export
ratchet. **Risk:** low. **Guard:** `scripts/check-dead-exports.mjs` with a shrinking baseline (W6).

### X13 — [Class 6] `src/systems/survivalWave.js:284,2638-2663` — a full content-catalog audit runs on the shipped boot path and reports only to `console`/an unlistened bus event
**What:** `init()` calls `_reportContentIssues()`; it runs `collectContentCatalogIssues()` (:161),
which validates every arc wave recipe, the swarm roster/boss rotation and the combat choreography
grammars, then logs one `console.error` plus one `console.warn` per issue and emits
`survival:contentIssues`.
**Proof:** the collector loops all authored catalogs (`catalogQuestionIssues`, `swarmCatalogIssues`,
`validateCombatChoreography`); the event has no `src` listener (grep). The cost is paid once per
boot by every player.
**Scale:** boot only; O(all recipes + roster + choreography). No player-visible output in a packaged
build (console is not read).
**Convergence:** run it under `__SPACEFACE_DEV__` (or a build/`node --test` script); keep the
function and its focused test, drop the production call.
**Risk:** low — a content typo then fails at build/review instead of at runtime. **Guard:** the
existing content-audit test drives the collector.

### X14 — [Class 1] `src/systems/achievements.js:1143-1154,1101-1141` — every counter event re-evaluates all 40 achievements
**What:** `onCounterEvent` calls `evaluate()`, which calls `satisfiedAchievementIds(bag, crucible)`
and loops all 40 defs. `credits:changed` (`:440`) is a high-frequency wallet event, as are
`mining:yield`, `tether:latched`, `massline:throw`; none of them can satisfy most rules.
**Proof:** table at :423-444 + evaluation loop at :1103.
**Scale:** 40 rule reads + one array per counter event; on a busy pickup/cargo frame this runs
several times a second on the main thread (achievements is a boot-installed meta ledger, not a sim
system).
**Convergence:** build a `counterKey → defs` index once at install and only run `evaluate` when the
moved key has an unfinished rule (plus the once-per-results/retroactive paths). **Risk:** low.
**Guard:** an achievements test asserting a credits event with no matching rule performs no
unlock scan (spy), all existing unlock tests green.

### X15 — [Class 1] `src/systems/survivalRun.js:184` + `src/systems/survivalRecords.js:360-397` — ghost sampling allocates an argument object every tick, and shifts a 3,600-frame array every sample after 10 minutes
**What:** `update()` calls `sampleGhostPoseFromState(this.state)` every live tick; it builds
`{tick,x,z,r,seed,hullId}` before the stride check inside `sampleGhostPose`, which rejects 5 of every
6 ticks. At the frame cap, `frames.shift()` (:373) is O(3,600).
**Proof:** call site and sampler as above; `CRUCIBLE_GHOST_FRAME_CAP = 3600` (:88).
**Scale:** 60 argument objects/s for the whole run; after 10 minutes, ~3,600 element moves per
accepted sample (10/s) ≈ 36k moves/s. The tape is only read at settlement.
**Convergence:** check the stride at the caller (or pass numbers), and make the tape a ring with a
head index (canonicalisation already sorts by tick, so a ring order is fine).
**Risk:** low; ghost hash/pose tests cover the shape. **Guard:** the ghost tape tests plus a
frame-order equality test at wrap.

### X16 — [Class 4] `'survival_pursuit'` is a cross-file magic string; a second hunt reason family exists beside it
**What:** the reason literal is written/compared in `waveMaterialization.js:457`,
`swarmFortify.js:912` (the fortify siege gate), `swarmElites.js:866`,
`swarmCourseTwists.js:98/:427`, `survivalWave.js:2100`; `survivalWave.js:207` defines a *second*
reason family `swarm_hunt:<wave>` used by the hunt/straggler orders (:2161/:2212).
**Proof:** grep returns those nine sites; the siege check only matches `survival_pursuit`, so any
future order that reuses the hunt prefix silently stops qualifying for siege targeting.
**Scale:** one comparison per spawned body when fortifications exist; the risk is a future edit, not
today's cost.
**Convergence:** export one `SURVIVAL_PURSUIT_REASON` from a shared leaf (e.g. `survivalSwarm.js` or
`waveMaterialization.js`) and import it in all five; document the hunt prefix as its own contract.
**Risk:** low. **Guard:** a test asserting the siege gate matches the constant, and a grep ratchet on
the literal.

### X17 — [Class 2] `src/systems/momentDetector.js:286` — a dead alias is written every sim tick
**What:** `ensureMoment` does `(state.massline2 ||= {}).moment = moment` every call; `ensureMoment`
is called from `_updateMomentPulse` every tick. No reader of `state.massline2.moment` exists
(`state.massline2` readers use `.throw`, `.bulletTime`, feature flags).
**Proof:** grep over `src` for `massline2` + `.moment`; only the writer.
**Scale:** one property write/tick plus a one-time empty bag; false state that suggests a consumer.
**Convergence:** delete the line. **Risk:** none. **Guard:** grep.
(Also in this file: the comment at :201-203 says the automatic slow-motion pulse is "gone", but
`_updateMomentPulse` still requests scale 0.80 when `stuntAssistProfile === 'cinematic'` — the
default is `flow`, so this is an opt-in exception, not a lie; see suspicions.)

### X18 — [Class 5] context sinks in this domain — `survivalRecords` (2,396), `survivalArena` (3,119), `survivalWave` (2,769), `survivalDraft` (2,600), `swarmArena` (2,967), `swarmBrood` (4,615)
**What:** each file is a subsystem boundary, not a module: `survivalRecords` = profile bag +
ghost tape + daily/weekly board + settlement + cabinet + adventure-death ledger; `survivalArena` =
install/teardown + five hosted directors + four arena laws + press trap + storm graph; `swarmArena`
= debris plan + brood host + hive + top-up + release hold; `survivalWave` = schedule, cohort,
circuit objectives, pursuit, threat publish.
**Proof:** the coverage ledger above; the top-level function list of each file. `swarmBrood` is the
one justified mega-file (typed engine); the rest are multi-responsibility.
**Convergence:** W12's split pattern, one seam per job: `survivalRecords` → `ghostTape.js` +
`crucibleProfile.js` + `crucibleSettle.js` + `adventureDeathLedger.js`; `survivalArena` → `arenaLaws.js`
+ `arenaMachines.js` + the already-hosted directors; `swarmArena` → `swarmDebris.js` + `hiveRoom.js`.
No behaviour change, move functions only.
**Risk:** high per split; do one seam per job with the feature tests. **Guard:** the folder tests +
`check:arch`.
This is the context/cost half of W12; these paths are not in W12's eleven named files.

---

## 3. Convergence shortlist for this area

1. **Finish the live-run gate (X10).** `runState.liveSurvivalRun` is the one authority; migrate
   `killReplay`, `killcamTape`, `survivalRewards`, `survivalSwarm`, `achievements`,
   `swarmSpaceLevelRuntime`. Mechanical, low risk, removes the unvalidated-live drift.
2. **One cohort census per tick (X2).** `survivalWave.update` computes rows once; the five commit
   passes and `_checkCleared` read it. Same decisions, ~6 walks → 1.
3. **One run commit per tick (X1).** `runSession` batches awards/spends/threat writes and clones only
   the touched sub-records; transitions keep the full clone. Biggest per-kill CPU/GC cut in this area.
4. **A small resume key (X3).** Stop rewriting the whole Crucible bag (ghosts included) every round;
   write only the resume record. Also removes the wall-clock read from `survivalRun`.
5. **Lazy capture graphs (X4/X8, queued `F-TAPE-SCARS`).** Kill replay and Adventure pose objects
   become publish-time/on-open work; the rings stay live.
6. **One pursuit-reason constant (X16)** and **delete the zero-caller exports (X12).** Cheap ratchets.

---

## 4. Suspicions (unproven; need a measurement or a design ruling)

- **`momentDetector` pulse vs R23.** The code still applies a 0.2 s ×0.80 time-effect when
  `settings.gameplay.stuntMoments === 'cinematic'`; the comment says automatic slow motion is gone.
  Default is `flow`, so most players never see it. Design call: keep the opt-in pulse and fix the
  comment, or delete `MOMENT_SLOWMO_*` and the `timeEffects` branch.
- **`survivalResults._recordRecentKiller` prune off-by-one.** `i <= keys.length - 96` deletes one
  extra row whenever the ledger exceeds 96 (keeps ≤95). Harmless today; fix with the X9 move.
- **`killcamTape.note` full entityList scan every 2 ticks in Adventure.** The tape feeds the
  Adventure death replay; cost is intended for a shipped feature, but it records for every flight
  session. `F-TAPE-SCARS` should decide whether Adventure recording is always-on.
- **`titles._onCombatDamage` / `threatSnapshot`.** Every `combat:damage` packet does two
  `entityFor`/holder checks; a new durable NPC hold calls `threatSnapshot`, which walks all live
  entities. First hit per NPC, not per tick — measure before touching.
- **`swarmArena._holdInViewReleases`** walks every entity at 2 Hz (0.5 s) during all live swarm
  phases to extend in-view despawn deadlines; a tagged "releasing solid" lane would remove it.
  (`swarmArena.js:1138-1153`.)
- **`survivalArena._findRoomSolid`** scans `entityList` once per room solid per install
  (`:2694-2707`, called at :2619) — O(solids × N) per wave; measured small, but it is the same
  "find one known body by tag" shape as S1.
- **`swarmJuice._collectChampions`** walks all entity values every 15 ticks on boss rounds
  (`:182-188`, `:726-736`); a boss tag lane would make it a census, not a walk.
- **`runSession.begin` reads the Crucible profile twice** (`loadCrucibleMeta` at :338 and again via
  `crucibleEarnedPerkIds` at :354) and the second read is only for the dead perk block (X11).
- **`survivalWave` content audit** is deliberate (comment at :156-159) but its only consumers are
  console and an unlistened event; if observability wants it, run it in the diagnostics lane.
- **`killcamTape` and `killReplay` are two recorders of the same "last seconds" idea** with different
  shapes (typed rings vs Float32 player ring + pose objects). `F-TAPE-SCARS` owns reconciliation;
  named here only so the job does not treat them as independent.

---

## 5. Clean bills (checked this session, no finding)

- `src/combat/chainKills.js` — event-only, bounded ring/latch, one line per link; no per-tick work.
- `src/systems/swarmBrood.js` — the reference engine in this area: typed buffers, retained spatial
  hash/rock/mover/field scratch, allocation-free `step` (verified at :1494-1,753), one seeded
  stream used only at spawn, no entity writes outside the brood subtree.
- `src/systems/swarmChain.js` — event-driven except the lapse check; shared `liveSwarmRunUntilEnded`;
  no per-tick allocation.
- `src/systems/swarmFortifyEffects.js` — coalesced topology sync, scratch hostile list, due-tick
  gating; only per-shot closure subscription (minor, not worth a job).
- `src/systems/swarmSupply.js` — `update(){}` by design; seeded drop stream; no per-tick work.
- `src/systems/swarmSafety.js` — pure geometry; bounded searches; first-act gate is a WeakMap.
- `src/systems/swarmHangar.js`, `survivalEndless.js`, `survivalExtraction.js`, `survivalStyle.js`,
  `swarmSpaceLevelRuntime.js`, `swarmBank.js`, `swarmCoverSeek.js`, `swarmDiveSeek.js` — small,
  single-purpose, no tick waste. (`swarmSpaceLevelRuntime`'s gate is folded into X10.)
- `src/systems/swarmJuice.js` beyond `_collectChampions` — change-gated boss bar, no per-frame build.
- `src/systems/survivalDraft.js` — init-order only, never ticks; its read view is revision/key gated
  by its consumer.
- `src/systems/survivalResults.js` `lastResult()` deep clone — gated by `resultRevision()`
  (`laneSimulationService.js:1724-1737`), not per frame.
- Save/migrations in `survivalRecords`: one `CRUCIBLE_META_SCHEMA_VERSION`, additive migration that
  preserves unknown keys, separate key from the adventure save; the only issue is the write cadence
  (X3), not the format.
- Dead code in the area outside X12/X17: no other dead state fields or dead modules found in these
  45 files; the `swarmElites` tag lane (`SWARM_AURA_TAG`) and `swarmJuice`'s change-gated reads are
  the house pattern the other files should copy.

---

## 6. Queued / cross-reference (do not open a second job for these)

| Finding | Job / authority |
|---|---|
| X4, X8, killcam/killReplay recorder split | `F-TAPE-SCARS` (killcamTape.js, killcamStage.js, killReplay.js) |
| X10 gate residuals | second-pass W5; the six-system conversion is landing in the tree now |
| X11 perk block | `gameplay.swarm-ruleset` owns survivalRun/Wave/Endless; runSession is adjacent |
| X12 dead exports | W6's census (`scripts/check-dead-exports.mjs`), once it exists |
| X18 context sinks | W12 family; this adds survivalRecords/survivalArena/swarmArena/survivalWave |
| X3 resume write | `audio-save.save-namespaces-move-a` (crucible/achievements bag move) is adjacent |
