# Waste audit 05 — systems: plants / spectrum / mobile / encounterScripts

**Scope:** `src/systems/plants/**` (338 modules, 79,237 lines), `src/systems/spectrum/**` (5),
`src/systems/mobile/**` (11), `src/systems/encounterScripts.js` (4,220), plus the adjacent
`plantEntityViews.js`, `stationBubbles.js`, `encounterDirector` helpers and the spectrum save table.
**Read-only.** No game code changed. Line numbers are the shared tree at 2026-12-08; re-grep before editing.

**Prior work is cited, not repeated.** 00a = perf audit 2026-12-07; 00b = waste audit 2026-12-08;
20/23 = the semantic-duplicate and context reports already in this folder. Already covered there and
not re-reported: plant `_liveRun` copies (20 F1), plant `_now`/sim-now fallbacks (20 F5), plant
`_anchorRows` (23 C7), spectrum per-tick pose/snapshot (00a P6), and the quiet-economy plants
(00b `content.purge-quiet-economy-plants`). Where a finding extends one of those, it says so.

**Headline:** no plant/spectrum/mobile finding is a top-tier frame-time offender. The plants are
small and the runtime already spreads them over 10 hashed slots. The waste here is mostly **contract
and context**: 696 emit-only event constants, ~500 copied helpers, three different dock-radius
fallbacks, two day clocks, and a touch deck that serializes a frame for desktop players every frame.
Ranked by risk of a player-visible contradiction first, then context cost, then pure runtime.

## Coverage ledger

| Area | Files | Lines | What was done |
|---|---:|---:|---|
| `plantsRuntime.js` | 1 | 987 | read in full; cadence/event hub/registry traced |
| `plants/*.js` registered | 309 | ≈72k | all 8 pattern passes (exports, helpers, day, dock, events, scans, state writes, random); 6 read in full; 12 more read at every cited function; rest pattern-scanned only |
| `plants/*.js` traffic mixins | 28 | ≈7k | same pattern passes; 6 read at cited sites; confirmed imported by `traffic.js` and deliberately outside the runtime |
| `plants/mercies/*.js` | 15 | ≈4.6k | pattern-scanned; `pl269` read in full; 3 read at cited sites |
| `spectrum/**` | 5 | 2,057 | all read in full (`index`, `model`, `live`, `solve`, `geometry`) |
| `mobile/**` | 11 | 2,611 | `bridge`, `view`, `model`, `catalog`, `noteSeat`, `laneTouchReducer`, `laneTouchSurface` read in full; `wheel`/`instrument` read at cited sites; `mobileCssSource` scanned (CSS string) |
| `encounterScripts.js` | 1 | 4,220 | read in full in six chunks; registry and every script read |
| Adjacent | 5 | — | `plantEntityViews` full; `stationBubbles` base-radius region; `encounterDirector` `entsOf`/planner regions; save `sectionTable` spectrum row; tests grep |

Every file in scope received at least the pattern passes; no file was skipped. The scans are
static; runtime cost is inferred from call sites, not measured (no boot, per house rules).

---

## Ranked findings

### F1 — `[3/4, extends 04 F2]` Two day clocks: 67 plant declarations say 240 s, 4 + radio say 600 s, with six night-band implementations
**Where:** 67 `dayLengthS: 240` / `MERCY_DAY_S: 240` / `dayS: 240` declarations across
`anselsDish.js:38`, `borrowedLadder.js:37`, `chalkSeat.js:36`, `coffeeHatch.js:38`,
`coveredWindow.js:38`, `farePool.js:42`, `goodWord.js:39`, `kidMechanic.js:37`,
`lanternLoan.js:37`, `looseBolts.js:35`, `overtimeMug.js:36`, `secondChair.js:37`,
`tipJar.js:36`, `walkingLunch.js:39`, `windowWarmer.js:37`, plus ~50 more in the pl1xx/pl2xx
street set and the 21 mercy files at `MERCY_DAY_S`. Four plants say 600:
`afterHoursCoach.js:38`, `spareBed.js:37`, `sennaReads.js:24`, `sameTimeTomorrowPlant.js:29`;
`radioObserver.js:46` publishes `RADIO_DAY_LENGTH_S = 600`.
**Proof:** the 240 value is copied with the comment “the tuning day, same constant as sibling mercy
modules” (e.g. `pl340EchoCount.js:33`), but no module owns it; the 600 copies cite
`coreSystem.DAY_SECONDS` / `CAL_DAY_S`. `nightAt` is byte-identical in
`anselsDish.js:57`, `coveredWindow.js:59`, `windowWarmer.js:54`, `nightBell.js:54`;
`pl179KesslersNumber.js:42` is a fifth inline copy of the same 75% band, while `sennaReads.js:34`
(`nightWindow`, 480/600 = 80%) and `spareBed.js:36` (`nightStartDayT: 420`, 70%) compute different
boundaries. The player is told “one day” by both families.
**Scale:** 72 day declarations (67 at 240, 4 at 600, plus the published radio 600), 14
`nightFraction` literals, six-plus band functions. A change to the plant day or the core calendar
has to be made in 72 + 12 places; a quest timer and a radio line can disagree about which day it is
today.
**Convergence:** `src/data/worldCalendar.js:19 CAL_DAY_S` is already the declared core-day authority
(04 F2) and `radioObserver.radioDayIndexAt` is the one published plant-side reader. Keep 240 as the
plant tuning day, but declare it once next to `FLIGHT_PLANT_STRIDE` in `plantsRuntime.js`
(`PLANT_DAY_S = 240`) plus one `plantNightAt(simTime, nightFraction = 0.25)`, and import both. The
moments interpreter (`content.moments-interp-core`) should own the clock for ported rows. This is a
constant move, not a rewrite.
**Risk:** low. 240 vs 600 is intentional for vignettes; the risk is picking the wrong one for a
specific plant. Do not change `radioObserver`/core from 600.
**Guard:** a table test at t = 0, 0.7·day, 0.75·day, day−1 for every plant family; a grep ratchet for
`dayLengthS|MERCY_DAY_S|dayS: 240|600` in `plants/` → the two declared constants.

### F2 — `[3, extends 20]` Dock-radius fallback exists 31 times with three bases, and the drawn bubble uses its own
**Where:** authority `src/data/stationBubbles.js:43-52 baseRadiusOf` —
`station.dockRadius || data.dockRadius || station.radius || data.radius || 80`; the station spawn
writes the size rule at `catalogStationSpawnSpec.js:35`. Plant copies: 10 exported `dockRadiusOf`
(`pl105Standoff.js:42`, `pl107EmptySlot.js:46`, `pl128TheSurge.js:50`, `pl130TheStamp.js:51`,
`pl178SlingshotHour.js:45`, `pl180ChalkThief.js:39`, `pl181HotCargo.js:43`, `pl182FlagTruce.js:40`,
`pl183TheWeather.js:43`, `pl199TheJug.js:52`) plus 27 inline `size === 'L' ? 90 : ...` matches in
26 plant files (`anselsDish.js:73`, `coffeeHatch.js:72`, `coatRack.js:61`, `coveredWindow.js:75`,
`farePool.js:69,79`, `goodWord.js:71`, `kidMechanic.js:76`, `lanternLoan.js:58`, `looseBolts.js:57`,
`nightBell.js:70`, `overtimeMug.js:75`, `secondChair.js:73`, `theSampler.js:65`, `tipJar.js:55`,
`walkingLunch.js:80`, `windowWarmer.js:78`, …).
**Proof:** three fallbacks coexist: the size rule `L90/S60/M72`, a flat `90`
(`pl260FiftiethVisit.js:29`, `pl267QueuePass.js:28`, `pl356`/`pl360`/`pl362`), and `stationBubbles`'
flat `80` with a `station.radius` fallback. `pl105Standoff.js:47` cites “bountyMarks.js:165 size rule”;
`stationBubbles` does not read that rule. For an M station with no `data.dockRadius`,
the same prop is placed on a 2.4×72 ring while the drawn docking bubble is 2.4×80 — a 19 WU gap.
**Scale:** 31 exact size-rule copies, 41 inline `data.dockRadius` checks, 10 `dockRadiusOf` bodies;
every plant prop on a station ring is positioned through one of them.
**Convergence:** export `baseRadiusOf(station)` from `stationBubbles.js` (it already owns the pure
bubble geometry) and use it everywhere. Keep the size rule only in `catalogStationSpawnSpec` for
spawning, or move it into `baseRadiusOf` as the fallback of record. Mechanical migration: replace
the 41 inline expressions and the 10 `dockRadiusOf` bodies with one import.
**Risk:** low for live stations (they carry `data.dockRadius`); medium for synthetic stations where
the ring moves by 8 WU. This is a correctness fix, not only de-duplication.
**Guard:** table test over `{size L/S/M, data.dockRadius, radius-only, none}` × `bubblesFor`,
`dockRadiusOf`, `catalogStationSpawnSpec`; all consumers must agree.

### F3 — `[2, extends 00b W13]` 696 `plants:*` event constants; 26 names have a consumer, ~670 are emit-only receipts
**Where:** all `src/systems/plants/**`. Declarations: 696 `export const *_EVENT = 'plants:...'`
(`pl269` 3, `pl273` 4, `pl128` 3, `pl333` 3, `pl340` 2, …). The only plant-event consumer is
`bandRadio.js:575-586`, a 26-name subscription list (`plants:pl246:taken`, `plants:pl181:quenched`,
`plants:theArch`, `plants:deadLaneRelit`, `plants:pl10:freightStowaway`, the six `plants:radio:*`,
…). `git grep "\\.on(['\"]plants:" -- src` returns zero; no plant imports another plant's event
constant for a listener; no audio/runtime forward list contains them.
**Proof:** `pl340EchoCount.js:23-24` declares and emits `plants:pl340:counted` /
`plants:pl340:banned` at `:249,257`; no reader in `src` or `test`. `pl128TheSurge.js:213,258,293`
emits three constants; no reader. `pl239RowansTap.js:190,208,211` emits three; no reader.
**Scale:** ~2.1 constants per plant file, ~670 emit-only. Event-driven, so the runtime cost is one
bus publish per deed; the cost is the contract: a test can pin an event nobody sees and the player
gets nothing. It is also a hard blocker for the moments port (what does a row emit?).
**Convergence:** keep the 26 `bandRadio` keys plus any event a real non-test listener subscribes to;
the moments interpreter emits the row's one `eventKey`, and unported plants keep only events their
consumers actually read. Delete the constants and the emit calls the port does not carry.
**Risk:** low in `src`; an external probe/telemetry listener would be missed (none found in
`runtime/`, `audio/`, `test/`). The six `plants:radio:*` names are live and must stay.
**Guard:** a producer/consumer census test: every `plants:*` name emitted must appear in the
subscription table, and `bandRadio`'s list must be a subset of emitted names.

### F4 — `[5]` The plant corpus is 337 hand-copied modules: ~500 helper bodies, 151 cleanup loops, 93 destroy bodies, 335 tuning objects and 95 factories
**Where:** `src/systems/plants/**`. Normalized-body scan:
`finite` 101 files (two spellings, both `Number(value)`; only the parameter names differ);
`_player` 43; `_entity` 42;
`_popup` 41; `_cue` 38 (24+14); `_voice` 21; `_dist` 25; `_hullKey` 20; `_flags` 34 (18+16);
`_get` 19; `_emit` 19; `_station` 23; `_sweepExpired` 14; the `for (const off of this._unsubs)`
cleanup loop 151 times; `destroy` bodies 93 (51+28+14). Also 335 `export const *_TUNING` and 95
`export function create*` factories.
**Proof:** `src/systems/plants/anselsDish.js:43` and `src/systems/plants/pl257GutterRun.js:41`
define the same `finite`; `anselsDish.js:151` and `pl340EchoCount.js:196` define the same `_popup`;
`pl269KindnessLocker.js:165` and `mercies/pl270StashedMedal.js:140` define the same `_flags`.
**Already covered elsewhere, not counted here:** `_liveRun` ×25 (20 F1), `_now` ×187 (20 F5),
`_anchorRows` ×9 (23 C7); `_station` is F5 below. The helper bodies above (plus the 151 cleanup
loops and 93 destroy bodies) are the remaining copies.
**Scale:** roughly 6,000–9,000 lines of boilerplate in a 79k-line folder; every new plant copies it
again. 95 factories and 335 tuning exports are public test surfaces; the factory exists only to
give tests a fresh singleton (`createAnselsDish` has no production caller outside its own file).
**Convergence:** do not build a second plant framework. The existing authorities are
`plantEntityViews.js` (ordered map + station), `core/math.js` (clamp/dist) and `plantsRuntime`
(cadence/registration). Add only the missing `finite`/`nowOf` there, and replace copies **as the
moments port deletes the files** (`content.moments-batch-*`, `content.moments-final-delete`); a
separate pre-port sweep would rewrite code that is about to die. The ported rows should carry tuning
and one event key, not a factory/tuning/event trio.
**Risk:** low; both observed `finite` bodies coerce `Number`, so the move is behaviour-preserving;
still audit for a third local shape. Factories are used by tests; deleting them requires rewriting
the test to use the singleton or a fixture.
**Guard:** per-name grep ratchets in `plants/` (`function finite`, `_player(`, `_entity(`,
`_popup(`, `_cue(`) → 0 after the port; `test/plants-*` green.

### F5 — `[3]` 23 plants hand-scan every entity to find one station; `plantStationById` already exists and 11 plants use it
**Where:** exact body in `pl171RattleInB.js:94`, `pl172ShadeMarket.js:103`, `pl235CleanWeld.js:161`,
`pl333NoQuestionsShelf.js:152`, `pl334`-`pl353` (20 more):
```js
const list = typeof entities.values === 'function' ? [...entities.values()] : ...
for (const e of list) { if (!e || e.alive === false || e.type !== 'station') continue; ... }
```
Authority: `src/systems/plantEntityViews.js:32-47 plantStationById` — uses
`entityIndex.byStationId`, then the stations lane, then `state.entityList`, then the map. Correct
users: `pl173HesperLight.js:178`, `pl190DroneRange.js:126`, `pl191StormLamps.js:114`,
`pl193OneShort.js:123`, `pl214PyrrhaBox.js:135`, `pl215SomebodysStall.js:131`,
`pl216BlueMinute.js:121`, `pl237HonkAtHeat.js:129`, `pl238SeeHim.js`, `pl239RowansTap.js`,
`pl247TheScandal.js` (11 bodies call the helper).
**Proof:** the manual copy has no index path and allocates a full array. The helper's own comment
handles the stale-first-row case the manual copies miss (`plantEntityViews.js:38-39`). The manual
copy also filters gates/wormholes; `plantStationById` matches the exact `stationId`, so a gate with
the same id is the only divergence (none in data).
**Scale:** 23 copies × ~7 lines; each active mercy/plant scene pays one full `[...entities.values()]`
per second (the 1 Hz accumulator) — ~300 rows/s at 300 entities, low, but the drift risk is a stale
station prop and a missed index.
**Convergence:** replace the 23 bodies with `plantStationById(state, TUNING.stationId)`. Keep the
`alive`/gate policy only if a gate can share a station id (it cannot today).
**Risk:** low; the helper is a superset for real stations. A plant that intentionally wants a gate
must not use it.
**Guard:** fixture with a dead first row, a live second row, a gate and a station; old manual body
and helper must return the same live station.

### F6 — `[1/6]` The inactive touch deck serializes a frame every rAF and ticks every sim tick for desktop players
**Where:** `src/core/simLaneMain.js:3378` constructs `createLaneTouchSurface` unconditionally; its
`drive()` runs on `requestAnimationFrame` (`laneTouchSurface.js:108-110`) and always does
`serialize()` (`:54-76`) + `JSON.stringify` (`:89`) even when `touch.active === false`. The
main-lane bridge also runs `touch.tick` every sim tick (`systems/input.js:1943`), and its inactive
branch calls `legacyTick` (`bridge.js:260-261`), which allocates `{ injected: [] }`
(`legacyTouch.js:145,172`).
**Proof:** on a desktop, `touch.active` is false for the session; `serialize()` returns
`{ active: false }`, stringifies it, compares to `lastJson`, and sends nothing. The frame object and
string are still created. The worker lane additionally calls `touch.tick` (and, when active, the
whole mobile view render) from the rAF, not only when a gesture exists.
**Scale:** every player, every frame: ~2 objects + 1 JSON string (~60/s) on the worker lane, plus one
call + one object per sim tick on the main lane. Small in ms, but it is exactly “computed for an
audience of nobody”, and it is the default path for mouse/keyboard players.
**Convergence:** after the first `{active:false}` frame, gate `drive()` on `touch.active === true`
(and on `model.activity` for the view); on the main lane return before `legacyTick` when inactive.
The queued `uiflight.td-legacy-delete` / `td-touch-roles` own the surrounding rework; this 3-line
gate can land first.
**Risk:** low; keep the one-time inactive frame that establishes the descriptor sequence.
**Guard:** test with a `JSON.stringify` spy: zero calls while inactive after the first frame; still
one frame per change while active; `test/sf-276-focus-loss-release` green.

### F7 — `[1]` Plant updates scan the whole entity map to find their own props; `queryNearbyEntities` already exists
**Where:** `tipJar.js:265-275` — every update (no accumulator) iterates all `entities.values()` to
find a payload within `tipRangeWu`; `pl25HeadcountBoard.js:53-58` — every update while the player is
inside the activation radius walks all entities to test one mouth; `pl47HotContainer.js:75-83` —
every update walks all entities and writes `pos` for its two props (this half is queued:
`gameplay.helm-sweep-plants`). 90 plant files reference `entityList`; 92 use `entities.values()`.
**Proof:** `tipJar` already holds `_jarPoint` and `_pendingPod`; it only needs entities near the
point. `pl25` holds `T.mouthPos`/`mouthRadiusWu`. The engine's `queryNearbyEntities` is already the
house pattern (`src/core/spatialQuery.js`; used by `encounterScripts.js:3049` for the convoy gap
probe), and `plantMapOrder` is the ordered fallback.
**Scale:** at 300 live entities, `tipJar` alone is ~1,800 property tests/s while the player is in its
sector; `pl25` similar near the Ceres mouth; `pl47` adds a full walk every tick plus direct position
writes. None is a top-tier cost, but all three are O(N) where a bounded query is available.
**Convergence:** `queryNearbyEntities(state, point, radius, scratch, null)` for `tipJar` and `pl25`;
for `pl47` track the two spawned ids and let the helm job own position. If the query is unavailable
in a fixture, fall back to the existing walk exactly once.
**Risk:** low; the query needs collidable members, and payloads/debris are collidable. The mouth
test must include the player as today.
**Guard:** spawn a payload at radius−1/+1 and assert the same tip; `check:sim` exact for the
non-helm parts.

### F8 — `[2/7, extends 00b W2]` Five more plant “handoff” stamps on player/station data have no reader
**Where:** `windowWarmer.js:207 plantsPl280ServedAt`; `pl342BleedVent.js:201
plantsPl342MeteredBy`; `pl340EchoCount.js:248 plantsPl340Banned`; `pl341RestringBuoys.js:277
plantsPl341StrungUntil`; `theSampler.js:301 plantsPl291TastedDay`.
**Proof:** each identifier appears only at its writer (plus a comment) in `src`, `test`, `scripts`,
`tools`; none is read by another plant, the economy, law, radio or save migration. `00b W2` already
removes `owesDripFavor` and `dioneRemembersVaneMark` from the same plant family; this is the rest of
the sampled set.
**Scale:** five durable fields in `player.data`/`station.data` (both saved), written on a deed; the
popup promises a follow-up (“the clerk remembers”, “your markers re-strung”) that no code applies.
**Convergence:** wire the promised reader or delete the stamp and the promise. Do it in the same job
as 00b W2 rather than a new cleanup.
**Risk:** low. A probe may read a field by name; none found. If a future content job wants the
stamp, it should add it then.
**Guard:** writer/reader census per `plantsPl*` field; a save round-trip test asserting the field is
absent after deletion.

### F9 — `[2/6, Q]` `encounterScripts` wraps all 21 scripts to record an encounter-shape meter that no production code reads
**Where:** `encounterScripts.js:4117-4195` — `createEncounterShapeMeter`, `ensureEncounterShapeMeter`,
`recordEncounterShapeSighting`, `recordShapeOnScriptFire`, `withShapeMeter`; `withShapeMeter` wraps
every entry in `ENCOUNTER_SCRIPTS` (`:4198-4219`). `encounterGrammarKey` is live: the director
imports and calls it at `encounterDirector.js:4368,4449,4463`.
**Proof:** `encounterShapeMeter` appears only in tests (`convoy-choices`, `customs-logic-net`,
`ghost-bearing-choice`, `minefield-wake-choice` construct it); no save section, UI, audio or
director reads `sightings`/`counts`. `recordEncounterShapeSighting` has no external caller.
**Scale:** one object (`{ t, key }`) per encounter fire into an unbounded `sightings` array, plus a
bound `fire` closure per script at module load. Cheap, but it is a meter with no audience and a
test seam in the hot script entry.
**Convergence:** keep `encounterGrammarKey`/`FromLive` (the director's budget uses them); delete
`withShapeMeter`, the meter and `recordShapeOnScriptFire`; rewrite the shape-budget test to call
the key directly. The open `content.purge-dead-regions` job names an `encounterScripts.js` line range
(4127-4280 in its brief); re-anchor it to this block before landing.
**Risk:** low; the only behaviour change is no sighting row. If the meter is meant for a future
telemetry surface, move it to `src/observability/` behind a dev flag instead of the script wrapper.
**Guard:** `test/e6-encounter-shape-budget.test.mjs` calls the planner/key only; a grep ratchet
`encounterShapeMeter|recordEncounterShapeSighting` → 0 in `src/systems`.

### F10 — `[2/6]` `deliverCargo` has a handler and two “accept” functions but no producer; the handoff is a no-op
**Where:** `encounterScripts.js:3668-3673` (`salvageSignal.event` handles `name === 'deliverCargo'`
and stores `live.data.lastHandover`), `:3677-3683 receiverCanAccept`, `:3685-3689
handoverCargoToReceiver`. `git grep "'deliverCargo'|\"deliverCargo\"" -- src` returns only the
handler; `lastHandover` has no reader; `receiverCanAccept` has no caller outside
`handoverCargoToReceiver`; both are exercised only by `test/infer-nxi-158-stale-receiver.test.mjs:7-17`.
**Proof:** `handoverCargoToReceiver` always returns `{ ok, consumed: 0, spawned: false }`; it never
moves cargo. If a producer were added, the player would see “delivered” with no cargo change.
**Scale:** ~15 production lines + a test that pins the no-op. No runtime cost (the branch never runs).
**Convergence:** delete the handler branch, `receiverCanAccept`, `handoverCargoToReceiver` and the
test, or wire them to the real physical-cargo delivery owner. The physical cargo path is the
authority; this is a stub beside it.
**Risk:** none today; if a hidden producer exists outside `src` (mod/probe), deleting the branch only
removes a no-op.
**Guard:** a test that a `deliverCargo` event either moves cargo through the real owner or is absent;
grep zero producers.

### F11 — `[2/6/7, extends 00a P6]` Spectrum carries test-only/dead fields and publishes two unconsumed arrays into the per-tick snapshot
**Where:** `model.js:105 ops` (written at `:574` and per emitter at `:610`; read only by
`test/spectrum-production.test.mjs:184,195,202` and `test/spectrum-geometry.test.mjs:219`);
`model.js:87 seed` (threaded through `createSpectrumModel`, `serializeSpectrum:1182`,
`hydrateSpectrum:1206`; never used to seed anything); `model.js:1249 spectrumReceipts` (zero
callers); `model.js:538 receipts: model.receipts.slice()` and `:537 log: model.log.slice()` in
`publicSpectrum`; the only consumer of the public view is `render/spectrum/overlay.js:33-63` (frame
builder) and `index.js:33` uses `view.log.length` only; the overlay never reads `receipts`.
**Proof:** the `ops` counter is a work counter for tests; `seed` round-trips through save but no
case selection uses it; `spectrumReceipts` has no importer. P6 already owns the per-tick rebuild;
this is the dead payload inside it.
**Scale:** `ops` increments per measure + per emitter; `receipts`/`log` arrays are copied every tick
while a case is live (P6), and `receipts`/`log` are also saved (`serializeSpectrum`) and restored.
**Convergence:** delete `spectrumReceipts`; drop `receipts` from `publicSpectrum` (toasts already
flush from `model.receipts`); keep the log only if the UI uses it (it uses `.length`), or publish a
`logLength` scalar; either use `seed` for case variation or remove it from model/save; keep `ops`
behind a `__SPACEFACE_DEV__`/test accessor or accept it as a test seam.
**Risk:** low; spectrum tests pin the fields. A save with `seed`/`receipts` still loads after
deletion (unknown fields ignored), no migration needed for removal.
**Guard:** spectrum production/geometry tests updated; a save round-trip with an old envelope.

### F12 — `[3]` Spectrum builds the same 4×4 normal equations twice per accepted measurement
**Where:** `solve.js:94-131 solveKinematic` and `:133-191 kinematicArea` repeat the four prior
`accumulate` rows and the whole sample loop; `solveTrack:193-201` calls `solveKinematic` and then
`kinematicArea`.
**Proof:** the two loops differ only in what they do with `ata/atb`; the sample math (`cs`, `sn`,
`dt`, `sigma`, `rhs`) is identical. `kinematicArea` exists only to invert the information matrix for
the HUD ellipse.
**Scale:** per accepted bearing (not per tick), per track; samples cap at `SAMPLE_CAP`, tracks small.
Low, but it doubles the solver's sample walk on every accepted ping.
**Convergence:** build `{ ata, atb, tRef }` once in `solveTrack` and pass it to a pure
`estimateFromNormal` and `areaFromNormal`. No new module.
**Risk:** medium only because float order is pinned by `test/spectrum-cases` / `spectrum-geometry`;
keep the accumulation order identical to preserve exact outputs.
**Guard:** spectrum geometry/cases tests exact before/after; a test that a 4-sample case yields the
same estimate and area as today.

### F13 — `[2]` Mobile has two exported geometry helpers with zero production callers, and a write-only `model.wheel`
**Where:** `mobile/model.js:201-206 distanceToRect` (zero `src` callers; `seatNote.js:6-15` has its own
`hits`/`box`); `mobile/model.js:208-220 wheelSlot` (zero `src` callers; the live wheel is a set of
nodes with click handlers — `wheel.js:131-153`); `model.js:25,116` and `view.js:171` write
`model.wheel = null`, never read.
**Proof:** `git grep "wheelSlot\\(" -- src` returns only the definition; `distanceToRect` only the
definition. `test/mobile-flight.test.mjs:84-113` and `test/mobile-deck-instrument.test.mjs:123-133`
are the only callers. The `wheel.js:6` comment still says the gesture is `model.wheelSlot`, but the
live view never calls it.
**Scale:** ~19 dead production lines + 2 test blocks; a stale comment that sends a reader to dead
code.
**Convergence:** delete both functions and the `model.wheel` field, and rewrite the tests to tap the
real node (the behaviour the player uses). If radial selection is wanted later, the wheel should call
it; today it does not.
**Risk:** low; tests only. `shouldEnable`, `stickRadius`, `shapeStick`, `screenDirection`,
`steerToward` remain live.
**Guard:** grep ratchet `wheelSlot|distanceToRect` → 0 in `src`; a click test on a wheel node.

### F14 — `[2]` `plantsRuntime.update` carries an unreachable full-list branch and an unused bus option branch
**Where:** `plantsRuntime.js:879-885` — `if (this._boundPlants !== this._initBoundPlants) { walk all
plants }`; `_initBoundPlants` is assigned the same array at `:838` and only nulled at `:978`.
`:803-808` — `if (options != null)` individual-subscription branch; no plant calls `.on(..., opts)`
(`git grep "\\.on\\([^)]*,\\s*\\{" -- src/systems/plants` = 0).
**Proof:** no writer reassigns `_boundPlants` after `init`; the two references are equal for the
whole life of the runtime, so the branch cannot run. The option branch has no caller.
**Scale:** 7 lines + a per-tick reference compare; 5 lines of unused hub path. Tiny, but this is the
hottest file in the folder.
**Convergence:** delete both branches; the `runPlantUpdate` `typeof update` check can stay as a
defensive guard for the (now impossible) mixed list or go with it.
**Risk:** none; `plants-activation` and `plants-wiring` pin the walked lists.
**Guard:** tests green; a grep check that no plant passes an options object.

### F15 — `[1]` `convoyTick` rebuilds entity arrays several times per tick through `entsOf`
**Where:** `encounterScripts.js:3210` (`d.entsOf(live,'hauler')`), `:3272` (`d.entsOf(live,'escort')`);
`encounterDirector.js:2548-2559` allocates a fresh array per `entsOf`/`aliveCount`;
`tickConvoyPredation`/`tickFreightCargoCustody` call `selectedFreightRaider`/`aliveCount`/helpers that
each build another. The `live.ids` list is usually 6–12.
**Proof:** `entsOf` is a `new []` + push per call; `aliveCount` calls `entsOf(...).length`; the convoy
tick calls it at least twice plus inside role helpers, every tick while a convoy is live.
**Scale:** ~3–6 small arrays/tick per live convoy (60 Hz). Low; listed for completeness, not worth a
job on its own.
**Convergence:** when touching the convoy, iterate `live.ids` with a role check in place, or cache
one `{ haulers, escorts }` per tick on `live.data`. Do not add a cache until the convoy path is
edited for another reason.
**Risk:** low; role membership is stable during a tick.
**Guard:** convoy choices/arrival tests; `check:sim` exact.

---

## Convergence shortlist

1. **One day clock** — `CAL_DAY_S` for core/radio; `PLANT_DAY_S` + `plantNightAt` once in
   `plantsRuntime` for the 240 day. (F1) Extends `meta.day-clock-02`; do not create another module.
2. **One dock-radius read** — export `stationBubbles.baseRadiusOf`; delete the 10 `dockRadiusOf`
   bodies and 41 inline fallbacks. (F2)
3. **One plant station lookup** — `plantStationById` already ships; move the 23 manual copies. (F5)
4. **One event surface per ported row** — keep the 26 `bandRadio` keys; the moments interpreter emits
   one `eventKey`; delete the other ~670 constants. (F3)
5. **Do not carry the plant boilerplate into moments** — `finite`/entity/popup/cue/voice helpers,
   335 tuning objects and 95 factories die with the files; add only the missing leaf helpers. (F4)
6. **Gate the inactive touch deck** — skip `serialize`/`JSON.stringify`/`legacyTick` when inactive;
   delete `wheelSlot`, `distanceToRect`, `model.wheel`. (F6, F13)
7. **Delete the two encounter stubs** — shape meter and `deliverCargo` (F9, F10), plus the spectrum
   test-only fields (F11). (Small, independent.)

---

## Suspicions (unproven; do not treat as findings)

1. **Only 31 of 337 plants declare `sectors`.** The runtime filter (`sectorListFor:693-710`) can skip
   out-of-sector plants, but ~250 still get a 6 Hz guard call. It is cheap (<2k calls/s), and a
   declaration is only legal when the guard is pure; measure before adding 200 declarations.
2. **Plant event dispatch order is not registration order.** The hub runs `channel.all` before the
   door bucket (`plantsRuntime.js:780-784`); dual-door/reset plants therefore run before
   flight/swarm plants for the same event. No handler dependency is proven, but a future plant that
   writes state another reads could depend on this order.
3. **`plantDoorOf` `modes` declarations are less tested than `sectors`.** `plants-activation` pins
   sector declarations and the tick order; `plants-wiring` pins the count. A wrong `modes` value
   (e.g. a Swarm-only plant declaring flight) would silently run in the wrong door.
4. **Mobile view render cost is unmeasured.** `bridge.js:314` calls `view.render(frame)` every tick;
   `render` calls `canFly` twice, `seatNotes`, `model.held` (spread array) and `clock()` several
   times. The notes/keys are hidden most of the time, so no layout read in the common case; a phone
   trace is needed to price it.
5. **`spectrum._sectorState` grows with visited spectrum sectors** and is `structuredClone`d on every
   save (`index.js:218`). It is bounded by authored placements, but no prune exists; count the
   placements before deciding.
6. **The `plantsPl*` census sampled five.** There may be more zero-reader stamps; a full writer/reader
   scan of every `plantsPl` identifier is the next step if save size matters.
7. **`bandRadio` is the only plant-event consumer.** If its subscription list changes, 26 events go
   dead with no error; a producer/consumer test (F3) would catch it.
8. **`PLANT_COUNT` is test-only** (`plants-wiring`), and 95 `create*` factories exist only for
   tests. They are not dead, but they are public surface the moments port should not preserve.

---

## Clean bills

- **Plant registration:** 309 imports, 309 `PLANTS` entries, zero unlisted imports and zero listed
  without an import. 28 traffic-family mixins are imported by `traffic.js` and deliberately outside
  the runtime; `radioObserverMercy` is deliberately absent. `test/plants-wiring` pins the count,
  `test/plants-activation` pins the sector/cadence contract.
- **Plant runtime:** one init/destroy pass, one multiplexed bus subscription per event name (not one
  per plant), 10 hashed flight slots (6 Hz), per-sector activation, mid-pass sector-change fallback,
  profiler attribution only when armed, fork-safe `CHILD_OWNERS`. No runtime finding in the hub.
- **Determinism:** all plant headers assert `state.simTime`/`state.tick` + `hash32`; the first
  audit's sweep found no `Math.random`/wall clock on sim paths. The only `Math.random` text in the
  folder is in comments. `spectrum` and `mobile/model` are pure; mobile bridge only adapts input.
- **Spectrum geometry/solver:** pure, no DOM/Three, deterministic; `solve` uses weighted least
  squares with one 4-element row array per sample (F12 is the duplicated normal-equation build).
- **Spectrum save:** one `schemaVersion` gate; `sectionTable` serializes/deserializes through the
  system; an unknown schema returns null rather than corrupting state. No migration defect found.
- **Mobile model:** pure intent (`model.js:1`), no entities/RNG/DOM/timers; the bridge wraps the
  input host's held checks instead of replacing input ownership; `laneTouchReducer` is the worker
  twin, tested by five files. (The twin duplication is deliberate; the hub job owns the cutover.)
- **Encounter scripts:** one registry keyed by `script`, shared `convoy`/`traderRun` functions,
  `uniqueWreck*` aliases, deterministic `d.stream` rolls, no duplicate phase model inside the file.
  Per-tick `entsOf` is the only low-cost allocation (F15).
- **Save/loading:** plant outcomes ride generic `story.flags`/entity data (no schema change); dead
  stamps are F8, not a migration failure. Spectrum's transient `receipts` are saved unnecessarily
  (F11), but old saves still load.

## Limits

- No boot, no runtime measurement, no phone trace. The per-frame/per-tick scales are call-site
  counts, not milliseconds.
- The 337-file plant corpus was pattern-scanned in full; only 6 modules were read line-by-line and
  12 more at every cited function. A finding in an unline-read file is supported by its exact
  pattern occurrence and the cited body, not by a full read of that file.
- Event/consumer claims are static. A probe or external telemetry listener outside `src` would not
  appear; I checked `runtime/`, `audio/`, `test/`, `scripts/`, `tools/` for the reported families.
- Line numbers are a shared-tree snapshot; other agents are editing. Re-grep the symbol before
  deleting anything.
