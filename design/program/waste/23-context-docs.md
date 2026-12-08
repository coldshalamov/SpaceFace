# 23 — Context sinks and documentation drift

**From:** the cross-cutting context/docs auditor. **Date:** 2026-12-08.
**Tree read:** working tree at `d14ea468379`; 3,811 `src/**/*.js`, 1,661,720 lines.
**Read first:** `AGENTS.md`, `.devshots/waste-audit-2026-12-08.md` (00b), `plans/first-hour/jobs-v2.json`,
`design/program/waste/README.md`.
**Relationship to 00b:** W12 named eleven large files and the stale `vfx.js` index; W17 counted state-bag
writers; W20 counted duplicate primitives. This report does not re-report those. It measures what W12 did
not — the **function bodies** inside the sinks, 14 more files, and a wider family of stale anchors/indexes
that W12/00b sampled once. It extends W20 with one duplicate family W20 did not name (the plant anchor-lane
cache) and W17 with the documentation claim that a single-writer map exists.

**Method:** `@babel/parser` over every file named below (function node spans, exports), a line/import/comment
scanner over all of `src`, a comment-duplicate scan (trimmed, ≥3 lines), a static event-name census, and
hand reading of every quoted doc/code pair. No boots, no builds, no tests run. The working tree is shared;
`build_map.md` and several scripts are dirty under other agents and were read as text only.

---

## 0. Scoreboard (measured, not estimated)

| Metric | Value | How |
|---|---:|---|
| `src` JS files / lines | 3,811 / 1,661,720 | full read |
| Files >1,500 lines | 188 | line count (matches 00b) |
| Top 25 files | 238,692 lines = **14.4%** of source | sum of §1 |
| Function nodes in those 25 | 12,575 | Babel, includes nested |
| Exports in those 25 | 1,341 | `export` declarations |
| 12 largest function bodies | **48,043 lines = 2.9% of all source** | Babel spans |
| `renderer.js` `init` body | **12,492 lines** (L9415–21906) | Babel span, checked boundaries |
| Functions >100 lines in `renderer.js` | 69 | Babel |
| Files importing ≥8 modules (or re-exporting ≥4) | 389 | import scan |
| `renderer.js` direct imports | 172 | import scan |
| Pure re-export barrels (≥4 re-exports, ≤4 declarations) | 17 | import scan |
| `_anchorRows` copies (plants) | 9 | grep + read |
| Static emitted event names | 2,031 | `.emit('literal')` census |
| …not in `ARCHITECTURE §4.4` | **1,925** | set difference |
| `ARCHITECTURE §6` paths that do not exist | **16** | existence check |
| `ARCHITECTURE §3` live state bags missing | **16** | gameState keys vs doc |
| `SYSTEM_REGISTRY` current init ids missing | **72 of 297** | manifest vs registry table |
| Hand-written `.js:NNN` doc anchors sampled | 8; **1 correct** | read both ends |
| Doc lines carrying a `.js:NNN` anchor | 2,201 | `git grep docs/*.md` |
| Comment lines in `renderer.js` | 7,968 (21%) | leading-comment scan |

Comment quality is not the problem: the repo writes substantive rationale (renderer is 21% comment lines).
The problems are **one function containing a subsystem**, and **anchors that point at the wrong line**.

---

## 1. The worst 25 files (measured)

`fns` = every function node (nested included; a read-cost proxy, not a responsibility count). `exports` =
`export` declarations. “W12” = already named there; the verdict here adds what W12 did not measure.

| # | File | Lines | Fns | Exp | Distinct responsibilities (from header/entry points) | Verdict |
|---:|---|---:|---:|---:|---|---|
| 1 | `src/render/renderer.js` | 37,958 | 1,935 | 91 | renderer/scene/lights; `prepareFrame`/`drawPreparedFrame`; entity-view sync; admission/residency; opening/menu warm; probe mirrors | W12. `init` alone is 12,492 lines (33%); 69 fns >100; 172 imports. Split construction by the existing method seams |
| 2 | `src/render/partsLibrary.js` | 21,084 | 1,298 | 197 | procedural part recipes; authored GLB admission/LOD; static batching; caches; A/B bench harness | W6/W12. 39 fns >100; 105 imports; `composedShipSteps` 498 lines. Keep the data, extract the admission state machine |
| 3 | `src/render/vfx.js` | 18,605 | 794 | 34 | legacy CPU integrators; GPU lean pool; overlay quartet; tether/energy/mining/engine effects; wake registry | W12. 25 fns >100; header lies about call order (§2/C10); `init` 556 lines |
| 4 | `src/ui/galaxyMap.js` | 13,589 | 689 | 94 | three-level chart draw; labels/callouts; input; search/route/legend; probes | W12. `_drawGalaxy` 970, `_drawLocal` 665, `_drawSystem` 628 — three painters in one file |
| 5 | `src/audio/audioSystem.js` | 11,837 | 625 | 167 | director; mix graph; cue lookup; synth voices; music state; engine/rope/tether voices | W12. `init` 979 lines; 167 exports for one system |
| 6 | `src/save/saveSystem.js` | 10,645 | 579 | 16 | envelope; restore/migrate; worker protocol; slot index/cards; autosave; import/export | W11/W12. `_restoreChunks` 737 lines |
| 7 | `src/systems/world.js` | 9,775 | 482 | 9 | sector graph; residency/materialization; jump/fuel; POI scan; route; hazards | W12. 14 fns >100; 73 imports; the largest file with only 9 exports |
| 8 | `src/ui/asteroid/asteroidRenderer3d.js` | 9,614 | 591 | 36 | 3D drill playfield; cells/seams/gas; rover/auger; proof masks; legacy overlay | **New.** `createAsteroidRenderer3d` is 8,097 lines = 84% of the file. `legacyProceduralOverlayBuild` is already catalogued (built-but-off #26) |
| 9 | `src/systems/lawSecurity.js` | 9,356 | 415 | 47 | jurisdiction; incident adjudication; witnesses; patrol response; warrants/impound | **New.** 14 fns >100; `_handleKilledAdjudication` 342 lines; a nine-responsibility file with no seam |
| 10 | `src/render/visualFactory.js` | 8,160 | 688 | 42 | primitive/procedural mesh builders; whole-hull attach; geometry/material caches; disposer | **New.** 16 fns >100; `attachPackagedBody` 405 lines; 86 imports |
| 11 | `src/systems/npcJobsRuntime.js` | 7,765 | 365 | 5 | job runtime; materialization; route service; Ceres/Pallas/Helios special work | **New.** 5 exports for 7.7k lines; `update` 330; the module is a private universe |
| 12 | `src/ui/hud.js` | 7,761 | 422 | 57 | flight instruments; receipts; captions; dock panels; objective arrow; probes | **New.** `createHud` is 5,894 lines = 76%; 12 fns >100; 84 imports |
| 13 | `src/core/sg02DynamicBodyOwner.js` | 7,327 | 362 | 20 | Rapier body ownership; transform sync; orchard native; validation | W12. 13 fns >100; `_createRecord` 302, `_stepFixed` 269 |
| 14 | `src/systems/economy.js` | 6,318 | 361 | 46 | markets/pricing; customs/scan; trade; freight; service; credits | **New.** `handleService` 397, `quote` 201, `execute` 151 — CPU + money + UI text in one system |
| 15 | `src/systems/missions.js` | 6,142 | 353 | 5 | board/FSM; objectives; story beats; authored works/races; waypoints | **New.** 5 exports; 94 imports; `_missionWaypoint` 530 lines |
| 16 | `src/systems/onboarding.js` | 6,123 | 353 | 8 | tutorial chain; hints; control bar; story tracker; its own DOM | **New.** `init` 580; 1,043 comment lines; a screen system registered as a sim system |
| 17 | `src/ui/station/screens/shipworks.js` | 5,981 | 458 | 15 | dock commerce; flight inspect; chooser; sale ring; spatial projection | **New.** `createShipStage` is 5,482 lines = 92% of the file |
| 18 | `src/systems/encounterDirector.js` | 5,960 | 374 | 28 | daily weighted plan; pacing gate; spawns; faction pressure | **New.** `planEncountersDay` 214; a deterministic scheduler plus spawner plus state normalizer |
| 19 | `src/ui/screens/crucible.js` | 5,697 | 386 | 67 | door (hull/seed); run results; celebration; hangar sync | **New.** two `mount` functions, one 2,032 lines |
| 20 | `src/ui/screens/range.js` | 5,147 | 207 | 33 | verb door; canvas instrument; seven rungs; legacy hooks | **New.** `mount` 462, `_buildRung` 336; a screen plus its own simulation |
| 21 | `src/systems/tetherGameplay.js` | 4,901 | 214 | 39 | targeting/ranking; reel/cut/snag; acquisition snapshot; twin bridle | **New.** `_updateTetherGameplay` 380; the file owns four verbs and a HUD snapshot |
| 22 | `src/data/audioRecipes.js` | 4,842 | 1 | 5 | synth recipes + music stems (pure data) | **Clean.** One function, five exports; large because content, not logic |
| 23 | `src/systems/traffic.js` | 4,785 | 265 | 228 | ambient traffic; materialization; sector entry | **New.** 228 exports for 4.8k lines — the largest export surface in the top 25; `update` 371 |
| 24 | `src/systems/weapons.js` | 4,704 | 206 | 38 | fire gates; projectile/beam service; homing; shunt/contact | **New.** 8 fns >100; `_serviceProjectileWeapon` 216, `_serviceBeam` 197 |
| 25 | `src/systems/swarmBrood.js` | 4,616 | 152 | 14 | brood population; flock/room; waves; tendrils; kill | **New.** `createBroodEngine` is 4,345 lines = 94% of the file |

### 1b. The twelve largest function bodies

| Function | File:span | Lines | Share |
|---|---|---:|---:|
| `init` | `renderer.js:9415–21906` | **12,492** | 33% |
| `createAsteroidRenderer3d` | `asteroidRenderer3d.js:1517–9613` | **8,097** | 84% |
| `createHud` | `hud.js:1867–7760` | **5,894** | 76% |
| `createShipStage` | `shipworks.js:499–5980` | **5,482** | 92% |
| `createBroodEngine` | `swarmBrood.js:248–4592` | **4,345** | 94% |
| `prepareLiveSectorBeforeFlight` | `renderer.js:13949–17449` | 3,501 | 9% |
| `mount` (door) | `crucible.js:895–2926` | 2,032 | 36% |
| `createBloom` | `bloom.js:2717–4362` | 1,646 | 38% |
| `cookLiveSceneGpu` | `renderer.js:17450–19046` | 1,597 | 4% |
| `syncEntityViewsSteps` | `renderer.js:30688–31695` | 1,008 | 3% |
| `_drawGalaxy` | `galaxyMap.js:9957–10926` | 970 | 7% |
| `init` | `audioSystem.js:2871–3849` | 979 | 8% |

Twelve bodies, 48,043 lines. A senior engineer cannot review a change inside `createHud` by reading a
function; there is no function — there is a module-shaped closure.

---

## 2. Ranked findings

Ranked by (player-felt risk or builder benefit × confidence) ÷ (removal risk + migration size). C1–C2 are
structural; C3–C7 are false maps that send builders to the wrong place; C8–C10 are live-doc contradictions.

### C1 — The largest modules are single closures; the seam exists only as a comment section

**[Class 5]** Proof: Babel spans in §1b, boundaries hand-checked (`renderer.js:21906` is `},` before
`destroy`; `asteroidRenderer3d.js:9605` is the returned API; `hud.js:7760` is the closing brace).
`createHud` contains 422 function nodes; `createAsteroidRenderer3d` 591; `createShipStage` 458. A test
cannot construct a sub-part without constructing the whole stage; a reviewer cannot see where one
responsibility ends. The file header names the responsibilities; the code does not.

**Scale:** 238,692 lines (14.4% of `src`) in 25 files; 69 functions >100 lines in `renderer.js` alone;
`renderer.js` needs 172 imports before its first statement. In `shipworks.js`, 92% of the file is one
function — every shipworks change is a change inside a 5,482-line body.

**Convergence:** extract, do not rewrite. Each of these closures already has named internal sections and
helpers; move those sections into sibling factories and pass an explicit `deps` object:
- `hud.js` → `createHudInstruments` (bars/radar/target), `createHudReceipts` (toasts/lanes),
  `createHudDockPanels`, `createHudObjective`; `hudLightInputs`/`hudGeometry` are already the seams.
- `asteroidRenderer3d.js` → `createDrillStage` (scene/camera/cells), `createDrillFx`, `createDrillProof`,
  `createDrillInput`; the returned API keeps the same names.
- `shipworks.js` → `createShipStageFrame` (mount/projection), `createShipCommerce` (rail/chooser/sale).
- `swarmBrood.js` → `createBroodWave`, `createBroodStep`, `createBroodTendrils`.
- `renderer.js` `init` → `installRendererCore`, `installSectorBank`, `installFrameLanes`,
  `installAdmission`, `installOpeningWarm`; `init` becomes a call list of the methods it already has.
- `galaxyMap.js` → one module per painter (`chartGalaxy.js`, `chartLocal.js`, `chartSystem.js`).

**Risk:** medium per split: closure locals and call order are the contract. Move bodies verbatim; do not
re-derive state. One seam per job, not one mega-refactor.
**Guard:** the existing feature tests plus `check:arch`; for screens, one `ui-bench --shot` per moved
screen. Add a ratchet: max function body 600 lines in `src/render` and `src/ui`, baseline from today,
only shrinking.

### C2 — Line-number anchors are wrong almost everywhere they are hand-written

**[Class 4/5]** Proof: eight hand-written `.js:NNN` anchors sampled across six files; **one** points at the
named code. The table:

| Comment | Claims | Actual |
|---|---|---|
| `src/ai/combatDoctrine.js:2006` | `squad.js:346`/`:459` give a tethered contact a bonus | tethered bonuses at `squad.js:502`, `:726` |
| `src/ui/accessibility.js:17` | `feel.js:131`, `vfx.js:674` read `motionReduce` | `feel.js:125`, `vfx.js:718` |
| `src/economy/customsRisk.js:54` | scan formula at `economy.js:858` | `BASE_SCAN` at `economy.js:157`; helper imported at `:70` |
| `src/ui/hud.js:1294` | `breakTension` at `combatDefs.js:234` | `combatDefs.js:432` |
| `src/ui/commandBar.js:49` | HUD bar-fill pattern at `hud.js:200` | `hud.js:200` is a spring integrator |
| `src/ui/commandBar.js:156` | `currentSectorId` at `world.js:144` | `world.js:144` is an import list |
| `src/ui/commandBar.js:12` | bulkhead graffiti at `comms.js:270` | `comms.js:270` is `MAX_BACKLOG` |
| `src/ui/securityReadout.js:86` | `dangerModel.js:444`/`:466` tags | **correct** |

This is not only a docs problem: the most-trusted debugging file, `docs/COMMON_BUGS.md`, has seven sampled
anchors and all seven are wrong (§3). A builder following `COMMON_BUGS.md:332` is told to preserve a
`typeof window` heat vent that `weapons.js:343-345` explicitly forbids.

**Scale:** 2,201 doc lines carry a `.js:NNN` anchor; the generated `EVENT_ROUTING.md` has 7,727. Every
hand-written line anchor is a future lie; the one sampled correct anchor (`dangerModel`) is the exception.
**Convergence:** replace every line number in hand-written text with a **function name or grep anchor**
(`isPlayerWanted`, `makeEnemySpawnSpec`, `PART_RELEASE_ROOT`, `_anchorRows`). Delete the line columns from
hand tables; let generated indexes keep (and regenerate) theirs. Add `scripts/check-doc-anchors.mjs`: for
each `path.js:NNN` in hand docs, assert the line exists and the nearest identifier named in the sentence
occurs within ±25 lines; baseline today, only shrink.
**Risk:** text-only, none to gameplay.
**Guard:** the checker plus `git diff --check -- docs/`.

### C3 — `ARCHITECTURE §4.4` is called the master event table; it is 97% incomplete and has dead rows

**[Class 4/5]** Proof: static `.emit('literal')` census finds **2,031** distinct event names; the table has
118 name tokens and contains **106** of them. **1,925 emitted names are absent.** `§7` invariant 5
(`ARCHITECTURE.md:964`) says “names are the §4.4 table; aliases are dead,” which is false at sentence level.
The table also lists rows with **zero occurrences in `src`**: `collision` (`:654`, and
`audioSystem.js:3111` says the legacy `collision` twin was retired), `sim:timescale` (`:664`),
`leaving:sector` (`:665`), `mining:hit` (`:669`), `assetRepossessed` (`:729`). `grep` for the quoted names
returns nothing.

**Scale:** every event contract conversation cites §4.4; a new event is “not in the table” by definition.
**Convergence:** demote §4.4 to a small table of **core event families** (entity lifecycle, combat, dock,
economy, factions, missions, UI intents) and point at generated `docs/EVENT_ROUTING.md` for the full list.
Rewrite invariant 5 to “names use `:`; the generated routing index owns the list; aliases are dead.”
Delete the dead rows. **Risk:** low; text-only. **Guard:** a check that every event name written in
`ARCHITECTURE.md` exists in `src` or is marked “historical”; `build:indexes --check` for the generated side.

### C4 — `ARCHITECTURE §3` describes a state tree that is missing 16 live bags and lists two that do not exist

**[Class 5]** Proof: `createGameState` returns 51 top-level keys (`gameState.js:63-179`). The `§3.1` block
(`ARCHITECTURE.md:287-310`) omits **16**: `transforms`, `flight`, `days`, `run`, `careers`, `scenario`,
`crafting`, `aiEncounter`, `sectorSim`, `npcJobs`, `interventions`, `interventionMeta`, `drill`, `claims`,
`traffic`, `perfRuntime`. It shows `cargo?` (`:298`) and `ships?` (`:304`) as if they were root fields; both
are comments (“lives under `player.cargo`”, “catalogs in `content`”), not keys. It also says “Every field
below has exactly one owner” (`:283`), while `gameState.js:110-112` says “Both systems co-own
`state.story`,” and `§3.5` itself says “owner: multiple readers.”

**Scale:** state ownership is the repo's first engineering fact; the document that defines the tree is
wrong about both membership and ownership. A builder adding a bag copies the doc and creates a second
source of truth.
**Convergence:** replace the block with a small table `bag → owner → serialized?`, generated from a single
`STATE_BAGS` list in `gameState.js` (or from the existing save schema), and link to the code. Fix the
ownership sentence to name the co-owned bags (`story`, `player`). **Risk:** low; no runtime change.
**Guard:** a test that every top-level key of `createGameState()` appears in the doc table, and that no doc
key is absent from the state.

### C5 — `ARCHITECTURE §6` “THE COMPLETE FILE MANIFEST” names 16 files that do not exist

**[Class 5]** Proof: existence check over the paths in `:822-955`. Missing: `src/audio/music.js`,
`src/core/time.js`, `src/render/starfield.js`, `src/systems/flight.js`, `src/ui/damageNumbers.js`,
`src/ui/objectiveTracker.js`, `src/ui/screens/{bar,factions,market,missionBoard,outfitting,services,shipyard,starmap,stationHub}.js`,
`vendor/BufferGeometryUtils.js`. The section keeps a **tombstone row** for `starfield.js` (`:889`) that
says the module was deleted — a retirement notice in a “complete manifest” of the living tree. The
disclaimer at `:824-827` already says the table lags and the live tree wins, which is an admission that the
table should not be maintained by hand.

**Scale:** 16 lies in the first architecture document a new engineer reads; seven of them are the whole
`ui/screens/*` generation that has been replaced by other screens.
**Convergence:** delete `§6` and its tombstone; keep the disclaimer paragraph and point at generated
`docs/MODULE_MAP.md` / `docs/SYSTEM_REGISTRY.md`. History stays in git. **Risk:** low. **Guard:** link
checker + `node scripts/build-module-map.mjs --check`.

### C6 — The generated indexes are 15 days old and already disagree with the manifest

**[Class 4]** Proof: `docs/SYSTEM_REGISTRY.md:8` says “Generated: 2026-11-23”; the current
`PRODUCTION_INIT_ORDER` has 297 ids and the registry table has 228 rows, missing **72 init ids** (and 5
update ids). It also lists 9,091 lines for `lawSecurity` vs 9,356 live. `docs/EVENT_ROUTING.md:11` says
“Generated: 2026-11-23 · 2180 events”; its vfx anchor `vfx.js:3048` is now `:3130` (the listener moved 82
lines). `docs/MODULE_MAP.md` has a `--check` mode; the other two appear not to be gated.

**Scale:** these are the navigation indexes agents are told to trust (`docs/AGENTS.md:12`,
`docs/ORIENTATION.md`). A missing id means an agent concludes a live system is not registered; a wrong line
means the trace starts in unrelated code.
**Convergence:** one small doc job runs `npm run build:indexes`, reviews the diff, and lands it; add
`build:indexes --check` to the validation gate (module map already has the pattern). If the generated diff
is too large to review, delete the per-system detail table and keep the header + regeneration command.
**Risk:** low; generated diff only. **Guard:** `--check` in CI, and a generated date that fails when older
than the manifest's mtime.

### C7 — The plant anchor-lane cache is copied nine times, with its four-line rationale

**[Class 3/5]** Proof: `_anchorRows(idx)` + `_anchorCache` in
`pl106PartsSled.js:153`, `pl107EmptySlot.js:161`, `pl128TheSurge.js:165`, `pl130TheStamp.js:161`,
`pl178SlingshotHour.js:187`, `pl180ChalkThief.js:151`, `pl182FlagTruce.js:160`, `pl183TheWeather.js:187`,
`pl199TheJug.js:169`; eight carry the identical four-line comment (`pl106:149-152`, etc.). Eight bodies are
the same nearest-station scan; `pl130` is the `.find()` variant. The comment explains the invalidation
contract: lane array, `laneVersions`, `laneEpoch`.

**Scale:** nine plant quests depend on this cache; a change to lane invalidation (or a new mutation that
forgets to bump a version) is nine edits, and a missed one serves a **stale anchor station** — a quest
marker at a station that moved or was removed, with no error. This is the same failure shape as W3, but for
a lane cache rather than an entity getter, and W20 did not name it.
**Convergence:** one helper in the entity-index/read leaf:
`anchorStationRows(index, stationId)` (or `stationRows(index, predicate)`), preserving “walk the whole lane
when version counters are absent.” Each plant keeps its `anchorStationId` and nearest test. Delete the
nine copies and the comments. **Risk:** low; the helper must return the same rows for the no-version lane.
**Guard:** unit tests for with/without `laneVersions`, push/remove/rebuild, and a grep ratchet
`_anchorRows` → 1 definition.

### C8 — Three live docs name three different work queues

**[Class 5]** Proof: `docs/AGENTS.md:18` says “work plans on `build_map.md` and the INFERENCE board”;
root `AGENTS.md:46` says the plan of record is `plans/first-hour/` and “no other file opens a work queue”;
`build_map.md:3` says “**This file is the plan of work.**” `docs/ORIENTATION.md:15-16` gets it right
(first-hour is the plan; build_map is facts only). The same contradiction exists in `build_map`'s own
`25`/`26` status links.

**Scale:** the docs folder's first orientation file tells a new agent to plan on a retired queue. The cost
is a duplicated plan, not a runtime bug — but it is exactly the “four clocks” failure the front door
forbids.
**Convergence:** edit `docs/AGENTS.md:18` to point at `plans/first-hour/`; change `build_map.md:3` to
“history, not a plan”; leave `ORIENTATION.md` as the one accurate map. **Risk:** none.
**Guard:** a one-line grep check: no live doc calls `build_map` the plan of work (baseline 1, shrink to 0).

### C9 — The built-but-off catalog already describes two switches that are now on

**[Class 5]** `PRESENTATION_LEAN_DEFAULT` (`hudLeanInputs.js:30`) and `floorGravity` (`simCoreFlags.js:153`) are
already `true`, while catalog rows 5/16 say “Set … = true” and `simCoreFlags.js:147-151` still says “until then
DEFAULT OFF.” The remaining work is the deletion, not the flip; status must come from the scanner. See §10.

### C10 — The VFX header says update runs after draw; it runs before draw

**[Class 5, extends W12]** Proof: `src/render/vfx.js:7-9` says update is “called every animation frame
inside `renderFrame` (after `render.draw`).” Actual: `runRenderUpdatePhase` calls `vfx.update` at
`src/core/renderUpdatePhase.js:188-189`, between `prepareFrame` and `drawPreparedFrame`;
`src/render/AGENTS.md:43` explicitly says “A header that says the pool runs after draw is wrong.” The same
header's index (`:15`) claims “2,765 lines” for an 18,605-line file — W12 already owns the index, but the
line count shows how old the header is.

**Scale:** any VFX ordering change (hit-stop, dock freeze, opening hold) trusts the header; the wrong
sentence is the kind of thing a builder cites in a review.
**Convergence:** delete the parenthetical and the index; keep the role paragraph; point at
`src/render/AGENTS.md`. **Risk:** none. **Guard:** a sentence grep (no “after render.draw” in `src/render`).

---

## 3. ORDER contracts (and whether a test pins them)

From the manifest comments and the specific same-tick comments in systems. “Pinned” means an assertion on
relative order; a behavioral test that happens to exercise the feature is not an order pin.

| # | Contract (where stated) | Pinned by | The one-line change that silently breaks it |
|---:|---|---|---|
| 1 | Nemesis engine → encounter host → tactical AI (`authoritativeSystemManifest.js:152-153`) | `authoritative-manifest.test.mjs:84-90` | Swap host and `aiSlot`: AI acts before rivals spawn; one-tick-late aggro |
| 2 | Capital score before AI; init after combat (`manifest:154-158`) | `test:92-96` | Move `capitalBossEncounters` after `aiSlot`: capital orders are consumed a tick late |
| 3 | Bombs/emergent primitives read the `chargeDetonate` edge before `impulseCharges` consumes it (`manifest:162-163`) | **No order assertion** | Move `impulseCharges` first: detonation reads last tick’s edge |
| 4 | `gyreSnare` queues pull/hold/launch on the physics membrane for this tick’s solve (`manifest:166-167`) | Partial: `fields < physics` at `test:38`; `gyreSnare`’s slot is not asserted | Move `gyreSnare` after `physics`: every tractor pull is one frame late |
| 5 | `lineHeads` move/join bodies on the settled tick before physics reads the pose (`manifest:172-174`, `:1029`) | **No order assertion** | Move `lineHeads` after `physics`: held bodies step from last tick’s pose |
| 6 | `hullBurst` reads flight’s boost truth the same tick (`hullBurst.js:11-13`, `:261`) | **No order assertion** | Move `hullBurst` before `flightSlot`: a low-tank press detonates a tick early |
| 7 | `world` → `heistFacilities` → `regionalEcology` (`test:77-80`) | `test:77-80` | Move `regionalEcology` before `world`: ecology sees an unmaterialized sector |
| 8 | `environmentalMachinery` before `fields` (`test:75-76`) | `test:75-76` | Move machinery after fields: machines write force fields after the solve |
| 9 | `input` → `heroManeuvers` → `flightSlot`; `heroManeuvers` before `bombs` (`test:40-43`) | `test:40-43` | Move the maneuver lease after flight: the maneuver misses propulsion |
| 10 | `collisionConsequences` before `stuntGrammar` (`test:73-74`) | `test:73-74` | Swap them: stunt grammar grades last tick’s consequence |

Rows 3, 5 and 6 are the dangerous ones: the contract is written only in a comment, and a one-line reorder
inside a 297-entry array is invisible in review. Convergence: move the comment’s claim into an assertion
next to the existing order test (three `assert.ok(indexOf < indexOf)` lines), or delete the claim.
Guard: `test/authoritative-manifest.test.mjs` extended; no behavior re-record needed.

---

## 4. Doc-drift table (doc line → code line)

| Doc claim | What the code says |
|---|---|
| `ARCHITECTURE.md:283` “Every field below has exactly one owner” | `gameState.js:110-112`: “Both systems co-own `state.story`”; `ARCHITECTURE.md:396` itself says `player` owner is “multiple readers” |
| `ARCHITECTURE.md:287-310` root schema | `gameState.js:63-179`: 16 bags absent (C4), `cargo?`/`ships?` are not keys |
| `ARCHITECTURE.md:822` “COMPLETE FILE MANIFEST” | 16 listed paths absent (C5); `:889` keeps a deleted-module tombstone |
| `ARCHITECTURE.md:654` `collision` event row | `audioSystem.js:3111`: the legacy `collision` twin was retired; no `'collision'` emit/listen in `src` |
| `ARCHITECTURE.md:664/665/669/729` `sim:timescale`, `leaving:sector`, `mining:hit`, `assetRepossessed` | zero quoted occurrences in `src` |
| `ARCHITECTURE.md:964` “names are the §4.4 table” | 1,925 of 2,031 statically emitted names are absent (C3) |
| `ARCHITECTURE.md:271` `vfx.update` inside `renderFrame` | `renderUpdatePhase.js:188-189`; `renderer.js:34952` `renderFrame` only calls prepare/draw |
| `vfx.js:8` update “inside renderFrame (after render.draw)” | `renderUpdatePhase.js:188-189` (before draw); `src/render/AGENTS.md:43` says the header is wrong |
| `vfx.js:15` “NAVIGATION INDEX (2,765 lines)” | file is 18,605 lines; W12 owns the index itself |
| `COMMON_BUGS.md:103` squad vote at `squad.js:271-273` | `squad.js:480` (`hostileVotes++`) |
| `COMMON_BUGS.md:121` `combat.js:70` `makeEnemySpawnSpec`, `line 111` `factionLawful` | `combat.js:31` re-exports the spec from `enemySpawnSpec.js`; `factionLawful` at `:990` |
| `COMMON_BUGS.md:161` `assetLoader.js:117-125` catch | `assetLoader.js:117` is the metadata contract; failure catches at `:437`, `:718`, `:850` |
| `COMMON_BUGS.md:173` `partsLibrary.js:497` `PART_RELEASE_ROOT` | `partsLibrary.js:318`; a second copy at `shipPreviewMount.js:45` |
| `COMMON_BUGS.md:258-260` `main.js:196-199/203-206/216-223` asset gates, `:291-313` readiness | those lines are the clip recorder and sim-lane runtime; `waitForAuthoredPartLibrary` at `:1623`, `authoredVisualReadiness` at `:1675` (used at `:780`, `:1650`) |
| `COMMON_BUGS.md:280` `heat.js:147` `isPlayerWanted` | `heat.js:985` |
| `COMMON_BUGS.md:332` `weapons.js:31` `typeof window` heat vent “don’t fix it” | `weapons.js:31` is an import; `:343-345` says “never `typeof window`” |
| `INVARIANTS.md:39` `flowEnvironment.js:147`, `vfx.js:13554`, `radar.js:2268` bucket RTB rows | `flowEnvironment.js:147` is a `spatialHash.queryRadius`; `vfx.js:13554` is energy quiet-hidden logic; `radar.js:2268` is `contactsFor` |
| `INVARIANTS.md:43` `tetherGameplay.js:3444` aim-decisiveness disc | `:3444` is `_reachRankScratch`/massline ranking; aim decisiveness at `:3684` |
| `INVARIANTS.md:55` and `:167` `foundryEventLight.js:49-51` is RGBA8 | `foundryEventLight.js:59` is `HalfFloatType` (true HDR); the same stale fact is copied twice |
| `SYSTEM_REGISTRY.md:8` generated 2026-11-23, 228 rows | manifest 297 init / 230 update; 72 init ids absent; `lawSecurity` 9,091 vs 9,356 lines |
| `EVENT_ROUTING.md:11` generated 2026-11-23 | e.g. `vfx.js:3048` anchor is now `:3130` |
| `TARGET.md:4` inventory 3,900 files / 229 systems | live 3,811 js; manifest 297 init / 230 update; `INVENTORY.md:5` says 3,887 files / 1,822,031 lines vs live 3,811 / 1,661,720 |
| `docs/AGENTS.md:18` work plans on `build_map.md` | root `AGENTS.md:46` plans/first-hour is the plan of record; `ORIENTATION.md:15-16` calls build_map older |
| `build_map.md:3` “This file is the plan of work” | same contradiction; `design/AGENTS.md:19` calls it an older work plan |
| `built-but-off.md` rows 5/16 “Set X = true” | `hudLeanInputs.js:30` and `simCoreFlags.js:153` are already `true` |
| `simCoreFlags.js:147-151` “until then DEFAULT OFF” | `:153` `floorGravity: true` — the comment contradicts the value two lines below |

**Reading the table.** `ARCHITECTURE §4.4` and `§6` are the largest false maps; `COMMON_BUGS` has the
highest hit rate of wrong anchors (7 of 7 sampled); `INVARIANTS` is a plan-of-record document whose
“today” anchors should have been function names from the start.

---

## 5. Copied comment/rationale blocks

00b counted five exact blocks ≥4 lines and called them local shorthand. A trimmed scan (≥3 lines) finds
the same blocks plus the ones its normalization dropped:

| Block | Copies | What is copied |
|---|---:|---|
| “The anchor’s candidate rows, from one pass over the stations lane…” | 8 comment + 1 find variant (9 files) | 4-line invalidation rationale **and** the `_anchorRows` cache body (C7) |
| “Jettisoned cargo pods resolve … warm the pod body before telegraph resolves” | 3 + 3 (two asset variants) | 3-line rationale + `warmAssets` config in six encounter files |
| “Reset AFTER the yield: the driver awaits a present…” | 3 sites in one file | 3-line frame-warm rationale in `startupGpuResidency.js:296/408/508` |
| “The swap mutated the tree under no park key…” | 3 sites in one file | 3-line residency rationale in `partsLibrary.js:3790/5004/11691` |

The right owner for the plant block is C7’s helper; for the encounter block, a single warm-asset map keyed
by the pod body; for the two single-file blocks, one comment at the function that owns the rule, not three.
This is not a “copied design essay” problem (00b’s clean bill holds at ≥10 lines); it is **copied
invalidation contracts**, which is worse: the copy is the thing that must change together.

---

## 6. Pass-through layers

17 modules are pure re-export barrels (≥4 `export … from`, ≤4 declarations): `testing/lab` (20),
`ai` (15), `ui/effects` (11), `render/weapons` (10), `story/campaign47a` (10),
`features/derelictExpedition` (9), `features/stormChase` (8), `response/mercyService` (8),
`ai/counterplay` (7), `ui/kit` (7), `presentation/momentMachine` (6), `ui/deckplate` (6),
`features/towjaw` (6), `data/reactiveMatter` (5), `story/endings` (5), `matter/reactive` (4),
`render/vfx/kit/powerVisuals` (4). A barrel is a legitimate public surface; the abstraction has many
implementations behind it, not one. The three test-only barrels (`ai`, `matter/reactive`,
`response/mercyService`) are already W18. **No new finding here** — deleting the rest would be churn.

---

## 7. Convergence shortlist

Ordered by benefit per risk. Each is one job, not a program.

1. **Delete the three false maps in `ARCHITECTURE.md`** — §4.4 master table, §6 manifest, §3 key list;
   replace with links to the generated indexes and a generated bag table (C3/C4/C5). Text-only, one commit,
   no runtime risk. This is the highest context win in the repo.
2. **Replace hand-written line anchors with function names** across `COMMON_BUGS`, `INVARIANTS`, and the
   eight in-code refs in C2; add `check-doc-anchors.mjs`. Seven of seven `COMMON_BUGS` anchors are wrong
   today; this is a one-day mechanical pass.
3. **Regenerate the generated indexes** (`SYSTEM_REGISTRY`, `EVENT_ROUTING`, `MODULE_MAP`) and gate them
   with `--check`. 72 live systems are currently invisible to the navigation index.
4. **Split the five closures** in C1 in this order: `shipworks` (92% one function), `hud` (76%),
   `asteroidRenderer3d` (84%), `swarmBrood` (94%), then `renderer.init` (33%). One seam per job; verbatim
   body moves; the existing tests are the guard.
5. **Extract `anchorStationRows`** and migrate the nine plant copies (C7). One helper, nine callers, one
   lane-shape test matrix.
6. **Fix the two queue sentences** (`docs/AGENTS.md:18`, `build_map.md:3`) and let `ORIENTATION.md` be the
   only map (C8). One-line edits.
7. **Mark built-but-off rows 5/16 done** and derive their status from the switch scanner (C9). One doc
   edit plus a test print.
8. **Delete the vfx header order sentence and index** (C10/W12). One edit; the AGENTS note already carries
   the truth.

---

## 8. Suspicions (unproven leads, not findings)

- `SYSTEM_REGISTRY`’s 72 missing ids may be a **scanner limitation** (it reads the old `registry.js`
  `SYSTEMS` list rather than `authoritativeSystemManifest.js`) rather than simple age. The 265-line drift
  on one file proves it predates recent edits either way; regenerate before deciding whether to fix the
  scanner or delete the table.
- The nine plant `_anchorRows` bodies may have intentional per-plant differences (anchor id, nearest vs
  `find`, cache key). I read two of nine (`pl106`, `pl130`); diff all nine before extracting, and keep
  `pl130`’s `.find()` semantics at its call site.
- `createHud` / `createShipStage` may be one closure to keep ~50 locals private; an extraction may need a
  `deps` object as large as the current closure. The point is still valid (a function is not a module
  boundary), but measure captured names before committing to a split.
- `ARCHITECTURE §4.4`’s four “dead” rows may be emitted through helper variables that my static
  `.emit('literal')` scan cannot see. I checked quoted literal forms; if a dynamic site exists, the row is
  stale in name only. The 1,925-name gap is a floor either way.
- 2,031 emitted names include content-specific receipts (`pl…`, `heist…`); the table was never meant to
  list all content. The finding is the **“MASTER”/“authoritative” label plus invariant 5**, not that every
  receipt needs a row.
- The `function` count is a read-cost proxy: a file can have 1,900 nested functions and still be one
  understandable state machine. The reviewed monster bodies (§1b) are hand-checked, so the headline does
  not depend on the count alone.

---

## 9. Clean bills

- **`src/data/audioRecipes.js`** — 4,842 lines, one function, five exports: a data table, not a context
  sink. Do not “split” it.
- **`src/ui/securityReadout.js:86`** — the `dangerModel.js:444`/`:466` anchors are correct. This is what an
  anchor should look like (and why the other seven are fixable).
- **Long design essays are not copied around** — 00b’s ≥4-line clean bill holds for essays; the copies are
  3–4 line invalidation rationales, counted in §5.
- **The 17 barrels** — legitimate public surfaces; only the three test-only ones are waste (W18).
- **`ARCHITECTURE §0-§2`** — the sampled claims (XZ plane, 60 Hz, one entity store, `timeEffects` sole
  `timeScale` writer, worker/presentation split) match the code.
- **`ARCHITECTURE §7` except invariant 5** — one entity store, 4-layer health, one writer per resource,
  no `Math.random` in sim, cargo volume cap, reputation range: all match the live systems.
- **`docs/EVENT_ROUTING.md`’s structure** — emitter/subscriber columns with `—` for no endpoint is a good
  generated index; only its age and line columns are the problem.
- **`hud.js` comments** — the lean/legacy branch rationale is substantive and specific; the problem is the
  5,894-line closure, not the comment quality. A split should preserve these comments beside their code.
- **`state.story` co-ownership** — the code documents it clearly (`gameState.js:110-112`); the doc that
  denies co-ownership is the defect, not the code.

---

## 10. Default-off paths under the 12-08 rule (catalog cross-check)

Authority is `plans/first-hour/catalog/built-but-off.md` plus `test/fixtures/off-switch-baseline.json`
(12 names). The scanner finds 10: `PRESENTATION_LEAN_DEFAULT` (`hudLeanInputs.js:30`) and `floorGravity`
(`simCoreFlags.js:153`) are already `true`, so the baseline over-states the live set — allowed (it only
shrinks), but it hides that catalog rows 5/16 are past the flip (C9).
**The catalog’s three hold rules.** `simCoreFlags.js:147-151` “until then DEFAULT OFF” is contradicted by
`floorGravity: true` at `:153` — delete the sentence. `renderer.js:9582` is at `:9585`, and
`_opaqueBatchEnabled = false` at `:9587`; row 11 already deletes it, so only the line ref is stale.
The `uiRoot.js:1091` hold rule (text at `:1088`) now guards `COMMAND_BAR_IN_FLIGHT = false` (`:1091`): under the
new rule that is not a future cleanup but a **live off feature** (“kept imported + flag-gated (NOT deleted)
as the ready skeleton”), so it must be wired or deleted, not left “until touched.”
**Hold rules it missed.** `voiceArbiter.js:451-458` says the legacy-toast interceptor is “inert unless
enabled”, “left disabled by default… so 47a golden output is untouched” — but the hook is no longer in the
file (`_maeraInstallListeners` at `:527` subscribes combat/voice events only). Delete the comment block.
`heistMission.js:212-216` (`recoveryEnabled: false`, “shipping it off is the authored choice”) is catalog
row 29; the row is right, but the comment now contradicts the rule and must go with the row.

**Enforcement gap.** `test/no-new-off-switches.test.mjs` scans column-0 consts, `simCoreFlags` false keys,
and names ending `DEFAULT`/`DEFAULT_ON`/`_ENABLED`. The tree’s only indented default-off const is
`uiRoot.js:1091 COMMAND_BAR_IN_FLIGHT` — invisible to it. Instance fields (`renderer.js:9587
_opaqueBatchEnabled`) and settings defaults (`defaultSettings.js:75 pursuitSlotAssist: false`, exposed at
`settings.js:1143`) are also invisible. If `pursuitSlotAssist` is a feature rather than a comfort option,
it is a second live violation; that is a director call, not this audit’s.

**Off presented as shipped.** `design/revamp/REVAMP_MASTER.md:220` calls voiceArbiter “DONE” and says the
interceptor is “off by default (`:182-184`)”; the anchor is queue-dedupe code and the interceptor is gone.
The same claim repeats at `:279` and `:441`. `docs/visual-assets/LOOK.md:158` (“key-light shadows stay off
by default on integrated GPUs”) is a quality-preset default, not a feature gate — clean bill.

**Convergence.** Extend the scanner to indented/instance `*_IN_FLIGHT`/`*_ENABLED`/`*_DEFAULT_ON` and to
settings defaults; print catalog rows whose switch is already true; delete each hold-rule comment in the
same commit as its row, not “when touched.” Guard: the new test plus a comment grep baseline
(`DEFAULT OFF|do not auto-enable|Flip to true|until then`) excluding the debug/physics flags.

---

*Read-only audit. The only file written is this one. No game boots, builds, or long tests were run.*
