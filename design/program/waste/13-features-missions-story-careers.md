# features / missions / story / careers / balance / contracts waste audit — 2026-12-08

**Scope:** `src/features/**` (158 files, 37,251 lines), `src/missions/**` (42, 10,488),
`src/story/**` (33, 8,731), `src/careers/**` (24, 11,716), `src/balance/**` (5, 8,141),
`src/contracts/**` (15, 6,416). 277 JS/MD files, 82,743 lines, at working tree
`8d58fa70af3cc35b376132f6c492210778403a88` (2026-12-08).
**Read first:** root `AGENTS.md`, `src/AGENTS.md` + each folder note, `.devshots/perf-audit-2026-12-07.md`,
`.devshots/waste-audit-2026-12-08.md`, `plans/first-hour/jobs-v2.json` (1004 jobs). Nothing below
re-reports those findings except where explicitly marked **extends** (the referenced finding keeps
its number and ownership).
**Method:** every file's header, exports and top-level declarations parsed; the executable seams below
read line-by-line (all feature `update()` methods, every persistence/save seam, every mission/career
driver, every contract validator); cross-file caller trace with `git grep`/Grep; export census over
`src` + `test` + `scripts` + `tools` (identifier occurrence, docs inside `src` included, so counts are
conservative). No build, no boot, no runtime measurement. **I changed nothing except this report.**

## 1. Coverage ledger

C1 runtime · C2 dead · C3 competing · C4 fragile · C5 context · C6 shouldn't · C7 save/load.
**C** clean · **F** finding · **Q** already queued/reported (not re-proposed) · **—** no surface.

| Area | Surface read | C1 | C2 | C3 | C4 | C5 | C6 | C7 |
|---|---|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| `features/` runtimes (13 dirs, 158 files) | full reads: breakwaterSpur, cinderglassJob, counterweightCircuit, convoyRaid, towjaw runtimes + their read/save/physical seams; derelictExpedition, industrialDisasters, kineticCatalysts, rigWorkshop, salvageOutfits, salvageTender, shipbreakingYard, stormChase update/publish/physics seams; definitions/presentation/catalogs scanned | F | F | F | F | Q | F | F |
| `features/*` root (2) | proExperienceSystems, proExperiencesBrowser | C | C | C | C | Q | — | C |
| `missions/` (42) | heist runtime/arbiter, tenderHaul, cinderRoute, worksContract, racing*, adventureSpeed*, scenes, attention | F | C | C | C | C | — | — |
| `story/` (33) | storyFacts, storyLedger, mechanicVoice, storySpine, campaignTransitions/Data/Receipts, endings, beatStandard/factionRegisters headers | C | F | Q | C | Q | Q | C |
| `careers/ladders` (10) | ladderShared in full, ladderSchema, three defs + FSMs via exports/transitions | C | Q | Q | C | Q | — | C |
| `careers/origins` (11) | careerOrigins serialize/read paths, hauler/hunter/prospector save schemas, offers | C | Q | Q | C | C | — | F |
| `balance/` (5) | all four route files' helper bodies + call graph; AGENTS | — | Q | F | — | C | Q | — |
| `contracts/` (15) | all validator seams: evidenceSchemas, scenarioSchemas, renderPackage, simScenarioSchema, motionBank, asset validation, contentFactory | — | F | F | — | C | — | — |

"Scanned" = header, exports, literal/scan tails and all `update`/`serialize`/`save` call sites checked;
copy tables and authored data were value-scanned, not line-read. Full reads: every file named in a
finding plus `ladderShared.js`, `storyFacts.js`, `endingDefs.js`, `cinderglassJob/runtime.js`,
`counterweightCircuit/runtime.js`, `convoyRaid/runtime.js`, `towjaw/runtime.js`,
`breakwaterSpur/runtime.js`, `salvageTender/runtime.js`, `salvageOutfits/index.js`,
`derelictExpedition/runtime.js`.

## 2. Ranked findings

Ordered by (player-felt benefit × confidence) ÷ (risk + migration size). F1–F2 are runtime, F3–F7 are
structural, F8+ are cleanup/save/context.

### F1 — Towjaw builds its full observation tree twice every tick; the second copy is thrown away
**Class 1. Player-felt during the TOWJAW encounter.**

`src/features/towjaw/runtime.js`:
- `world()` (`:211-220`) observes the boss, 3 mechanisms, the player and every scrap body.
- `step()` (`:462-478`) already returns `state: getView()`, and `getView()` (`:222-229`) calls `world()`.
- `createTowjawSystem().update()` (`:617-629`) ignores that returned state and then does
  `state.towjawView = ACTIVE.get(state)?.getView() || null` at `:628` — a **second** full build.

**Proof/scale.** Each `observe()` (`:120-128`) calls `isPinned()` (`:69-94`) and `playerHolds()`
(`:96-118`), and each of those walks `state.combat.attachments.byId` up to 128 rows. With 9 scrap
bodies + boss + 3 mechanisms + player = 14 observes, one `getView()` is up to 14 × 2 × 128 ≈ 3,584
attachment-row checks plus ~14 nested pose objects and 4 arrays; the duplicate doubles it, every
60 Hz tick, for the length of the encounter. `state.towjawView` is a `DOMAIN_MIRROR_KEYS` entry
(`scripts/lib/simReadModel.mjs:1024`, expand 2), so the second build also marks the whole mirrored
tree dirty every tick.

**Convergence.** Assign the step result: `const result = ACTIVE.get(state)?.step(dt);
state.towjawView = result?.state || null;` and delete the second `getView()`. If the main-lane view
still needs a lower rate, gate that publication at 8–10 Hz (the cadence the sibling venues use) and
keep `getView()` for actions.

**Risk:** none to simulation — the two builds are identical today. **Guard:** a runtime test that
counts `getView()` calls per tick (1, not 2) and `node --test test/pro-five-towjaw.test.mjs`.

### F2 — Breakwater Spur rebuilds its HUD status object and writes the mirrored view on every 60 Hz tick
**Class 1, extends E5 (which named derelict/towjaw/kinetic/storm, not breakwater).**

`src/features/breakwaterSpur/runtime.js:254` calls `this._sync(row)` unconditionally at the end of
every in-sector update. `_sync` (`:146-150`) runs `recomputeStage`, `recomputePhase` and
`getBreakwaterSpurStatus(this.state)`, then assigns `state.breakwaterSpurView`
(`src/features/breakwaterSpur/readModel.js:27-73`).

**Proof/scale.** `getBreakwaterSpurStatus` allocates a status object, a `survey` spread, two
`cartridgeStatus` objects, `commission` spread, `stock` + caps spreads, `jobs` + up to three job
objects, `looseLoad`, `hauler`, plus `receipts.slice(-4).map` (4 objects) and
`itinerary.slice(-3).map` (3 objects) — ~18 objects, 2 arrays and 7 row objects per call, 60×/s
(~1,500 objects/s) for as long as the player is in the sector, changed or not. The row already has
`seq` (`project.js:54,189`), and `state.breakwaterSpurView` is a hot mirror root
(`simReadModel.mjs:1018`), so every tick also re-signs and ships the tree.

**Convergence.** Reuse the gate its siblings already use: `cinderglassJob._publish` 0.125 s
(`runtime.js:477`), `counterweightCircuit.publishView` 0.125 s (`:323`), `shipbreakingYard` 0.1 s
(`:693`). Cache `(phase, stage, seq, looseLoad, haulerPhase, receipts.length)` and call `_sync` only
when it changes or 0.125 s elapsed; keep the immediate `_sync` on actions/events.

**Risk:** low; the view feeds HUD/map prompt surfaces, not simulation. **Guard:** a test that 10
unchanged ticks produce one status build; compare the offer/view fields across a seat + handoff.

### F3 — Feature save hooks stack ad hoc wrappers on the save owner, and the queued cleanup job names files that do not exist
**Class 4 / 7. Highest structural risk in scope.**

Live wrappers:
- `src/features/breakwaterSpur/persistence.js:198-223` wraps `save._restoreChunks`.
- `src/features/counterweightCircuit/persistence.js:174-205` wraps `save._restoreChunks`.
- `src/features/salvageTender/saveAdapter.js:28-48` wraps `save._restoreChunks`.
- `src/features/cinderglassJob/persistence.js:62-81` wraps `world.serialize` + `world.deserializeChunked`.
- `shipbreakingYard/save.js` and `rigWorkshop/integration.js` use the step-plan/section seams instead.

Each wrapper hydrates its own row before the base restore emits `save:loaded` (breakwater and
salvageTender adopt before delegating; counterweight hydrates at the inner `pre-loaded` marker).
That happens to hold today because the wrappers are nested in init order. Nothing declares the order;
it is the reverse of system init order from `authoritativeSystemManifest.js:69/195`. `cinderglassJob`
short-circuits further by calling `installCinderglassJobSave(this)` again on **every update tick**
(`runtime.js:82`; already installed in `init` at `:59`), so a per-tick registry/WeakMap touch hides a
lifecycle the system does not trust.

**Plan trap.** `content.sites-save-adapters` lists `src/features/counterweightCircuit/save.js` and
`src/features/cinderglassJob/save.js`; neither file exists. Only `shipbreakingYard/save.js` exists.
A builder following the brief deletes one seam and misses the three real `_restoreChunks` wrappers.

**Convergence.** The F-JOBS manifest already plans `{serialize, restore}` per feature; make restore a
declared ordered hook list (the same `after` discipline `registerSaveSection` already uses for
capture). Move breakwater/counterweight/salvageTender/cinderglass onto it in one change and delete the
wrappers. Remove the per-tick install now. Update the job's file list.

**Risk:** high if wrappers are removed in a different order than they were added; the parity test is
`test/save-envelope-fidelity.test.mjs` + each feature's save round-trip. **Guard:** a save/load test
that starts each feature in a different registry order and asserts identical sections + rebinds.

### F4 — 43 new dead exports in these folders, including three whole functions that duplicate live code
**Class 2 / 3. Extends W6 (which named hunterOriginData and rigWorkshop) and W21.**

Export census (`src`+`test`+`scripts`+`tools`, declaration-only, docs inside `src` counted as usage,
so this is conservative). New, outside jobs (16 functions + 27 constants):

| File | Dead symbol(s) | Note |
|---|---|---|
| `features/breakwaterSpur/definition.js:7,23` | `BREAKWATER_FEATURE_ID`, `BREAKWATER_SITE_RADIUS` | system name is a literal in runtime |
| `features/breakwaterSpur/readModel.js:86` | `breakwaterDistanceTo` | view/status is the live read |
| `features/breakwaterSpur/definition.js:218` | `breakwaterEntityIdentity` | `worldRecordId` used directly |
| `features/cinderglassJob/definition.js:8,23-25,95,97` | six names/ids | literals used in combatDefs/render |
| `features/cinderglassJob/negotiation.js:27` | `cinderglassJobQuote` | prompt builds the quote inline |
| `features/cinderglassJob/runtime.js:514` | `createCinderglassJobSystemFactory` | registry uses `createCinderglassJobSystem` |
| `features/convoyRaid/runtime.js:614` | `SWITCHBACK_LIMITS` | limits used internally |
| `features/convoyRaid/route.js:130` | `crossesExtractionFork` | **duplicate of live `controller.crossedFork`** |
| `features/convoyRaid/train.js:356` | `planRecoveryTow` | **duplicate of inline `runtime._stepRecovery`** |
| `features/counterweightCircuit/readModel.js:45` | `counterweightVenueAnchor` | physical anchor used |
| `features/counterweightCircuit/ghost.js:96` | `ghostSampleAt` | `ghostPoseAt` is live |
| `features/counterweightCircuit/scoring.js:134` | `nextSkillFor` | scoring uses `medalAtMost` |
| `features/derelictExpedition/layout.js:16,341` | `EXPEDITION_VARIANT_IDS`, `expeditionTouchesProtectedLane` | layout validation uses the generator |
| `features/kineticCatalysts/catalog.js:12,98` | `CATALYST_IDS`, `CATALYST_CATALOG` | `KINETIC_CATALYSTS` imported |
| `features/rigWorkshop/parts.js:30` | `RIG_PARTS` | `PART_LIST` used internally |
| `features/salvageOutfits/catalog.js:3-4`, `integration.js:13` | 3 schema/owner/integration consts | string literals used |
| `features/industrialDisasters/saveAdapter.js:28` | `industrialDisastersSaveAdapter` | object never consumed |
| `features/stormChase/catalog.js:131` | `stormPattern` | `STORM_PATTERN_BY_ID` used |
| `features/stormChase/controller.js:154` | `stormForecastTrail` | "HUD/planners" comment, no caller |
| `features/stormChase/forces.js:177` | `sampleStormBodyIntents` | "for tests/adapters" comment, no caller |
| `story/storyLedger.js:664`, `story/mechanicVoice.js:226` | `leftoverLedgerFor`, `leftoverMechanicFor` | identical wrappers; `…Card` is the live API |
| `story/beatStandard.js:73`, `story/endings/continuationAccess.js:14` | 2 constants | values duplicated at use sites |
| `careers/origins/careerOrigins.js:1319`, `haulerOriginSchema.js:14-15`, `haulerOriginData.js:179`, `prospectorOriginDefs.js:46` | 6 constants | save keys/ids written as literals |
| `careers/ladders/ladderShared.js:183` | `drawLadderRng` | wrapper around `drawSeeded` |
| `contracts/contentFactory.js:22`, `motionBank.js:18`, `assetReleaseValidation.js:421` | 3 constants/helpers | validators inline the values |

Queued, do not re-propose: `hunterOriginData` 3 + `haulerOriginOffers.stepDefById` +
`haulerLadderDefs.getHaulerStepParams` + `hauler/prospector LadderFsm` 6 (W6, fold-hauler/fold-hunter,
meta.careers-03), `rigWorkshop/integration` 3 (W6, documented in its README),
`balance/missionRewardCrAdapter` (meta.del-balance-01).

**The three that matter beyond cleanup:**
1. `crossesExtractionFork` (11 lines) and `controller.crossedFork` (`controller.js:24-37`) are two
   directed gate sweeps; the live one has the teleport guard. Keep `crossedFork`, delete the other.
2. `planRecoveryTow` (17 lines) and `runtime._stepRecovery` (`:426-442`) compute the same tow
   (`dx/dz → normal → closing → clamp → reciprocal impulse`). The runtime ignores the helper and
   re-derives it. Either call the helper from `_stepRecovery` or delete it; do not keep both.
3. `leftoverLedgerFor` / `leftoverMechanicFor` are byte-shape twins that duplicate each module's
   `…Card` result. Delete both.

**Scale:** 16 dead functions + 27 dead constants; ≈200–250 lines, all zero-caller. **Risk:** low;
two test-only constants were checked. **Guard:** `scripts/check-dead-exports.mjs` with a shrinking
baseline (W6 proposes the scanner); a grep ratchet that `planRecoveryTow`/`crossesExtractionFork`
appear once or not at all.

### F5 — The clone-helper family is 26 private copies in these folders, on save and read paths
**Class 3. Extends W20 (which counted 80 clone definitions globally).**

Private `clone`/`copy`/`plain` definitions:
`breakwaterSpur/persistence.js:189`, `cinderglassJob/persistence.js:5`,
`convoyRaid/runtime.js:18`, `convoyRaid/controller.js:372` (inline JSON round-trip),
`counterweightCircuit/persistence.js:158` (inline), `counterweightCircuit/physical.js:29`,
`counterweightCircuit/runtime.js:34`, `derelictExpedition/runtime.js:24`,
`industrialDisasters/runtime.js:15`, `kineticCatalysts/kernel.js:524` (inline serialize),
`rigWorkshop/jobs.js:29`, `rigWorkshop/persistence.js:9`, `rigWorkshop/runtime.js:18`,
`salvageOutfits/persistence.js:4`, `salvageTender/physical.js:33`,
`shipbreakingYard/model.js:13`, `shipbreakingYard/physics.js:13` (structuredClone),
`towjaw/controller.js:8`, `towjaw/runtime.js:21`, `missions/cinderRoute.js:15`,
`careers/ladders/ladderShared.js:138` (`clonePlain`), `careers/origins/hunterOriginSave.js:17`
(`clonePlain`, identical body), `careers/origins/haulerOriginSchema.js:161`,
`careers/origins/prospectorOriginState.js:252`, `contracts/simScenarioSchema.js:1154`,
`story/endings/value.js:18`.

Three semantics are mixed (`JSON`, `structuredClone`, null-guarded), which is exactly where a save
shape drifts. `ladderShared.clonePlain` is the cleanest existing body (`null` passthrough + JSON);
`endings/value.js` is the only one exported as a module helper.

**Convergence.** W20's proposed `src/core/plain.js` (`clonePlain`, `freeze`, `stableStringify`,
`hash`) takes all of them; keep `structuredClone` only where the value can carry Maps/Sets (none of
these clones do). Mechanical migration: import, delete private definition, run the feature's save
round-trip.

**Risk:** low; all are plain JSON data today. **Guard:** W20's clone ratchet (baseline 80, only
shrinks) plus one save round-trip per feature. **Bonus:** `derelictExpedition` also repeats
`finite` ×3, `distance` ×4, `clamp` ×3 and `clonePoint` ×2 across its five modules; fold them into the
same pass.

### F6 — Two contract validators carry the same 8-helper validation kit; `isPlainObject` exists five times
**Class 3. Contracts are the schema authority for generated content, so drift is content-shaped.**

`src/contracts/evidenceSchemas.js:512-603` and `src/contracts/scenarioSchemas.js:478-565` each define
`validateKnownKeys`, `requireString`, `requireInteger`, `requireNumber`, `validateStringArray`,
`makeIssue`, `addIssue`, `normalizePath`, `isPlainObject` — eight bodies are identical after
formatting; `validateStringArray` differs only by whether uniqueness is inline or a separate helper.
`isPlainObject` also appears in `combatLabSetupSchema.js:33`, `contentFactory.js:49`,
`renderPackage.js:637` (a stricter prototype check), and `simScenarioSchema` uses inline tests.

**Proof.** Exact-body comparison at the cited ranges; both files return the same
`{schema, ok, issueCount, issues}` envelope and both `addIssue` produce `{file, path, rule, message}`.
**Scale:** ~120 duplicated lines; every new scenario/evidence rule is written twice today, and a
rule fix (e.g. `normalizePath` on Windows) must land twice.

**Convergence.** `src/contracts/schemaKit.js`: `makeIssue/addIssue/normalizePath/isPlainObject/
validateKnownKeys/require*`; keep the domain-specific `validateAlpha*`, `validateScenario*` and the
result envelope in each file. `renderPackage` keeps its stricter `isPlainObject` locally or the kit
takes an option.

**Risk:** low; pure functions. **Guard:** the existing `node --test test/scenario-schema*.test.mjs`,
`test/evidence-*.test.mjs`, plus a table test that both validators report the same issue for one
unknown key/one bad type.

### F7 — The four `balance/` harnesses are one ~20-helper library copied four times
**Class 3. The `meta.del-balance-01` job moves the files; this says what the move must also do.**

Identical/near-identical helpers in `careerCohorts.js`, `courierPublicRoute.js`,
`hunterPublicRoute.js`, `prospectorPublicRoute.js`: `blockNondeterminism`/`restoreNondeterminism`,
`withDateAllowed`, `round`/`round1`/`round2`/`clamp`, `sectorDistanceWu`, `travelTimeS`,
`stationTravelTimeS`, `highSecGateToll`, `routeTollAmount`, `emptyBudget`, `emptyCosts`,
`playerEntity`, `advanceTime`, `tryChargeToll`, `tryTravel`, `findBoardOffer`, `acceptBoardOffer`,
`captureSaveSlice`, `saveRoundTrip`, `markAuthority`, `finalize`, `markBottleneck`.
`sectorDistanceWu` is byte-identical in all four (verified at `careerCohorts:149` vs
`courier:139`); the others differ only by career-specific branches.

**Proof.** Function lists and side-by-side reads at the cited line ranges; all four import the same
`SECTOR_BY_ID`, `MISSION_TUNING` and `planGateScene`.
**Scale:** 8,141 lines; ~1,500 of them are the shared helper set repeated. The job already says these
files have no `src` importer and should move to `scripts/balance/`; moving four copies only relocates
the duplication.

**Convergence.** As part of `meta.del-balance-01`, extract `scripts/balance/lib/routeHarness.mjs`
with the shared helpers and make the four route files data/career-specific. Keep
`missionRewardCrAdapter` there (it is dead; delete it or use it), not in `src`.

**Risk:** low (harness only). **Guard:** the five existing m3 tests + the three check scripts listed
by the job, run from the new path; `node --check` on each.

### F8 — `getCareerProgress` projects all three careers and deep-clones their origins, then returns one; the caller asks once per career
**Class 1/7. Screen-side, but on every ladder refresh.**

`src/careers/origins/careerOrigins.js:411-426` builds `views.hauler` (full
`JSON.parse(JSON.stringify(ensureHaulerOriginState(state)))`), `views.hunter` (presentation +
route clone) and `views.prospector` (snapshot + route clone), then
`return careerId ? (views[careerId] || null) : views`. `src/ui/careerLadderView.js:230-237` calls
`sys.getProgress(def.careerId)` once per ladder card, so one screen build asks three times and
each call projects all three careers: nine full projections per build. The lane facade has already
cloned the whole `state.careers` tree at `src/runtime/laneSystemFacades.js:446-455` before this runs.

**Proof/scale.** Each call clones the hauler origin row (deep), the hunter route, the prospector
route and runs `prospectorProgressSnapshot`; the screen asks for one career. On a ladder screen
refresh: 9 deep projections instead of 3 (or 1 each), plus the outer careers clone. Not per-frame,
but it is the heaviest read on the career screen.

**Convergence.** Build only the requested branch:
`if (careerId === 'hauler') return {...}; if (careerId === 'hunter') ...;` and keep the all-careers
form for the offer bundle. Better: move `getCareerProgress` onto the mirrored leaf projection that
`careerLadderView.pureProgress` already has (`:243-263`) and delete the clone path.

**Risk:** low; values must stay byte-equal for the screen. **Guard:** the career-ladder UI bench
shot plus a test comparing the single-career and all-career shapes.

### F9 — Cinderglass save normalization JSON-round-trips 39 scalars, and installs its save adapter every tick
**Class 7 / 1. Save-gated cost plus a lifecycle smell.**

`src/features/cinderglassJob/persistence.js:6-20` lists 39 `SCALARS`; `serialize` (`:17`) and
`normalize` (`:47`) run `clone(st[key])` for each, so a save+load does ~78 `JSON.parse(JSON.stringify)`
calls on numbers/booleans/null. Only `depositReceipt`, `custodyReceipt`, `settlement`,
`pendingReceive`, `beaconFix`, `hardwareObservation`, `lawReceipt` and `effectsApplied` can be
structured. Separately, `runtime.js:82` calls `installCinderglassJobSave(this)` on every update tick;
it was already installed in `init` (`:59`) and the function only does a registry lookup + WeakMap get.

**Convergence.** Assign primitives directly (`out[key] = st[key]`), clone only the structured keys;
delete the per-tick install (or move it to `newGame`/`deserialize`, where the world owner can change).

**Risk:** low; the validator still bounds the structured fields. **Guard:**
`test/pro-five-cinderglassJob.test.mjs` + a save round-trip asserting the 39 scalar values.

### F10 — Salvage Outfits rebuilds a snapshot object for every body and crew every tick
**Class 1. Moderate; live only while a salvage meeting is present.**

`src/features/salvageOutfits/index.js:192-223` calls `_materialize(m)` and `_capture(m)` for each
present meeting every tick. `_capture` (`:153-183`) calls `physical.capture(e)` per body
(`physical.js:273-279`: a fresh `pos`, `vel`, `pool` object + `constrainPool`), then
`Object.fromEntries(Object.keys(piece(b.id).pool).map(...))` per body, and
`const {pool, ...pose} = capture(e)` per crew. Three bodies + two crews ≈ 15–20 objects and two
arrays per meeting per tick (≤ 2 meetings). The data is the authority sync, so it must run, but it
does not need a fresh object graph when pose/hull/pool did not change.

**Convergence.** Write scalars into the existing `m.bodies[b.id]` row (as `shipbreakingYard` does in
`_capture`), reuse a module scratch pool object, and only rebuild `data.authoredSalvagePool` when a
unit was actually removed. No cadence change, so physical fidelity is preserved.

**Risk:** low; `_capture` is a read of native state. **Guard:** `test/pro-experiences-salvageOutfits.test.mjs`
plus a test that a second capture with no change produces no new object identities.

### F11 — Counterweight `observe()` mints 40–60 objects per tick during an attempt
**Class 1. Bounded to a course attempt.**

`src/features/counterweightCircuit/physical.js:311-375` builds a fresh `obs` tree each tick:
`bodies` with per-body `{pos, prevPos, vel}` objects, `gates` spreads, `receivers` objects from
`observeReceiver` (`:390-420+`), `lines` array, plus `pendingReleases`/`pendingImpacts` spliced arrays.
`advanceAttempt` consumes it once; `publishView` (8 Hz) reuses `latestObservation` only when
`observation.simTime === state.simTime`. With 4–8 cohort bodies this is ~40–60 objects/tick.

**Convergence.** The repo already has the pattern in `missions/racingSectorHazards.js:115-161`
(`PHASE_SCRATCH`): retain one observation frame and overwrite its fields/rows per tick; clear arrays
with `length = 0`. The FSM reads the frame synchronously, so a retained frame is safe.

**Risk:** low; no consumer holds the frame across ticks (`latestObservation` is same-tick guarded).
**Guard:** `test/pro-five-counterweightCircuit.test.mjs` plus a test that 10 ticks produce one frame
identity.

### F12 — Shipbreaking Yard's `_observeAll` runs the full physics sync for all three jobs every tick
**Class 1. Lower value than F10/F11, listed for completeness.**

`src/features/shipbreakingYard/runtime.js:673-698` calls `_observeAll()` every tick;
`_observeAll` (`:582-615`) runs `physics.syncJob(job)` for every non-terminal job. `syncJob`
(`physics.js:276-308`) loops every module and coupling, calls `lineStatus` per connected coupling
(attachment + telemetry reads), and allocates the `events` array (usually empty). The 10 Hz
`_publish` already rebuilds the read model; the physics observation is the only part that needs 60 Hz.

**Convergence.** Gate the module/coupling hull/tension comparison on the native physics tick (the
adapter already knows it), or split `syncJob` into a cheap hull-loss check every tick and a tension
pass at 10 Hz. Keep `save`/`disconnect` on the full pass.

**Risk:** medium if tension strain cues need 60 Hz; verify the strain cue cadence in the yard test.
**Guard:** the yard's physics checks + a test that a released coupling is still detected on the next
tick.

### F13 — Cinder route recomputes mission navigation every tick while the route is active
**Class 1. Small, but a clean cadence fix.**

`src/systems/missions.js:1129-1134` runs `driveCinderRoute` per active mission per tick;
`driveCinderRoute` (`src/missions/cinderRoute.js:428-445`) calls `_refreshTrackedMissionNav(m)` on
every non-terminal pass. If that mission is tracked, `_refreshTrackedMissionNav`
(`missions.js:2422-2439`) rebuilds `_missionWaypoint` (`:2638+`), which calls `cinderRouteFocus`
(`cinderRoute.js:370`) → `cinderAccounting` (`:224`, filters + Set) and `cinderPlayerTow`
(`:268-290`, attachment scan). `_setNavWaypoint` then compares and usually writes nothing.

**Convergence.** Gate on `(m.params.nextGate, cinderDeliveredMarkerId, cinderOutcome, player tow id)`
or 0.5 s, like `dialogue`/`dione` drivers do. The marker is a heading, not a 60 Hz quantity.

**Risk:** low; the HUD course can lag 0.5 s without changing play. **Guard:** a cinder route test that
the waypoint updates after a marker delivery on the next gate.

### F14 — Feature/mission code writes the shared `story.flags` bag directly
**Class 4. Extends W17; these are the in-scope call sites for its first slice.**

`features/towjaw/runtime.js:313,458,534,539` writes `story.flags.towjawIssued`/`towjawOutcome`;
`missions/dioneTargetPractice.js:222` writes `story.flags.dioneTargetPractice`;
`missions/compostArrivalScene.js:85,131` reads/writes `story.flags.compost_arrival`;
`missions/worksContractRuntime.js:31-36` creates and writes `story.flags.worksContracts`.
`src/story/AGENTS.md` says `storyFacts.js` is the one fact writer and `campaign47a/storySpine.js` the
one spine writer; these six paths are outside both.

**Convergence.** W17's `writeStoryFlag(state,key,value)` owner, with these five producers moved to
intents; keep `towjawOutcome` as a fact for the logbook rather than a bare flag. Do not add a second
fact store (F-FEED-SIM already owns that fold).

**Risk:** medium — save keys must keep loading; a migration maps the old flags. **Guard:** a
key-owner test that records writer stacks under `SF_DEBUG` and fails on two writers for one key.

### F15 — Test and Node-only tooling live in the shipping source tree
**Class 6. 1,616 lines that cannot run in the browser bundle.**

- `src/features/towjaw/controller.test.mjs` (216), `presentation.test.mjs` (278),
  `runtime.test.mjs` (84) — the only `.test.mjs` files under `src/`; they import `node:test` and are
  executed by the towjaw test. Move to `test/pro-five-towjaw-*.test.mjs` (where the sibling venue
  tests already live).
- `src/story/beatStandard.js` (677) and `src/story/factionRegisters.js` (361) import `node:fs` /
  `node:path` and are imported only by `test/` and `scripts/check-*.mjs`. `beatStandard` is already in
  `content.purge-tools-to-scripts`; `factionRegisters` should join it (or move to `scripts/story/`).
  Leaving node-only modules in `src/story` invites a browser import that cannot bundle.

**Convergence.** Move, do not rewrite: the three towjaw tests keep their bodies and update import
paths; the two validators move whole. Update `package.json`/check scripts in the same change.
**Risk:** low. **Guard:** `scripts/check-src-reachability.mjs` expected-tool list; the moved tests run
from `test/`.

### F16 — Queued context and duplicate catalogs (not re-proposed)
**Class 5. Named only so the ledger is complete.**

- 3,628 lines of feature `INTEGRATION.md`/`README.md`/`VALIDATION.md`/`ACCEPTANCE.md`/`handoff/`
  documents — `content.purge-feature-seams` deletes them.
- `story/campaign47a/campaignData.js:433` `ENDINGS` vs `story/endings/endingDefs.js` — the 47-A
  sidecar mirror; `content.story-beat-rows` deletes it. `AGENTS.md` already labels it a descriptor.
- `careers/ladders/*LadderFsm.js` (2,919 lines) duplicate transitions the `ladderShared` engine
  already has — `meta.careers-03` deletes the FSMs; `content.careers-chain-runner` builds the data
  runner.
- `story/storyFacts.js` + `live career` fact rows — `content.facts-api` / `F-FEED-SIM` own the fold.
- `features/*/INTEGRATION.md` also describes the save seams F3 is consolidating; the doc deletion
  and the code consolidation should land in the same wave so the docs cannot describe the old stack.

## 3. Convergence shortlist

1. **Towjaw view once** — assign `step().state` to `state.towjawView`, delete the second `getView`
   (F1). One line; deletes ~3.5k attachment checks/tick.
2. **Breakwater 8 Hz view gate** — the sibling cadence (`cinderglassJob._publish`,
   `counterweightCircuit.publishView`, `shipbreakingYard._nextRead`) applied to `_sync` (F2).
3. **One save-section owner** — F-JOBS manifest `restore` order; move the four wrappers
   (F3); fix the job's stale file list before anyone builds it.
4. **Delete the dead export family** — 43 new names, starting with `planRecoveryTow`,
   `crossesExtractionFork`, `leftover*For`, the six cinderglass ids, the two storm test-only
   helpers and `stormPattern` (F4). Run the scanner as a ratchet.
5. **`core/plain.clonePlain`** — one clone for the 26 sites, keeping `ladderShared.clonePlain` as the
   reference body; fold derelict's local math copies in the same pass (F5).
6. **`contracts/schemaKit.js`** — one validation kit for evidence + scenarios + content factory (F6).
7. **Balance route harness lib** — extract the ~20 shared helpers as part of `meta.del-balance-01`
   (F7), not after it.
8. **Career progress single-branch** — return only the requested career and reuse the mirrored leaf
   projection (F8).
9. **Cinderglass scalar assignment + one install** — delete 78 JSON round-trips and the per-tick
   adapter call (F9).
10. **Scratch observation frames** — counterweight + salvage outfits use retained rows
    (`racingSectorHazards.PHASE_SCRATCH` is the house pattern) (F10/F11).

## 4. Suspicions (unproven; top effort only)

1. **`readOnlyCareerState` may still mutate.** `careerOrigins.js:261-282` calls three
   `migrate*` functions on a shallow copy; if any writes a nested default in place, the "read-only"
   lane facade writes worker-owned state. I did not prove they clone first.
2. **`careerLadderView` refresh frequency.** The 3× `getProgress` fan-out per render is proven; the
   render rate is not. If it is per-frame while the ladder tab is open, F8 is player-felt.
3. **View cadence needs a look.** Both an 8 Hz breakwater ring and a 60 Hz towjaw outline are
   plausible; F1's duplicate build is provably safe to remove, F2's rate cut is not. Look first.
4. **Dead-export census is textual.** A name reached through a dynamic string or facade table would
   be missed. I read the top twelve bodies and found no dynamic use; the long tail is mechanical.
5. **Save-wrapper order and the queued job may already be load-bearing.** All wrappers hydrate before
   delegating today, but a `save:loaded` handler may depend on adoption order; and
   `content.sites-save-adapters` names files that do not exist. Confirm before collapsing/deleting.
6. **`industrialDisastersSaveAdapter` may be a planned entry point.** If the node table is meant to
   consume it, wire it rather than delete it.

## 5. Clean bills

- **Determinism:** no `Math.random`, `Date.now()` or `performance.now` in any of the six folders
  (only comments). Every feature clock reads `state.simTime`/`state.tick`; duplicate-caller guards
  exist at `towjaw:464`, `cinderglassJob:80`, `convoyRaid:333`, `derelict:505`, `salvageTender:154`.
- **Ownership:** features emit intents/receipts for credits, cargo, heat and rep; no
  `state.player.credits` writes in `src/features` (the two direct writes are in the queued balance
  harness). `ladderShared:219-284` rejects direct-write reward keys and `heat:*`.
- **Story facts:** `storyFacts.js` is a single cap-64 writer with dedupe/pruning (`:27-64`); no
  per-tick caller. **Missions heist:** `heistArbiter.js` is pure, receipt-gated and sim-time only.
- **Careers save:** one `CAREER_LADDERS_SCHEMA_VERSION`; per-career normalize/migrate, no fork.
  **Contracts:** tooling-only imports; no gameplay module imports a validator. `renderPackage`
  hashes use one `stableJsonStringify`.
- **Entity access:** `state.entities.get(id)` + generation checks on settled per-tick paths; the
  other `entityList` walks (`_ensureAnchor`, beacon adoption, derelict `_layout`) run once per
  site/record. Only E1's breakwater destination and the 5 s orphan sweep are per-tick.
- **View cadences that are already right:** `counterweightCircuit.publishView` 0.125 s,
  `cinderglassJob._publish` 0.125 s, `shipbreakingYard._publish` 0.1 s,
  `industrialDisasters._publish` 1 s + revision; breakwater is the outlier (F2).

## 6. Certification

**Class 1:** every feature/mission `update()` read; per-tick work identified by caller trace and
allocation count, not by measurement. The T4 boot is still the only way to price it. Two findings
(F1/F2) are provable duplicate/uncapped work; the rest are bounded.

**Class 2:** export census over every file in scope; 43 new dead symbols + 13 queued ones; every
reported function body read. Whole-file dead code was checked by import reachability in the same
grep pass; the only unreferenced modules in scope are the queued tool-only ones.

**Class 3:** named families verified by reading both bodies (route math ×4, contract validators ×2,
clone ×26, gate-crossing ×2, recovery-tow ×2, leftover wrappers ×2). Every convergence names the
existing better body; no "rewrite newer" proposal.

**Class 4:** save-adapter stack, per-tick installer, story-bag writers, cinderglass magic ids and
mission navigation cadence read at the call sites. The order contract is the finding; tick order
itself is guarded by `authoritative-manifest.test`.
**Class 5:** feature docs (3.6k lines), career FSMs (2.9k), campaign ending mirror and balance
harness are the context sinks; three are queued, one (save docs) should land with F3.
**Class 6:** three towjaw tests and two node-only story validators in `src`; no probe state, no
off-by-default switches, no DOM import from a sim-only feature module. **Class 7:** every feature
serializer/restore seam + the careers origin save path read; no migration ladder fork.
**Limits:** no boot, UI bench or save round-trip executed; per-tick counts are object counts, not
milliseconds. Authored tables were value-scanned. The export census counts identifiers, so
reflection would be missed; only files named in findings were line-read in full.