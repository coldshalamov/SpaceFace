# Waste audit 04 — systems root: world / meta / economy / missions

**Scope:** every `src/systems/*.js` root module not owned by the survival/swarm or flight/combat
auditors: world, economy*, missions*/mission*, factions/faction_*, lawSecurity, npcJobs*, traffic*,
sectorSim, station*, heistFacilities, encounterDirector/Composer, onboard*, heat, spawnBudget,
dangerModel, difficultyDirector, and the rest of the root. 37 `survival*` + 21 `swarm*` files and the
flight/combat set (flightV3, weapons, bombs, combat, fields, mining, tacticalAI, aiPorts, massline/tether
family) are out of scope. Plants read only where a root file sent me there; no plant finding.
**Read-only.** No game code changed. Line numbers are the tree at `87857a047b7` (12-08).

## Coverage ledger

426 root modules / 392,733 lines total; assigned set ≈ 376 modules / ≈ 300k lines.

| Tier | Files | Lines | What was done | Findings |
|---|---:|---:|---|---|
| Full read | 6 | 2,169 | `factions.js` (1,183), `worldClock.js` (269), `spawnBudget.js` (333), `economyCycles.js` (181), `encounterComposer.js` (105), `stationContactLoadBoundary.js` (98) | F3, F8, F9 |
| Structured read (header + exports + update/step + whole-file scan) | 15 | ≈78k | `world` 9,774; `lawSecurity` 9,355; `npcJobsRuntime` 7,764; `economy` 6,317; `missions` 6,141; `onboarding` 6,122; `encounterDirector` 5,959; `traffic` 4,784; `heistFacilities` 3,932; `faction_archive` 2,049; `factionPresence` 1,922; `missionShared` 1,636; `economyContracts` 1,573; `heat` 1,076 (large parts); `difficultyDirector` 475 | F1–F7 |
| Static census + targeted greps | remainder ≈355 | ≈220k | one export pass over all 3,811 `src` files (script), then direct grep per reported symbol; import/consumer trace for every dead/duplicate claim; tick-clock map from `src/runtime/authoritativeSystemManifest.js` | F8, F9; suspects |
| Left unread line-by-line | — | — | ~340 small modules were scanned by exports + tick entry + the pattern set (`entityList`, `indexedShipLikeScan`, `Object.keys/entries`, `JSON.stringify`, `DAY…=600`, `0.15`, `new Map/Set` in update); not every body line | — |

Clock context used throughout: `world`/`heat` are TABLE (60 Hz); `lawSecurity` is NEAR with a
`[6,4]` cadence (10 Hz); `traffic`/`npcJobsRuntime` 10 Hz; `economy`/`missions`/`onboarding`/
`encounterDirector`/`heistFacilities`/`factions`/`factionPresence`/`sectorSim` are CALENDAR (2 Hz)
per `authoritativeSystemManifest.js:148-273,432-519,564-598`. Several first-audit families therefore
do not repeat here: the area's table-clock owners are already latched or cadence-gated.

---

## Ranked findings

### F1 — `[3/4]` Station catalog and station→sector index rebuilt 16×; one authority already ships
**Where:** authority `src/data/sectors.js:1552-1562` — “One station index and one station→its-sector
index (Q1), built from the FINAL SECTORS array”: `STATION_BY_ID`, `STATION_SECTOR_BY_ID`,
`SECTOR_BY_ID`.
Private copies in my area: `world.js:453-456` (`STATION_SECTOR_ID`), `sectorSim.js:47-48`,
`traffic.js:446-447`, `automation.js:219-227` (`STATION_SECTOR` with a 6-field view),
`fenceDesk.js:29-30`, `moralTrap.js:64-66`, `lossLedger.js:71-73`, `stationServices.js:52-60`
(`STATION_INFO`), `economyContracts.js:114-121` (`STATION_INFO`), `missionShared.js:57-87`
(`STATION_INFO`, exported), `aftermathWrecks.js:111-114`, `careerContracts.js:34-35`,
`npcJobsRuntime.js:136-139` (`STATION_NAME_BY_ID`), `alphabet.js:41-45` (`STATION_NAME_BY_ID`),
`survivorPod.js:104-109` (`STATION_BY_ID`), `lawSecurity.js:9292,9306` (lazy name/trust maps).
**Proof (drift is real, not theoretical):** `stationServices.js:56` stores
`factionId: st.factionId || null`, while `missionShared.js:68` and `economyContracts.js:120` store
`st.factionId || sec.factionId`. A station row that omits `factionId` is faction-less to the
station-service desk and sector-owned to the mission board. `stationServices.js:50-51` states the
copy exists “so this file never reaches into economy”; `alphabet.js:45` trims the name
(`st.name.trim()`), `npcJobsRuntime.js:139` keeps the untrimmed one. `world.js` builds its map from
the authored `SECTORS` only, while `missionShared.js:89-104` and `stationServices.js:63-77` prefer
the live `state.content.sectors` registry (used by `borrowedSun.js:418-427`); the same station can
resolve to two sectors depending on the reader.
**Scale:** 16 maps / ≈1,600 lines of duplicated build+lookup in this folder alone; every station
row in every trade, mission, law, traffic, crew and save-card surface is priced/placed through one
of them. A future station add or sector move must be made in 16 places.
**Convergence:** keep `data/sectors.js` as the one index. Consumers import `STATION_BY_ID` /
`STATION_SECTOR_BY_ID` directly; the field-shaping views (`size`, `services`, `tier`, `record`)
move into one `stationView(stationId, state)` exported from `data/sectors.js` (it can read the
runtime `content.sectors` override in one place). Migrate the identical `STATION_SECTOR` maps first
(fenceDesk, moralTrap, sectorSim, traffic, world), then the six `STATION_INFO` shape copies
(stationServices, economyContracts, aftermathWrecks, missionShared, automation, careerContracts).
**Risk:** low–medium. The runtime `content.sectors` override must survive; `stationServices`'
`null` faction becomes sector faction (intended fix — test it). Do not delete `STATION_INFO` before
the mission-board callers move, because it is a re-export surface (`missions.js:474`).
**Guard:** table test over every authored station asserting `(id, name, type, sectorId, factionId)`
is identical from each consumer, including a station row with no `factionId`; grep ratchet
`STATION_TO_SECTOR = new Map|STATION_SECTOR = new Map|STATION_INFO = new Map` → 0.

### F2 — `[3/4]` The 600-second day is redefined in 12 systems files while `CAL_DAY_S` is the declared authority
**Where:** authority `src/data/worldCalendar.js:19` (`CAL_DAY_S = WEATHER_DAY_S` — “600 — the one day
the world agrees on”). Private constants: `world.js:402` (“mirrors sectorSim”), `sectorSim.js:51`,
`claims.js:124`, `crew.js:43`, `encounterScripts.js:4124`, `encounterDirector.js:218`,
`lossLedger.js:102`, `livingPoiBehaviors.js:20`, `gateControlDirector.js:38`,
`stationSideEventDirector.js:39` (“mirrors encounterDirector”), `stationServices.js:28`
(“mirrors encounterDirector”), `aftermathWrecks.js:75`. Also `data/encounters/planning.js:12`,
`ui/wreckEcologyMarkers.js:3`, `ui/dockArrival.js:20`, `ui/worldNewsBeats.js:19`,
`characters/rubricRules.js:15`, `render/renderer.js:6124`, `core/coreSystem.js:93`.
**Proof:** each is the same literal `600`; three comments explicitly say “mirrors” another copy, so
the duplication is known and already drifting in wording. `world.js:402` calls it “core time
contract”, `crew.js:43` calls the core day: tick, `stationServices.js:28` calls it the sector-day
contract — four owner claims for one number.
**Scale:** 12 systems files + 7 more in data/ui/render/core. Day math drives faction decay/war,
market events, mission/career windows, crew, claims, encounter planning, wreck ecology, station
yard clients. A change to the day length (or a test that advances “one day”) silently leaves
dozens of systems on the old clock; that reads as stuck timers or double-firing dailies.
**Convergence:** import `CAL_DAY_S` from `data/worldCalendar.js` (it imports only
`core/rng.js` and `data/seasonalWeather.js`, so no cycle). Delete each local constant; keep names that add meaning
(`CLAIM_DAY_SECONDS = CAL_DAY_S`, etc.) only where a reader benefit is real.
**Risk:** low; all values are 600 today, so no behavior change. The seeded schedules hash day
indices — identical arithmetic, `check:sim` must stay exact.
**Guard:** grep ratchet `DAY_SECONDS = 600|DAY_S = 600|DAY_SECONDS = 600` → 0 in `src`; a unit test
asserting `calendarAt` day index and each consumer's day math against `CAL_DAY_S` for a straddling
timestamp.

### F3 — `[3/4]` WANTED gate 0.15 copied at 7 sites while `heat.js` exports `THRESHOLD` and `isPlayerWanted`
**Where:** authority `src/systems/heat.js:52` (private), `:984-988` (`export function
isPlayerWanted`), `:1014` (`export const THRESHOLD`). Correct importers already exist:
`careers/origins/hunterOrigin.js:11`, `careers/origins/careerOrigins.js:7`,
`render/lawHeatTelegraphVfx.js:8`.
Copies: `difficultyDirector.js:69,97` (`WANTED_HEAT` + own `wantedPlayer`),
`encounterDirector.js:5687-5690` (`isWanted`, comment “mirrors heat.WANTED_THRESHOLD”),
`ui/hud.js:3755,5754,5855` (raw `>= 0.15`), `ui/kit/temperature.js:27`,
`law/authorityResponse.js:187` (`LAW_RESPONSE_INTERCEPT_HEAT = 0.15`, comment names the heat file).
**Proof:** `difficultyDirector.js:96-97` and `encounterDirector.js:5687-5690` are byte-equivalent to
`heat.js:985-988`; both files already import from `heat.js` (`encounterDirector.js:171` imports
`heatLevelFor`), so the import edge exists and no cycle is introduced. `heat.js` is the sole heat
writer and its threshold is the single semantic gate.
**Scale:** 7 non-heat sites; player-visible. If the gate moves, the HUD temperature tile can say
“wanted” at a value the law ignores (or the reverse), the difficulty director can ease
damage for a player who is actually wanted, and the encounter director can suppress bounty
content while patrols hunt. This is a contradiction the player sees, not a micro-optimization.
**Convergence:** replace all seven with `isPlayerWanted(state)` (or `THRESHOLD` where a scalar is
needed). Delete `difficultyDirector.wantedPlayer` and `encounterDirector.isWanted`; they are
one-line wrappers. UI imports of `systems/heat.js` already exist, so no new dependency layer.
**Risk:** low. `ui/hud.js` may want a hysteresis band; if so, add a named read (`wantedBandFor`) in
`heat.js` rather than a private literal.
**Guard:** test each consumer at `0.149` and `0.151` and assert agreement with
`isPlayerWanted`; grep ratchet `>= 0\.15` in `src/ui|src/systems` → 0 (allow comments).

### F4 — `[1, extends S1]` Surrender window re-scans every living actor at 10 Hz while wanted in a custody tier
**Where:** `lawSecurity.js:7001-7011` — `_updatePlayerSurrender` calls `lawfulSurrenderWindow(state)`
whenever no hold exists and the player is docked/undocked in flight (the common “wanted, not yet
surrendered” state). `:9105-9127` — the window calls `lawfulResponderInCone`, which runs
`forEachLivingWorldActor` over every ship/drone/station/wreck until one lawful hull passes the
scan-cone test.
**Proof:** `lawSecurity.js` runs at `[6,4]` = 10 Hz (`authoritativeSystemManifest.js:570`). The
scan has no latch: the function is called every tick, and the only early-outs are the wanted tier
and player position. Every nearby patrol is already stamped by `_updateHeatChallengeWatch`
(`:5718-5780`) with `patrolId`, generation and standoff; that stamp is the same “lawful responder in
range” fact.
**Scale:** 10 × living actors/s while the player is in NETS/IMPOUND (≈50-200 actors → 500-2,000
predicate passes/s, plus iterator allocation from `forEachLivingWorldActor`). Small in absolute
terms but it is the only per-tick full-world walk left in law's flight path.
**Convergence:** read the existing heat-challenge stamp first (`own.heatChallenges`); only when the
stamp is absent/out of range fall back to a scan on the existing 0.5 s watch cadence
(`LAW_HEAT_CHALLENGE_WATCH_TICKS = 30`). Cache the responder id+generation on the surrender record
and revalidate it each tick with `incidentOccupant` (already the pattern at `:7060-7062`).
**Risk:** low; the verb is a read and the surrender test already covers cone changes.
**Guard:** test “wanted at NETS, patrol flies into cone, surrender opens within one watch tick” and
“patrol leaves, window closes”; assert no scan when a live stamp exists.

### F5 — `[5/4]` `onboarding.js` (6,122 lines) is a sim-clock system that owns a DOM panel, tutorial pacing, props, trade hints and story nav
**Where:** `onboarding.js:1-17` header: “it builds its own DOM (an objective tracker panel + a
dismissible intro card) and drives progress off real gameplay events”; imports UI modules at `:29-38`
(`hudAttention`, `bindings`, `attentionGlass`, `firstHourFelt`, `hudBrackets`, …); DOM construction
at `:5897-6060`; update at `:2735` runs the 5 Hz tutorial/pacing pass. Manifest:
`authoritativeSystemManifest.js:439` puts `onboarding` on the CALENDAR clock, and it has no
`SYSTEM_CAPABILITIES` entry (`:282-337`), so it defaults to `nodeSafe:true, phase:'sim'` and is
worker-lane eligible.
**Proof:** the header itself names the four responsibilities; `_syncModalAccessibility` reads
`document.body` in the update (`:2717-2720`) behind a `typeof document` guard, i.e. the sim step is
written to no-op in one host and do work in another. The repo already has the pattern for this:
`massSeedHud`/`survivalHud`/`planetHud` are `domGuarded:true` HUD capabilities, and `onboarding`
is the only 6k-line tutorial owner outside it.
**Scale:** 6,122 lines with one object; every tutorial, first-hour pacing, power-situation, trade,
story-nav and DOM change serializes through it. The DOM half is dead code in the worker and a
second UI owner on the main lane. This is context cost and a host-dependence trap, not a measured
frame cost.
**Convergence:** mechanical seam split: move the DOM panel methods (`:5897-6060`) and the
accessibility mirror (`:2712-2727`) to `src/ui/onboardingPanel.js` as a read model of
`state.onboarding`; `onboarding.js` keeps the pacing/props and emits the same state. Then declare
the system's capability honestly (`domGuarded` if main-lane) or drop the DOM imports from the sim
module. No behavior rewrite.
**Risk:** medium (visible tutorial panel). Validate with `ui-bench` onboarding shot plus the
existing onboarding tests.
**Guard:** `check:src-imports`/layer test that a `phase:'sim'` system does not import `src/ui`
DOM builders; one screenshot of the tracker before/after.

### F6 — `[6, extends W7]` Five more `*ForBench` quiet-latch setters ship in this area
**Where:** `world.js:660-666` (`setAsteroidFieldInteractStillQuietForBench`/get, read at `:6359` on
the 60 Hz world tick), `lawSecurity.js:124-150` (sanctuary + customs-cone latches, read at
`:663,666`), `factionPresence.js:62-68` (read at `:573,601`), `difficultyDirector.js:32-38` (read at
`:376,434`). All five pairs are imported by tests (`test/asteroid-field-interact-still-quiet-latch`,
`test/sanctuary-empty-quiet-latch`, `test/customs-cones-empty-quiet-latch`,
`test/faction-presence-quiet-latch`, `test/difficulty-director-quiet-latch`).
**Proof:** these are the same module-level mutable flag pattern W7 measured: production default
`true`, a test-only setter flips it, one branch per hot path. W7's named subset (bombs,
aiEncounter, shadowCasterPolicy, presentationQueries) does not include these five.
**Scale:** five A/B modes in four shipped systems; the world one changes the 60 Hz asteroid-field
interact pass, the law ones change two 10 Hz passes. Each is a second behavior the sim must be
reasoned about, and any leak from a test import silently changes shipping behavior.
**Convergence:** per W7: rewrite each test to drive the real latch input (parked/empty/steady
state) and delete the setter; where the A/B proof is still wanted, gate it on `__SPACEFACE_DEV__`
and strip at build. Do not add new flags.
**Risk:** low; tests must be rewritten, behavior is unchanged while the flag stays true.
**Guard:** `ForBench` export ratchet (W7's baseline only shrinks); run each rewritten test.

### F7 — `[5/4]` `lawSecurity._rcChaseEnabled` is a constant-true guard around 10 hot paths
**Where:** `lawSecurity.js:305-313`: `this._rcChaseEnabled = typeof normalizeWitnessReports ===
'function' && [eight method names].every(m => typeof this[m] === 'function')`. All eight methods are
defined in the same object literal and `normalizeWitnessReports` is a hoisted function declaration
in the same file (`:8937`), so the expression is always true. Consumers: `:362,367,374,420,483,601,606,
651,658,3419` (10 branches).
**Proof:** `normalizeWitnessReports` is declared in this file, so `typeof` cannot be anything but
`'function'`; the `every` list names methods that are all present (`_syncWantedSweep` etc.). The
comment says it is an “atomic extension” guard against a partial call-site landing — that landing is
complete at HEAD.
**Scale:** 9 branches, all always taken; one field on the system and one boot-time `every`. Small
runtime, but it hides the real ownership (witness reports are unconditionally live) and implies a
fallback path that does not exist.
**Convergence:** delete `_rcChaseEnabled` and the ten conditional wrappers; call the methods
directly. If a future partial feature needs a switch, it should be a manifest capability, not a
private typeof probe.
**Risk:** low; pure boolean. Confirm no downstream host imports a reduced lawSecurity object.
**Guard:** existing witness-report/wanted-sweep tests; grep ratchet `_rcChaseEnabled` → 0.

### F8 — `[3, extends W10]` `economy.js` carries a fourth market-role classifier
**Where:** `economy.js:680-686` `function roleFor(def, stationType)`; caller `:2281`
(`applyStationIndustry` book pricing). W10 found identical bodies in
`economy/marketModel.js:562` (authority), `ui/market/tradeLogic.js:221`,
`ui/navigation/cargoDeck.js:69`.
**Proof:** the economy body is the same three tests:
`(def.producedBy || []).includes(stationType) → 'produce'`,
`(def.consumedBy || []).includes(stationType) → 'consume'`, else `'none'`. `marketModel.roleFor`
is exported and already imported by `economy.js`'s sibling paths.
**Scale:** every station-industry line (smelt/craft stock and price) is classified by this copy;
a drift makes the industry book produce a commodity the market model tags `consume`, a visible
supply inversion. One extra copy beyond W10's three.
**Convergence:** `import { roleFor } from '../economy/marketModel.js'` and delete the local; W10
moves the two UI copies to the same authority. No new module.
**Risk:** low; identical today. `economy.js` already imports from `economy/` (marketModel's
neighbours), so no cycle.
**Guard:** W10's table test extended to the economy caller; grep `function roleFor` → one
definition.

### F9 — `[2/6]` Test-only export in a shipped module: `encounterComposer.castAnswer`
**Where:** `encounterComposer.js:97-101` `export function castAnswer(plan)`. Shipped importer
`data/swarmCourseCast.js:64` imports `composeEncounter` only; `castAnswer` is not called inside the
module. Its sole consumer is `test/encounter-composer.test.mjs:6,50`, which asserts it returns a
non-empty string for round 8.
**Proof:** `git grep castAnswer` gives the declaration, that one test line, and unrelated UI
*property* names (`ui/swarmHudLayer.js:425`, `ui/survivalHud.js:1139` read an authored
`cast.answer` string, not this function). The player-facing “best answer” is authored data
(`data/swarmCourseCast.js:422` and per-round `answer` fields), so this function computes a
second answer that no shipped surface displays. `describeCast` at `:89` *is* used internally at
`:80`; only its `export` is unnecessary.
**Scale:** 4 lines + export; small, but it is the “test-only production code” class: a second
answer oracle exists only to keep one test green, and it can drift from the authored answers the
HUD actually shows.
**Convergence:** move `castAnswer` into the test file if the assertion is still wanted, or delete it
and the assertion; change `export function describeCast` to `function describeCast`. Do not touch
`ENCOUNTER_FORMATIONS` (used at `:56` and by callers).
**Risk:** none; test-only.
**Guard:** `ForBench`/test-seam ratchet extended to `*ForTest`-style helpers exported from
`src/systems`; the composer test keeps `composeEncounter` + `describeCast` coverage.

---

## Convergence shortlist (this area)

1. **Station index one-sourced** — `STATION_BY_ID` / `STATION_SECTOR_BY_ID` in
   `data/sectors.js:1552-1562`; move 16 private maps over, starting with the identical
   `STATION_SECTOR` maps. (F1)
2. **WANTED gate one-sourced** — `heat.js:985-988,1014`; replace 7 literals/wrappers with
   `isPlayerWanted`/`THRESHOLD`. (F3)
3. **Day length one-sourced** — `CAL_DAY_S` in `data/worldCalendar.js:19`; replace 12 systems
   constants. (F2)
4. **ForBench quiet latches deleted** — five pairs in world/law/factionPresence/difficulty; rewrite
   their tests to real inputs. (F6)
5. **Onboarding panel split** — move the DOM half to `ui/onboardingPanel.js`, keep pacing in
   `systems/onboarding.js`; then declare the host capability. (F5)

Runner-up: delete `_rcChaseEnabled` (F7) and `castAnswer` (F9); both are one-commit cleanups.

## Already queued / known — not re-proposed

- `signatureAdapters.js` has zero `src` importers and `world.js:3099 _despawnSectorEntities` is
  called only by source-text tests; both are named in `plans/first-hour/catalog/built-but-off.md`
  row 24 (DELETE, ~6,600 lines incl. out-of-area files). Note in that job: `signatureAdapters.js`
  has a live-looking comment reference in `siteSignatureModel.js:10` but no import — do not let the
  grep hit scare the delete.
- `producedAtStation` duplicate (`economy.js:571`, `marketModel.js:694`) — first audit E3 already
  says delete it; F8 is the neighboring classifier.
- `heat:add` no consumer — W1.
- Faction dormant `.some()` walks — W16 / `F-FACTIONS-DORMANCY`.
- `ForBench` family — W7; F6 extends the list with five pairs.

## Suspicions (unproven)

1. **`factions.js` module singleton `_state`** (`:284-287`, set in `init`) backs the exported pure
   helpers `dockAccess`, `missionAvailable`, `bribeCost` (`:1140-1183`). Two states in one process
   (lab runner, two registries) share the last-initialized one. I did not find a caller that passes
   a different state; verify the testing harness before trusting multi-state tests.
2. **`world.js` station→sector map ignores `state.content.sectors`** (`:453-456`), while
   `missionShared.js:89-104` and `stationServices.js:63-77` prefer the runtime registry
   (`borrowedSun.js:418-427` writes one). The adjacency check at `world.js:5864-5866` can use the
   authored mapping after a runtime sector projection. Impact unmeasured; likely zero because the
   projection only changes sun state, but the asymmetry is real.
3. **`onboarding` host lane.** The manifest gives it the CALENDAR sim clock and no `domGuarded`
   capability; the DOM work is `typeof document`-guarded. I could not confirm (no boot) whether
   production actually runs its update in the worker or on main; the answer changes whether the
   DOM half is dead code or a second screen owner.
4. **`factionPresence` awake scans.** `_updateFulfillmentRoutes` (`:1627-1667`) iterates all
   `shipLike` and allocates a new `ai.activity` object per route member every awake tick;
   `_boundPitbornConcordIsGone` (`:1195-1208`) iterates all `shipLike` to detect a dead
   retaliation target that `_onCombatKill` (`:1040`) already observes. Both are CALENDAR 2 Hz, so
   cost is small; I did not measure whether the latch ever holds in a presence sector (it does not
   while a fixed route is live). A mutation-in-place + event-driven rebind would remove the
   allocation, but this is below the audit's evidence bar.
5. **`world._retryDeferredCriticalRecords`** (`:7046-7080`) builds `liveRecordEntityIndex`,
   `farActorRecordIdSet` and `restoreEnvelopeRecordIds` and spreads the deferred Map
   (`[...deferred]`) every 15-tick retry, before knowing whether any record is retryable. Only with
   a live spawn-cap deferral; rare.
6. **`missions._trackedOrFirstActiveMission`** (`:2573-2583`) allocates a filtered active array on
   every 0.75 s nav refresh. Tiny; noted for completeness.
7. **`economy.stationInfo` vs `missionShared.stationInfoFor`** shape/precedence differences
   (`economy.js:543-556` vs `missionShared.js:89-115`): both prefer `content.sectors`, but field
   sets differ. Part of F1; I did not trace whether any UI compares the two.

## Clean bills

- **`spawnBudget.js`** — one authority for the ship cap; `update()` is intentionally inert; request/
  bind/release are event-driven, generation-checked, and never per-tick.
- **`worldClock.js`** — transition-latched announcements; only one compare per update; the
  station-name/type scans are the F1 family (2 Hz, docked only).
- **`heat.js`** — single writer, expiry/zone/escape gates, no per-tick scan; W1's `heat:add` is the
  only open issue and is outside this file's ownership.
- **`factions.js`** — single rep writer, bounded receipt rings, day-gated power recompute; the
  `_state` singleton is the only suspicion.
- **`faction_archive.js`** — stride-3 gated, `queryTagged` census with a walk fallback proven
  equivalent in the file's own comment; entityList walks only on spawn/despawn events.
- **`encounterDirector.js`** — explicit 1 Hz accumulator with a first-beat release; all per-live
  walks are ledger-bounded; no per-frame DOM or allocation found.
- **`heistFacilities.js`** — schedule cues fire on threshold crossings, not per frame; entityList
  walks are launch/settle events.
- **`stationContactLoadBoundary.js`** — save-boundary only, bounded caps, no tick.
- **`economyCycles.js`** — compatibility shim over `economy/marketModel.js`; no state, no tick;
  every export has a UI/test caller.
- **`missions.js` update path** — `_anyTickCondition` is the cheapest possible early-out before the
  per-tick predicate slot; active missions are a small list; nav work is 0.75 s gated.
- **`traffic.js`** — 10 Hz cadence, scratch maps reused per update, `_sectorStations` serves the
  `dockStations` lane; the plant/freighter substeps are each owner-scoped.
- **`lawSecurity.js` update path** — incident poll 15 ticks, ambient scan 30 ticks, cones stride 3,
  sanctuary stride 2, scratch key arrays; F4/F6/F7 are the only leftovers.
- **`world.js` update path** — every heavy pass has a tick gate (residency 2, records 60, field
  regrowth 300, ambient refill 300) or a quiet latch (asteroid interact, far actors); the floating
  origin path is allocation-free.
- **`onboarding.js` sim half** — 5 Hz self-accumulator; the try/catch is a genuine loop guard, not
  flow control; F5 is the layer/DOM split, not the pacing cost.
