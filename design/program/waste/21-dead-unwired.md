# Dead and unwired — cross-cutting pass 3

**From:** the dead/unwired auditor. **Read:** `AGENTS.md`, `.devshots/perf-audit-2026-12-07.md`,
`.devshots/waste-audit-2026-12-08.md` (00b), `plans/first-hour/jobs-v2.json`,
`design/program/waste/README.md`, `design/program/engine/inventory.json`,
`plans/first-hour/catalog/built-but-off.md` (the switch authority),
`test/no-new-off-switches.test.mjs`, `test/fixtures/off-switch-baseline.json`.
**Nothing in the game tree was changed.** Judged at HEAD `d14ea4683`, 12-08 00:40; the shared tree
had 252 modified files (other agents), so line numbers in dirty files can move.

This pass covers the shapes that cross folders: unexported dead code inside live files, registered
systems and events with a missing side, flags stuck at one value, data/assets with no reader,
write-only save fields, test-only modules, and content no title door reaches. 00b's 652 dead exports,
72 `ForBench` seams and 63 orphan modules are not re-counted; they are leads, and where a 00b claim is
now stale this report corrects it rather than repeating it.

---

## 1. Coverage of the dead shapes

| Shape | Coverage here | Result |
|---|---|---|
| Non-exported dead functions/branches in live files | targeted call-chain proof; no full-file AST scan (see limits) | **2 handlers + 5 dead branches**; named below |
| Registered system never ticks and never hears a live event | manifest/registration spot check (00b clean bill accepted) | no new; clean |
| Event no producer / no consumer | full literal census over `src` (2,429 emitted names) + producer/subscriber sets | **780 with no production consumer**, 3 confirmed dead subscriptions, 1 census error corrected |
| Flag always on/off | every entry in the off-switch test baseline + catalog cross-check; on-side constants sampled | **2 switches the catalog missed**, 1 flipped switch still shipping its off arm |
| Data tables / encounter rows / plants / assets | 00b's 652 exports + plan catalog used as leads; special500 receipt triggers sampled; plants and encounter index spot-checked | no new whole-table finding; several "tool-only, not dead" clean bills |
| Save field written, never read | section table traced to every restore/deserialize call; field-by-field on the small sections | **no dead section**; 6 write-only keys |
| Code reachable only from tests/benches | 00b W6/W7/W18 + this pass | **3 test/dead-only handlers**, 1 test-only feature (photo) |
| Whole folder / module only used internally | `src-reachability.baseline.json` + importers | known orphans are build-time/tooling; no new player-route orphan |
| Content not wired to the two title doors | title/pause route read; catalog used for the built-but-off list | **photo mode has no player entry**; culture faces missing art; starter builds have no screen (mid-build/tooling) |

---

## 2. Ranked findings

Rank by player-felt benefit × confidence ÷ (risk + migration).

### D1 — 780 emitted event names have no production consumer; the faction/world "receipt" fleet is the bulk
**[Class 2/4, extends 00b W13]** The census behind 00b W13 named 6 families / 30 sites. The same
literal scan at HEAD is far larger: of **2,429 distinct emitted event names in `src`**, **780** have
no subscriber site in `src` and occur in no other `src` file. Tests and scripts often listen to them;
those are the only listeners for most. The largest owners (dead names per owner, first emit file):

| Owner (first emitter) | Dead names | Examples (all emitted, zero production consumer) |
|---|---:|---|
| `src/systems/faction_pitborn.js` | 39 | `pitborn:marketDelisted` (00b W13) |
| `src/systems/faction_meridian.js` | 34 | `meridian:containerRecoupled`, `meridian:tickerFloor`, `meridian:levyCollected` |
| `src/systems/faction_vael.js` | 34 | `vael:writPosted`, `vael:clausePosted`, `vael:clauseLapsed` |
| `src/systems/faction_verge.js` | 29 | `verge:escortBroken`, `verge:massWeighed`, `verge:pursuitCrossed` |
| `src/systems/faction_frontier.js` | 26 | homestead/lead/dispute receipts |
| `src/systems/lamplighter.js` | 25 | lamp/wake receipts |
| `src/systems/faction_archive.js` | 24 | `archive:errandPosted`, `archive:fileCirculated`, `archive:expunged` |
| `src/systems/borrowedSun.js` | 23 | `borrowedSun:debtSettled`, `borrowedSun:shadowLapsed` |
| `src/systems/faction_choir.js` | 23 | `choir:pilgrimVisit`, `choir:pilgrimLost` |
| `src/systems/faction_helix.js` | 22 | the `helix:noticeLapsed` family (00b W13) |
| `src/systems/faction_understory.js` | 21 | garden receipts |
| `src/systems/world.js` | 20 | world pressure/receipt rows |

Names in the same families that *are* consumed by an audio cue table, a special500 `receipt` trigger
or `stuntCallout` (for example `vael:patrolHail`, `choir:crystalShattered`, `pitborn:claimJumped`) are
correctly excluded from the counts above; they are not dead.

**Proof:** a string-literal census over `src/{,test,scripts,tools}` extracts every `.emit/queue` first
argument and every `.on/once/subscribe/listen` first argument; 780 names have no `on()` site in `src`
and appear in no other `src` file. Test/script listeners were recorded separately and are the only
listeners for most of them. Sample-verified end-to-end for `tallyho:*` (all 18
names only in `src/systems/tallyho.js`; only `test/tallyho-expansion.test.mjs` listens), `archive:*`
(24 names; `test/faction-archive-expansion.test.mjs`), and `meridian:*` (34 names; tests only, while
the two names special500 consumes are correctly excluded). The only wildcard-ish bus path
(`laneSimulationService` bridge capture) is a typed set, not a name wildcard; no `subscribeAll` exists.
**Scale:** ~32% of all emitted names; most fire on gameplay events (dock, contract posted, convoy
lost), not per tick. The waste is a contract no player surface reads: tests pin events instead of
effects, and a genuinely missing consumer (the `heat:add` failure mode) is invisible among them.
**Convergence:** one census gate with a baseline that only shrinks. For each owner: delete an emit
whose only listener is a test, and rewrite the test to assert `state.<owner>` or the toast/ledger row.
Keep a name only when a real consumer (UI, audio, chronicler, special500 trigger, bridge adapter)
exists; if a consumer is intended but absent, wire it in the same change.
**Risk:** future-content intent — some of these may be planned voice/UI hooks. Treat the faction
fleet as a product call per owner, not a blanket delete.
**Guard:** `scripts/check-event-surface.mjs` (producer set − consumer set with a reviewed baseline);
run it on `src/systems/factions*` first.

### D2 — Three dead bus subscriptions and two dead handlers behind them
**[Class 2]** The generated forward set documents four "dead subscriptions" in
`src/core/mainToSimEventSurface.js:257-260`. At HEAD one of the four is live and three are real:

| Subscription | Handler | Live replacement | Evidence |
|---|---|---|---|
| `ui:restockBombRack` (`src/systems/bombs.js:721`) | `restockRack()` (`:985-1009`, 25 lines) | `ui:previewBombRackPreparation` + `ui:prepareBombRack` (`bombs.js:725-730`; UI emits at `shipworks.js:5122,5166`) | `git grep restockRack` = listener + `test/next-wave-nxb-009.test.mjs:192` only |
| `ui:endgameConfirm` (`src/systems/story.js:245`) | `_onEndgameConfirm()` (`:1062-1070`) | `ui:endgameChoose {confirm:true}` (`story.js:244`; UI emits `comms.js:836`) | `git grep _onEndgameConfirm` = listener + method only; 6 test files emit the dead event |
| `ui:heliosBay7Scan` (`src/systems/story.js:296`) | `_onHeliosBay7Scan()` (live, also called by scan handlers `:1901,1909`) | `scan:completed` / `signal:scanResults` (`:289-290`) | zero emitters anywhere, including tests |
| `ui:endingArchiveOpen` (`story.js:248`) | live archive handler | **mistakenly listed dead** | `src/ui/screens/pause.js:485` emits it |

**Scale:** one dead economy transaction path (`restockRack` charges `restockFeeCr` and moves hangar
stock), one dead irreversible-confirm path, one dead scan intent, plus 7 test files that exercise
them. The live code works; the waste is a second path that can drift from the live one and tests that
prove nothing about the player route.
**Removal:** delete the three listeners; delete `restockRack` and `_onEndgameConfirm`; rewrite the
tests to the live events (`ui:prepareBombRack` with a real quote; `ui:endgameChoose {confirm:true}`).
Keep `_onHeliosBay7Scan` and its scan listeners. Regenerate the event surface so the dead list drops
to zero and `ui:endingArchiveOpen` is removed from it.
**Risk:** low. `restockRack` and `_onEndgameConfirm` have no other caller (checked by identifier).
**Guard:** the regenerated census; a test per rewritten path.

### D3 — Photo mode has no player entry: its camera block and every `photoMode` guard are test-only
**[Class 2/6, default-off switch]** Photo presentation still ships in `src/render/camera.js`
(`PHOTO_FILTERS_DEFAULT:222`, `createPhotoModeState:260`, `applyPhotoPresentation:283`,
`composePhotoStoreFrame:317`, `restorePhotoPresentation:335`, `syncPhotoFilterStage:250`, call at
`:946`; roughly 120 lines) and `state.render.photoMode` is read by guards in `ui/input.js:1851`,
`ui/logbookMedia.js:16`, `ui/racingControls.js:18`, `ui/racingHud.js:234`,
`ui/screens/saveLoad.js:1719`, `render/cameraDirector.js:129`, `core/presentationFreeze.js:24`,
`render/feel.js` (~10 sites), `render/trailerStaging.js:82`, `systems/racingSteer.js:102`.
**Proof:** the only callers of `applyPhotoPresentation`/`createPhotoModeState`/`restorePhotoPresentation`
are `test/helpers/photoPresentation.mjs` and two tests (`fb-photo-filters`, `pq-159-03-photo-mode`);
`git grep -n "photo" src/ui/screens/pause.js` is empty, and no `src` file sets
`state.render.photoMode.active`/`createPhotoModeState` outside `camera.js`. The pause photo surface
was removed while the camera/render side stayed. `bindings.js:64-67` still documents "photo mode is a
sub-state of the pause screen" and lists P; `settings.js:533` labels `photo: 'Pause menu'`. The
`PHOTO_FILTERS_DEFAULT = false` switch therefore gates a branch whose only live caller is the off
branch; the on branch runs only under tests.
**Scale:** ~120 camera lines + ~14 guard sites; no production entry into photo mode was found, though
the catalog row says "Photo stays".
**Decision:** product call. Either restore a player entry (pause sub-state or a Settings/Logbook
surface) and test it through that route, or delete the camera photo block, the guards, the binding
name and the tests. **Do not delete yet:** `ui-screens.del-media-dead` owns pause.js/clip removal and
the catalog says Photo stays; this is mid-build (see §4).
**Risk:** medium — save-load capture uses `photoMode.active` to keep the prepared frame; deleting the
guard without reading `saveLoad.js:1719` could change slot stills.
**Guard:** if wired, one test that the pause control enters photo mode and that `filters:true`
reaches `spaceRenderGraph.setPhotoFilters`; if deleted, a grep ratchet that `photoMode` is gone.

### D4 — `floorGravity` was flipped on, but the flag and the zero-g arm still ship
**[Class 2/3, catalog #16 partially executed]** `src/core/simCoreFlags.js:153` is now
`floorGravity: true`, while its comment still says "until then DEFAULT OFF", and the off arm remains:
`src/core/physics.js:4235` (`if (!simCoreFlag('floorGravity')) return null;`),
`src/render/contactShadowReceivers.js:12`, plus the SG-02 floor-law guards the catalog names.
`test/fixtures/off-switch-baseline.json:13` still lists `floorGravity` as an off switch, and the guard
test logs it as "gone" without failing.
**Proof:** `simCoreFlag` returns `DEFAULTS[name] !== false`, so true is the shipped value; the only
`false` path is an `SF_SIM_CORE` / `__SF_SIM_CORE_FLAGS__` override. The catalog's own row says "Set
`floorGravity: true`, then delete the flag and the zero-g arm"; only the first half landed.
**Scale:** one branch pair in the hot physics path and one in the shadow receiver; a stale baseline
entry that makes the new guard's count lie. The player gets floor gravity already; the dead arm is
context and a second behaviour mode.
**Removal:** after the catalog's replay re-record, delete the flag, both `!simCoreFlag` guards and
the `floorGravity: true` default; delete the baseline entry (12 → 11). Keep the data-level
`floorGravity:false` on open-space levels — that is level authoring, not the switch.
**Risk:** medium only for replays; follow catalog #16's ordering around the show commit.
**Guard:** `test/no-new-off-switches` stays green after the baseline shrinks; `check:sim` exact.

### D5 — `DECAY_POSITIVE` is false everywhere and its true branch is dead; the catalog misses it
**[Class 2/3]** `src/systems/factions.js:63` `const DECAY_POSITIVE = false;`, comment "spec: only
negative rep decays"; branch at `:868` `else if (DECAY_POSITIVE && rec.rep > 30)`. No assignment or
import; one site. The baseline lists it as an off switch, but `built-but-off.md` has no row.
**Proof:** `git grep DECAY_POSITIVE` = declaration, comment, branch only; the true branch can never
run. Positive reputation therefore never decays by design, but the branch and the constant read as a
live option.
**Removal:** delete the constant and the `else if` arm; keep the negative-only decay. Remove the
baseline entry. **Risk:** none; the branch is already unreachable. **Guard:** a faction decay test
that pins negative-only decay in its message.

### D6 — Always-on constants keep dead false arms the off-switch scanner cannot see
**[Class 2/3]** The guard scans only `= false`; these are `= true` and still carry a dead path:
`src/data/latchNine.js:14` `LATCH_NINE_RELEASE_PROMOTED = true` (false arm `:17` and
`src/systems/latchNine.js:27`), `src/render/wholeShipLodPolicy.js:15`
`WHOLE_SHIP_LOD_RUNTIME_DEMOTION = true` (false arms `partsLibrary.js:2770,2776`,
`renderer.js:8763`), `src/systems/cloak.js:35` `CLOAK_BREAK_ON_FIRE = true` (`:76`),
`src/core/flight/propulsionKernel.js:170` `COMMAND_SLIP_BOUND = true` (`:1223`). The catalog already
owns `ORRERY=true` (`crucible.js:229`, `newGame.js:99`) at #25 and
`PERSISTENT_LANES_ENABLED=true` at #10.
**Proof:** each constant has no writer; the conjunction/if branch's false side is unreachable in
production. The properties are shipped behaviour, not settings.
**Removal:** inline the true value at the site and delete the constant and false arm, or move the
constant to the dev/probe namespace if a matched A/B is still wanted. Do not add them to the
off-switch baseline (they are on).
**Scale:** ~4 constants and ~6 branch arms; pure context. **Risk:** low; the true path is byte-identical.
**Guard:** extend the off-switch scan to report exported boolean constants that no file assigns, and
review the `= true` list once.

### D7 — Six save keys are written that the restore path never reads
**[Class 7]** `_serializeFlight` (`saveSystem.js:1510-1518`) writes `previousMode: 'manual'` and
`modeReason: 'save'`; `_restoreFlight` (`:8057-8064`) overwrites both with the constants
`'manual'`/`'load'` and reads only `mode`/`modeChangedTick`. `_serializeMeta` (`:1270-1277`) writes
`version`; `_restoreMeta` (`:7910-7920`) ignores it and stamps `CURRENT_VERSION`. `_serializeWorldNews`
(`:1402-1420`) writes `schemaVersion: 1`, and `_restoreWorldNews` (`:1423-1441`) never reads it.
`_serializeEntropy` (`:1216-1268`) writes `schema`, `covered[]`, `uncovered[]`; `_restoreEntropy`
(`:1286-1325`) reads only `core`, `weapons`, `trafficRngSeed`.
**Proof:** each key is present in the capture object and absent from every restore/deserialize read;
the envelope's `version` (not `data.meta.version`) is the migration authority
(`slotCardFromEnvelopeData` uses `env.version`, `saveSystem.js:10363`). No reader was found in
`saveSystem`/`saveWorker`; a test may still inspect the documentation arrays.
**Scale:** 6 keys on every save; ~10-30 bytes, plus they describe a state the game does not restore
(`previousMode` is always manual after load). Not player-felt; it weakens the save as a truthful
snapshot.
**Removal:** drop `previousMode`/`modeReason` from the flight section (or restore them if the UI
actually wants the pre-photo mode), drop `meta.version`, `worldNews.schemaVersion`, and the entropy
metadata (keep the comment in code if the uncovered-stream list is useful). **Risk:** none for old
saves (absent keys already tolerated); `check:save-schema` and one round-trip test.
**Guard:** save round-trip test asserting the capture object's keys equal the restore-read set for
these sections.

### D8 — The dead-file inventory is stale in both directions and must not drive deletes
**[Class 2, corrective]** `design/program/engine/inventory.json` lists 73 `"kind":"dead"` files.
At HEAD, at least seven of the sampled entries are already deleted (`src/core/atlasProxy.js`,
`src/render/backendDecision.js`, `src/render/poseContinuity.js`, `src/render/wreckCourt/present.js`,
`src/render/batchedInstanceRenderer.js`, `src/combat/masslineInvariants.js`,
`src/data/thimbleDoorBody.js`), while five listed-dead files are live:
`src/core/fields/fieldStepAccelerator.js` (imported `systems/fields.js:45`),
`src/core/crowdCore/coreTransformTable.js` (`physics.js:78`, `newGameBoot.js:13`),
`src/render/selectionSigil.js` (`render/targetReticle.js:23`),
`src/data/swarmFortifyView.js` (`scripts/lib/simEventBridge.mjs:18`, imported by
`src/runtime/laneSimulationService.js:86`), and `src/ui/views/hudStyles.js`
(build source for `styles/hud-flight.generated.css`; read by `buildUiCssSidecars.mjs`,
`check-type-floor`, `check-responsive`).
**Proof:** importer lists above; `glob` for the deleted paths returns nothing. 00b already warned the
inventory is unreliable; this pass adds the concrete count and the `masslineInvariants` case.
**Scale:** the inventory is the input to deletion planning; a builder trusting it deletes
`fieldStepAccelerator` (live field kernel accelerator) and keeps a nonexistent rope verifier.
**Removal:** regenerate the inventory, or add a `verifiedAt` stamp and a live/deleted column; do not
use its `delete` rows without the reachability gate plus this report.
**Risk:** high if used as a work order. **Guard:** `test/src-reachability` already fails new orphans;
extend it with the non-ratchet folders (`core`, `data`, `story`, `combat`) or mark those folders
out of scope explicitly.

### D9 — `F8-ROPE-TEST`'s brief still describes a deleted registered system
**[Class 2/5, plan trap]** `plans/first-hour/jobs-v2.json` `F8-ROPE-TEST` says "move masslineInvariants
(a registered system: registry, manifests x3, factory table, ~19 refs, three tests)". At HEAD
`src/combat/masslineInvariants.js` does not exist, `git grep masslineInvariants -- src` returns zero,
and there is no `test/massline-invariants.test.mjs`. The job's file list still names both
`src/systems/masslineInvariants.js` and `src/combat/masslineInvariants.js`.
**Proof:** `glob` and `git grep` above; the plan catalog's landed-deletion note names
`src/combat/masslineInvariants.js` among deleted modules.
**Scale:** a builder following the brief will move/keep a ghost and may not finish the rope
convergence; the real rope property test and four-model delete are unaffected.
**Removal:** strike the masslineInvariants clause and both file rows from F8-ROPE-TEST before it
runs; say the verifier moved into the property test. **Risk:** wasted job time, not player code.
**Guard:** a brief-vs-tree assertion in the job runner (every `files[]` path exists or is marked new).

---

## 3. Default-off switch cross-check (new rule, 12-08)

**Authority:** `plans/first-hour/catalog/built-but-off.md` is the authoritative switch list;
`test/fixtures/off-switch-baseline.json` is its code-level mirror; `test/no-new-off-switches.test.mjs`
is the guard. This section is the code-level proof/extension, **not a competing queue**. Do not
re-report the catalog's 31 rows; the table below cites them and adds only what they miss.

The guard's baseline has 12 entries. Ten are covered by the catalog; **two are not**. Two further
switches the guard cannot see (object keys / lowercase) are catalogued, and one catalogued switch was
flipped without its cleanup.

| # | Switch | File:line | What it gates | Catalog | Verdict | Proof / note |
|---|---|---|---|---|---|---|
| 1 | `HAZARD_TOTEMS_DEFAULT_ON` | `src/data/hazardTotems.js:21` | Arc Coil / brazier spawn + tow | #15 ON | keep (catalog builds) | still `false` at HEAD; off branch is the only live one |
| 2 | `CULTURE_FACES_SHIPPED` | `src/data/localPortraits.js:42` | culture face pool vs role pool | #28 FIX | **off branch is the only live one** — 64 art files absent | flag flips only with the files; `test/culture-portraits` pins the pair |
| 3 | `PHOTO_FILTERS_DEFAULT` | `src/render/camera.js:222` | starting photo-filter state | **missing** | **FIX (wire or DELETE with D3)** | on branch only tests; pause photo entry gone; no `src` writer of `photoMode.active` |
| 4 | `BODIES_LEAN_DEFAULT` | `src/render/instanceLayer/leanBodies.js:43` | instance-layer body feed | #6 FIX | keep (catalog) | catalog says turning it on draws nothing yet; on branch is not player-visible |
| 5 | `PASSES_LEAN_DEFAULT` | `src/render/leanDrawProof.js:49` | lean pass proof | #3 ON | keep (catalog) | off branch live; tested flip |
| 6 | `EFFECTS_LEAN_DEFAULT` | `src/render/vfx/gpuParticlePool.js:58` | GPU particle pool | #4 ON | keep (catalog) | off branch live; tested flip |
| 7 | `DECAY_POSITIVE` | `src/systems/factions.js:63` | positive reputation decay | **missing** | **DELETE the branch + constant** | true branch unreachable; spec is negative-only |
| 8 | `SWARM_PERKS_REACH_RUN` | `src/systems/runSession.js:114` | perks into run telemetry | #24 DELETE | delete gate + readers | `:361` computes `perks` then discards them when false |
| 9 | `SWARM_WEAPON_LEVELS_ON_SALE` | `src/systems/survivalDraft.js:106` | weapon-level sale path | #24 DELETE | delete gate | `:1461` makes `fittedIds` empty when false |
| 10 | `PRESENTATION_LEAN_DEFAULT` | `src/ui/hudLeanInputs.js:30` | lean HUD/activity | #5 ON | keep (catalog) | off branch live; one stale test noted there |
| 11 | `telemetryDemand` | `src/core/simCoreFlags.js:24` | per-body physics telemetry demand | #7 FIX | keep (catalog) | off branch live; three owners opt in |
| 12 | `floorGravity` | `src/core/simCoreFlags.js:153` | Foundry floor law | #16 ON | **FIX: flag flipped true, delete off arm + baseline entry** | `physics.js:4235`, `contactShadowReceivers.js:12` still branch on it; comment still says "DEFAULT OFF"; baseline stale |

**Not in the guard's scan (object keys / lowercase), catalogued already:**
`momentumInherit` is `false` in both `PRODUCTION_FEATURES` and `LEGACY47A_FEATURES`
(`src/runtime/runtimeProfiles.js:14,77`) with three live readers (`gunnery.js:99`,
`aiFireIntent.js:709`, `weapons.js:3359`); catalog #30 says DELETE. `FIELD_FLAGS.enabled` and
`PLANET_FLAGS.enabled` start `false` but production seeding sets them true, so they are profile
defaults, not off switches.

**Off branch is the only live branch (flag first):** `CULTURE_FACES_SHIPPED` (art absent),
`HAZARD_TOTEMS_DEFAULT_ON` (not flipped), the four lean flags (not flipped), `telemetryDemand`
(off by design), `SWARM_PERKS_REACH_RUN` / `SWARM_WEAPON_LEVELS_ON_SALE` (off by design),
`DECAY_POSITIVE` (spec is negative-only), and `PHOTO_FILTERS_DEFAULT` (its on branch has no player
entry). Those are the rows where "switch it on" is not a one-line flip: each needs its feature built
or deleted.

**Default flipped, dead branch still ships:** `floorGravity` is the one confirmed in the baseline.
Outside the guard's scan, `ORRERY=true` still ships its false arms (catalog #25),
`LATCH_NINE_RELEASE_PROMOTED=true` and `WHOLE_SHIP_LOD_RUNTIME_DEMOTION=true` still carry false arms
(D6), and `TRANSPORT_LEAN_DEFAULT=true` is an unread constant (catalog #1). These are not off
switches, but they are the same "one value everywhere" waste the rule targets.

**Baseline hygiene:** `floorGravity` is still in the baseline even though it is now `true`; the guard
prints it as "gone" and does not fail, so the file no longer describes the shipped state. After D4 it
must be removed (12 → 11). When D3/D5 resolve, remove `PHOTO_FILTERS_DEFAULT` and `DECAY_POSITIVE`
(9). Do not remove an entry while the on branch still has no live caller.

---

## 4. Mid-build, do not delete

| Area | Why | Evidence |
|---|---|---|
| Photo mode (`camera.js` block, `photoMode` guards) | The pause photo surface was deleted while the camera/render side stayed; `ui-screens.del-media-dead` owns pause.js and the catalog says "Photo stays". The working tree is dirty in the render/UI lanes. | D3; `jobs-v2` intent; catalog row 10 |
| `HAZARD_TOTEMS_DEFAULT_ON`, the four lean flags | Catalog marks them ON; other agents are flipping switches in the dirty tree (`defaultSettings.js`, `graphicsProfileBootstrap.js`, `renderer.js` are modified). Judge the flip at HEAD, not from dirty values. | `git status` sample; catalog #3/#4/#5/#15 |
| `floorGravity` cleanup | Flag is already true but the off arm and replays belong to catalog #16; a builder may be mid-re-record. | D4; catalog #16 |
| `src/core/inputRing.js` | Mid-build for `engine.wire-input-ring-core`; no src importer today (00b W18). | 00b W18; `inputRing.js` committed 12-07 22:36 |
| `src/data/starterBuilds.js` | Tool/test-only, but `content.purge-tools-to-scripts` plans to move it to `scripts/lib/`; not a delete. | job `content.purge-tools-to-scripts`; checker importer |
| `src/combat/masslineInvariants.js` | Already deleted; F8-ROPE-TEST brief is stale (D9). Do not "restore" it because a brief names it. | D9 |
| `src/data/swarmFortifyView.js` | Inventory says dead; it is the production bridge adapter for the live Swarm Fortify sim half. The UI panel was intentionally removed. | `laneSimulationService.js:86`; job `uiflight.cut-fortify-legacy-swarm` |
| `src/ui/views/hudStyles.js`, `src/ui/deckplate/*`, `src/ui/orrery/mobileFlightLayouts.js` | Build-time CSS sources for generated sidecars, not runtime imports; deleting them breaks the HUD build. | `buildUiCssSidecars.mjs`; `src-reachability.baseline.json` |

---

## 5. Convergence / removal shortlist

1. **Event receipts** (D1): one producer/consumer census gate; delete test-only emits owner by owner,
   starting with `faction_pitborn`, `faction_meridian`, `faction_vael`, `faction_verge`, `tallyho`,
   `archive`. Rewrite each test to assert state. Keep names with a special500/audio/chronicler
   consumer.
2. **Dead subscription trio** (D2): delete `ui:restockBombRack`, `ui:endgameConfirm`,
   `ui:heliosBay7Scan` and the two handlers; rewrite 7 tests to the live aliases; regenerate the
   surface; correct `ui:endingArchiveOpen`.
3. **Photo mode** (D3): owner decision. Wire a real entry (pause or Settings) and one route test, or
   delete the camera block, guards, binding label and tests. Do not leave it test-only.
4. **floorGravity** (D4): delete the flag and both off arms; remove the baseline row; re-record the
   14 Swarm/boss replays per catalog #16.
5. **DECAY_POSITIVE** (D5): delete the constant, the `else if` arm and the baseline row.
6. **Save write-only keys** (D7): remove the six keys; keep the save round-trip test as the guard.
7. **Always-on constants** (D6): inline/delete the false arms or document them as probe-only.
8. **Inventory regeneration** (D8): do not use `inventory.json` as a delete list until it is
   regenerated with the current tree; fix the five live-file entries by hand if regeneration waits.
9. **Stale brief** (D9): strike the masslineInvariants clause from F8-ROPE-TEST before it runs.

---

## 6. Suspicions (unproven)

1. **The 780-name count is a literal census.** Events built by string concatenation, or subscribed
   through a constant table in another file, would be missed; the four table-driven `bus.on(type)`
   sites were checked and their names are literals in the same file, so the count is a lower bound on
   dead names, not an upper bound. External telemetry/probes outside `src` could still read some.
2. **Some faction receipts may be future content**, not waste (voice lines, HUD beats). The census
   proves no current consumer; the product call per faction is the owner's. The `heat:add` precedent
   shows one of them can be a real missing effect.
3. **Photo mode may be intentionally retained** for a later store/codex surface (the catalog says
   "Photo stays"). D3 is a wiring gap, not a deletion order.
4. **`ui:endingArchiveOpen` may be the first of several stale entries** in the generated dead list;
   the list is emitted from a script that predates the pause change. Regenerate before deleting any
   "dead subscription" by name.
5. **`masslineOrbitTelemetry.js` is tool/lab-only** (imported by `src/testing/lab/runScenario.js` and
   `scripts/lib/masslineControlLab.mjs`), not player-dead. A naive inventory delete removes the rope
   verifier's measurement seam; the job catalog only deletes it after the property test lands.
6. **`starterBuilds.js`, `beatStandard.js`, `factionRegisters.js` are validators, not dead content.**
   They are imported by check scripts and tests; `content.purge-tools-to-scripts` moves them, and the
   story AGENTS note explicitly says not to import the latter two from the sim loop.
7. **No planted data table was found with a dead receipt trigger.** I sampled 13 special500 triggers
   (`history:deadNoted`, `deniable:fenceThanked`, `coldburnRey:raceSettled`, `wreckEcology:scavenged`,
   `planet:plungeStage`, `claim:convoyDocked`, `story:kurtzLedger`, `aceMemory:returnRequested`,
   `npc:hailed`, `calendar:marketDay`, `news:headline`, `choir:bellHeadRing`,
   `encounter:namedCaptainDefeated`); every one has a producer in `src`. This does not cover all
   ~100+ receipt rows.
8. **`state.render.photoMode` reads in `feel.js`/`racingHud` may be harmless** (false checks), but
   they are permanently false and cost a property read per frame in the affected loops.

---

## 7. Clean bills (verified, do not re-audit as dead)

- **Save section table has no dead section.** Every one of the 115 `def(...)` rows in
  `src/save/sectionTable.js` reaches a restore/deserialize path in `_restoreChunks` or a dedicated
  restore method; the three feature adapters (`breakwaterSpur`, `counterweightCircuit`,
  `salvageTender`) each capture and restore through `_restoreChunks`. The only write-only keys are the
  six in D7.
- **All 13 feature folders are wired.** `src/features/*` is registered through
  `proExperienceSystems.js`/`registry.js`/`nodeSystemFactoryTable.js`; no orphan feature folder.
- **`test/src-reachability.baseline.json` known orphans are build-time/tooling by design** (Deckplate
  CSS fragments, HUD CSS source, thruster atlas encoders, kit lab, command-deck lab, flight-preview
  stage). The ratchet only shrinks; no new player-route orphan was found.
- **The `src/data/encounters` catalog is fully generated** (`index.generated.js`) and the authored
  set-piece/mega-heist tables are imported by `missionShared.js`/`missions.js`; no orphan encounter
  bank found.
- **The plant bank has one registration point** (`plantsRuntime.js`) and the files sampled are
  imported there; no orphan plant factory found in the sample. Not an exhaustive 250-file walk.
- **Debug URL/env switches are not feature switches.** `?perf`, `?frameTruth`, `?drawcensus`,
  `?bufferResizeDiag`, `?simGap`, `?titleLab`, `SF_PROBE6`, `SF_QUERY_VERIFY`, `SF_CLASSIFY_VERIFY`
  are diagnostic/dev-only, named in the built-but-off "not findings" list or the new guard's
  `EXCLUDED`. `SF_DEV` is the one dev switch and is documented in `core/devMode.js`.
- **`ui:endingArchiveOpen` is live**, not dead: `pause.js:485` emits it to `story.js:248`. The
  generated surface's dead-list comment is stale.
- **The new switch guard's baseline is well-formed at HEAD** (12 entries; no new default-off switch
  was found in the static read). The guard itself was not executed in this pass (no shell lane); the
  two uncovered entries are additions to the review list, not new switches, and the test's max count
  enforces the shrink.

---

## 8. Limits

- No full-file AST pass for unexported functions: the full scan would need a parser run over 3,811
  modules, and the shell lane was unavailable during this pass (each finding above was proven by
  identifier/import/call-chain grep instead). The two dead handlers are certain; the count of other
  private dead helpers is not.
- The 780 event names are a literal-string census, not a dynamic-name analysis; the sample checks
  cover the largest families and the four table-driven subscription seams.
- Assets are not traced end-to-end (00b and the first audit own that); the culture-face and
  cinematic/boot examples were checked because they are named in the catalog.
- Runtime reachability of the photo-mode branch was not booted; the proof is static (no production
  caller of the entry functions).
- The shared working tree is dirty; findings in files another agent is editing may be mid-build.
  Judge D3, the lean/hazard flips and floorGravity against the HEAD hashes above before acting.
