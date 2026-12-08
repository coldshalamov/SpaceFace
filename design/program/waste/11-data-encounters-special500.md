# Data: encounters / special500 / flavor / factions — waste audit 2026-12-08

**Scope:** `src/data/encounters/**` (375 top-level files + 18 `capital-boss/` modules, 85,834 top-level lines),
`src/data/special500/**` (25 files, 14,429 lines), `src/data/flavor/**` (12 files, 3,556 lines),
`src/data/factions/**` (15 files, 1,319 lines). Also read as the folder's front door:
`src/data/encounters.js`, `src/data/factions.js`.

**Read first:** `AGENTS.md`, `.devshots/perf-audit-2026-12-07.md`,
`.devshots/waste-audit-2026-12-08.md`, `plans/first-hour/jobs-v2.json`; plus
`design/program/dust/EXPOSURE_AUDIT.md` where it already records reachability, so this report does not
re-discover it. Nothing below re-reports 00a/00b findings except where explicitly marked an extension.
**I changed nothing except this report.** No build, no boot, no tests run; all evidence is static
reads/greps (a transient shell failure stopped the last scripted export scan, not the reads).

---

## 1. Coverage ledger

C1 runtime · C2 dead · C3 competing · C4 fragile · C5 context · C6 shouldn't · C7 save/load.
**C** clean, **F** finding, **Q** already reported/known (not re-proposed), **—** no surface.

| Area | Surface read | C1 | C2 | C3 | C4 | C5 | C6 | C7 |
|---|---|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| `encounters/` numbered modules (367) | all 367 imports verified against disk (0 orphans); 317 carry a `runtime` export (221 `compileVignette(spec)`, 96 hand-written, incl. 5 `E1_ENCOUNTER_RUNTIMES`); 50 data-only shells. Full reads: 010, 344, 350, 362, 364, 391, 401, 700, 705, 706, 902, 1100, 1203, 1204, 1310, 1323, 170; all 96 searched for tick/event/full-scan patterns; all 221 specs checked for the same compile shape; all 50 shells read structurally | F | F | F | F | F | F | F |
| `encounters/` support | `catalog.js`, `shape.js`, `index.generated.js` (742), `planning.js`, `presentation.generated.js`, `set-piece-authored.js`, `capital-boss.js`, `mega-heist.js`, 18 `capital-boss/*`; full reads of catalog/shape/planning/capital-boss/shared/tollman/set-piece head/mega-heist | F | F | F | F | C | F | — |
| `special500/` | 25 files; full reads of `index.js`, `entries.js`, the slice, `spectacleLegs.js` head+tail, `special500Director.js`, `portraitBuoyLine.js`, `sommelier.js`; all 20 entry batches scanned for ids/kinds/dormant/trigger/payload shape; 737 entries total (500 + 20 annex + 200 annex2 + 17 annex3), 14 dormant | C | F | C | C | F | C | — |
| `flavor/` | 12 files; full reads of `catalog.js`, `index.generated.js`, `050-roaming-events.js`; all 10 packs scanned for id/kind/entry counts/text and source refs; corpus has its own validator | C | F | C | C | C | C | — |
| `factions/` | 15 files; full reads of `index.js`, `archive.js`, `choir.js`, `understory.js` head; all 14 kits scanned for exports, relations, palette, barks; `check-faction-kit` enforces symmetry | C | F | F | C | C | C | — |
| `encounters.js` (front door) | full | C | — | — | F | C | — | — |

Every file in the four folders was opened or scanned for exports/structure; "full read" means every
line of executable runtime. The 367 encounters are generated/uniform enough that per-file full reads
would add no evidence beyond the family statements below; the named exemplars were line-read.

---

## 2. Ranked findings

### 11-1 — The whole 367-module encounter catalogue, including 176 generated lived vignettes, is parsed, frozen and compiled on every boot; only a fraction is ever met
**Class 1/5/6.**

**Sites:** `src/data/encounters/index.generated.js` (367 static `import * as` + `buildEncounterCatalog`),
`src/data/encounters/catalog.js:27-54` (`defineEncounter` freezes + validates; `buildEncounterCatalog`
freezes, sorts and validates every shape again), `src/systems/vignetteInterpreter.js:718-813`
(`compileVignette` builds a phase `Map` and validates every phase at module eval),
`src/data/encounters/391…566-lived-*.js` (176 files, ~51k lines by sampled 274–350-line files),
`src/data/dustLane.js:33-50` and `design/dust/EXPOSURE_AUDIT.md §1.2` (dust lane cohort).

**Proof.** `ls` + import comparison: 367 numbered files, 367 imports, 0 orphans. The 367 indexed
modules are all reachable from `src/data/encounters.js`; the 375 top-level files total 85,834 lines /
3.3 MB of source, and there is no lazy import. 221 modules run `compileVignette(spec)` at module evaluation,
which builds one phase `Map` and validates every phase/step per module (roughly 4,000 phase objects
inspected per boot). 367 triggers are deep-frozen, 367 encounter records deep-frozen, and every shape
is validated twice (`defineEncounter` then `buildEncounterCatalog`). The 176 `391–566-lived-*` files
are ~59% of the folder's lines; 30 are the curated once-ever rotation (`livedRotation: true`), the
rest are offered by the dust lane at `DUST_MAX_PER_DAY = 2` per sector-day with once-ever
consumption, from a cohort the audit sizes at ~187 modules. Each lived file also duplicates its
`spec.choices` array verbatim in the default encounter, and its primary line / receipt copy is stored
again in `primaryLine`/`receipts` (e.g. `401` lines 28–44 vs 314–329, and `say_a` vs receipt `a`).

**Scale.** One-time boot cost, not a frame cost: 3.3 MB parse, 367 double-freeze walks, 221 compile
maps, 176 module wrappers and ~5k lines of duplicated choice/copy text. The exact milliseconds and
memory need the rationed boot; this report claims the work exists, not a measured hitch.

**Convergence/removal.** One authority already exists: `scripts/build-lived-vignettes.mjs` is the
source that writes these specs, and `compileVignette` is the runtime. Emit one generated
`livedSpecs.generated.js` table (`{id, spec, trigger, shape, meta}`), have one factory register 176
catalogue entries from it, and compile a spec on first fire (or at first catalogue use). Emit
`choices: spec.choices`, `primaryLine` from the `primary` phase, and receipts from the resolve
branches, instead of copying them in the generated module. Do not delete content; the same 176
authored specs move into one table. A second, independent step is to load the catalogue per sector
bucket rather than all 367 at boot, but that changes the planner's synchronous contract and should be
its own job.

**Risk.** Medium only because two checks pin the file count: `test/encounter-shapes.test.mjs:46-53`
and `scripts/check-encounter-shapes.mjs:26-35` compare authored files to `ENCOUNTER_MODULES`. Rewrite
them to count the generated table's ids. Lazy compilation must preserve `runtime.fireReady` and
`restoreSaved`; the lived specs have neither, and the 30 rotation modules are plain compiled specs.

**Guard.** Keep `check:encounter-index` and `check:encounter-shapes` green; add a test that the table
has exactly the 176 ids and that the eager module count drops to the non-lived set; one short boot
measure of time-to-first-frame before/after is enough per house rules.

---

### 11-2 — Hand-written encounter ticks re-scan every entity and rebuild AI records every tick
**Class 1.** (Extends 00a S1/U2 to the encounter runtimes; those audits did not cover `data/encounters`.)

**Sites and proof.**
- `src/data/encounters/700-the-weighing.js:51-61` `entitiesNear()` walks `state.entityList` and
  allocates an array + closure; called from `tick` at `:169` (casters around the barge) every tick and
  again at `:193` (cargo bodies around the player) while the player is in the ring. With 200 entities
  that is up to 2 × 200 distance checks per tick = ~24,000/s and ~120 arrays/s for the live encounter.
- `src/data/encounters/706-breaker-derby.js:148` walks `state.entityList` (or spreads
  `state.entities.values()`) every tick to find thrown bodies; O(all entities)/tick.
- `src/data/encounters/1204-the-mine-garden.js:158` walks `state.entityList` every tick while
  `!g.wellSeen`; if the player never deploys a well emitter (the common case) the scan runs for the
  encounter's whole lifetime for a condition that cannot become true until a field exists.
- `src/data/encounters/344-opening-hauler-raid.js:243` does
  `JSON.stringify(manifest.lines.map(line => [line.commodityId, line.qty]))` every tick and compares
  it to the string captured at fire, to detect a manifest change. The opening raid is the guaranteed
  first-hour beat (`earlyWindowGuaranteeDay: 0`, 60–170 s delay), so every new player pays ~60 string
  builds/s and an array alloc/tick for it.
- `src/systems/vignetteInterpreter.js:461-462` `applyMotion` rebuilds
  `d.entsOf(live).filter(...)` every tick, and `steerToward` (`:400-411`) allocates a fresh
  `ai.activity` object (spread of the old one) per ship per tick; a 4-ship scene writes ~240 activity
  objects/s. The scene vocabulary is used by all 221 compiled vignettes.

**Scale.** Single live encounter at a time, so this is not a frame-rate emergency; it is exactly the
"scan every entity per tick" pattern the owner flagged, on the content that runs most often. The
opening raid is the worst because it is guaranteed.

**Convergence/removal.** One scene query helper owned by `encounterDirector`/`crSituationKit`:
`bodiesNear(state, center, radius, filter)` using `state.entityIndex.collidables` (or a cached census
refreshed on a 0.25 s stride) for 700/706/1204. For 344, compare `manifestId`, `totalQty`, line count
and line tuples field-by-field, or recompute the fingerprint only on `cargo`/`pickup` events. For
`steerToward`, keep one activity record per entity and overwrite its fields (or write motion only on
a 6–10 Hz stride); the AI consumer reads the current record, so no aliasing test has failed yet but
this is the one change that needs a behavior check.

**Risk.** Low for the read-only censuses (same bodies, same predicate; test equality against the old
walk). Medium for activity reuse if the AI holds the object across ticks; stride-gate first.
**Guard.** A unit test per converted encounter comparing the helper's result to the old full walk;
`check:sim` exact for the 344 fingerprint (it changes only how the comparison is computed).

---

### 11-3 — Two encounter-runtime systems and ~80 copies of eight scene helpers across 96 hand-written runtimes
**Class 3/5.** (The scoped instance of 00b W3/W17 for `entityById`/`flagsOf`; the release/scene
helpers are new.)

**Sites / counts (name census over `src/data/encounters`).**

| Helper | Copies | Exemplars |
|---|---:|---|
| `releaseCast(live)` | 14 | `700:43`, `701:46`, `702:37`, `703:34`, `704:38`, `706:36`, `351:186`, `352:72`, `353:39`, `354:42`, `355:46`, `356:47`, `357:52`, `358:45` |
| `releaseSquadToWorld` | 4 | `344:135`, `350:66`, `362:31`, `367:32` |
| `blockersNear` | 9 | `1100:58` … `1106:65`, `568:57`, `569:59` |
| `dist` | 22 | `1100:56`; `src/systems/crSituationKit.js:8` (kit) vs local copies |
| `alive` | 10 | `1100:108`; `crSituationKit.js:10` |
| `findLayout` | 8 | `1100:79`, `1101:57` … `1106` |
| `entityById` | 9 | 00b W3 already names 1100–1106/568/569 |
| `flagsOf` | 4 | `1320:64`, `1321:46`, `1322:54`, `1323:89` (00b W17) |

**Proof.** `blockersNear` bodies are byte-identical except `e.id === state.playerId` in 1100–1106/569 vs
`e.id === ignoreId` in 568 (a real fix that did not reach the other eight). `releaseCast` bodies are
byte-identical; `344.releaseSquadToWorld` is the fuller version because it also clears
`state.encounterDirector.squadMembership`, which the other 17 do not. `crSituationKit.js` already
exports `dist`, `alive` and `entityById`, so 1100–1106/568/569 are importing a physics helper while
re-declaring three helpers the encounter kit owns.

**Scale.** ~500 lines of exact duplicate helper code; every fix must be made up to 22 times, and the
568 `ignoreId` divergence proves that already happened once. The two-system split (221 compiled specs
vs 96 hand-written controllers) is the larger context cost: the same verbs (`say`, `grant`, `rep`,
`cost`, `offer`, `await`, `motion`) exist in the interpreter and again in bespoke files.

**Convergence/removal.** Keep `vignetteInterpreter` as the scene-verb authority and `crSituationKit`
as the small read/write kit; add one `src/data/encounters/sceneKit.js` (or extend `crSituationKit`)
with `blockersNear(state, center, radius, ignoreId = state.playerId)`,
`releaseCastToWorld(live, state, onRelease)`, `dist`, `alive`, `speedOf`. Migrate the byte-identical
1100–1106/568/569 first, then 350–390/700–706. Do **not** port the 96 bespoke controllers at once;
the ones with real physics (breakaway freight, nest, derby, weighing, boss scores) are the product.
The mechanical slice is helpers + the simple literary controllers (351–358) where the verbs already
have interpreter equivalents.

**Risk.** Medium: release semantics differ (362 calls `stopWatch`; 344 clears membership). The helper
takes an `onRelease` hook so each caller keeps its side effect. Helper reads must return exactly the
old membership; test per family. **Guard.** A grep ratchet per helper name (only the kit definition
remains) and one focused test per migrated family; `check:sim` exact (these are reads and roster
bookkeeping, not combat math).

---

### 11-4 — The encounter "variety" feature writes two save fields and emits an event that nothing reads
**Class 2/7.**

**Sites.** `src/systems/encounterDirector.js:2772-2777` (push `resolvedFingerprint` and `varietyKey`
into `dir.stats.recentFingerprints`/`recentVarietyKeys`, cap 12), `:2807-2813` (emit
`encounter:fingerprint` on every resolve), `:5358-5366` (normalize both arrays on load),
`:1484-1500` (`_serializeEncounterDirector` clones the whole `stats` object into the save);
`src/world/encounterCausality.js:92,157` computes `varietyKey`; `docs/EVENT_ROUTING.md:564` lists
`encounter:fingerprint` with consumer `—`.

**Proof.** Repo-wide grep for `recentFingerprints|recentVarietyKeys` returns only the writer, the
load normalizer, the baseline fixture trees, and save fixtures. No planner, UI, probe, or test reads
either array. `encounter:fingerprint` has exactly one emit site; the only listener anywhere is
`test/e1-encounter-phase-dispatch.test.mjs:38,155`, which asserts the emit count, not an effect.
`varietyKey` is computed for every encounter and only ever flows into that dead array/event
(`encounter:resolved` consumers use `causality.fingerprint`, not `varietyKey` — e.g.
`systems/v2FlavorRuntime.js:143-153`).

**Scale.** Two 12-entry arrays ride every save forever; one object + event per encounter resolve; one
hash/string build per encounter. Small, but it is false state that says the game tracks variety when
nothing consumes it, and a test keeps the dead event alive.

**Convergence/removal.** Delete the two arrays, their normalizer, the `encounter:fingerprint` emit, and
`encounterCausality.varietyKey` (verify no external consumer; grep says none). Keep
`resolvedFingerprint`/`causality.fingerprint`, which `v2FlavorRuntime` actually uses. If variety is a
wanted product feature, give it one real consumer first (e.g. the planner's unseen-shape bias reads a
`Set`), then persist only that; do not keep the receipt for a test.

**Risk.** Low; absent arrays normalize to `[]` already, so old saves load. Tests that assert the event
or the array are rewritten to assert the real effect or deleted. **Guard.** A grep ratchet
(`recentFingerprints|recentVarietyKeys` → 0) plus the existing save-roundtrip test.

---

### 11-5 — After the dust lane, the five K1 presence hooks are dead content and the two follow-on stubs are future placeholders
**Class 2/6.**

**Sites.** `src/data/encounters/170-k1-understory-salvager.js`,
`180-k1-fulfillment-fixed-route.js`, `190-k1-archive-reading-room.js`, `200-k1-pitborn-yard.js`,
`210-k1-verge-observer-prism.js`; `300-depth-h6-vael-enforcement-follow-on.js`,
`310-depth-h8-mass-migration-follow-on.js`; `src/data/factionPresence.js:57-97` (the presence nodes),
`src/systems/factionPresence.js` (the shipped system), `livedWorldDirector.js:216-223`,
`dustLane.js:41-50`.

**Proof.** All five K1 modules have `weight: 0`, `zoneTypes: []`, `gates.externalOnly: true`,
`proximity: false`. The planner rejects empty zone sets; the lived tick rejects non-`livedRotation`;
the dust lane rejects empty `zoneTypes` (`isDustLaneEncounter` line 44). The five ids occur only in
their own file and `presentation.generated.js`; `presenceNodeId` occurs only in the data rows; no
`requestAuthoredEncounter` caller names them; no `jobs-v2` job and no design doc names a future
dispatcher. `src/systems/factionPresence.js` is the shipped presence runtime and never requests an
encounter. The dust audit already counted them dark before the lane; the lane cannot light them
because of the empty zone list, so they remain the residue. The two follow-ons are `followOnStub`
scripts that "never resolve" by contract, have empty zones, and their `follows` field is read by no
code (`grep "\.follows"` → only the property names in the schema/allowlist).

**Classification.** The K1 five are **dead code relative to the shipped presence system** (the system
exists, the hook was not wired). The two follow-ons are **future-authored placeholders** — a product
call; either keep them in a content backlog outside the live catalogue or delete.

**Scale.** 5 × ~20 lines + 2 × ~21 lines; 7 catalogue entries, 7 freezes, 7 registry slots; negligible
runtime, real context and a false "we have K1 scenes" signal.

**Convergence/removal.** Delete the K1 five and regenerate `index.generated.js`; move the two
follow-on ids to a design backlog or delete. Add a catalogue reachability test: every entry is either
planner-schedulable, named by a `requestAuthoredEncounter`/`restoreEncounterRecord` caller, or on a
shrinking `deadContent` allowlist. **Risk.** Low; confirm no content job in flight (none found).
**Guard.** `check:encounter-index` + the new reachability test; `check:encounter-shapes` file count
drops with the modules.

---

### 11-6 — Capital-boss id authority is duplicated; 20 re-exports are unused and 14 ids are hardcoded in `swarmMode`
**Class 2/4.**

**Sites.** `src/data/encounters/capital-boss.js:29-64` (15 id constants, 6 dead, + 14 encounter
re-exports + `CAPITAL_BOSS_ENCOUNTERS`), `src/data/missionsData.js:2365` (a second
`export const CAPITAL_BOSS_ENCOUNTER_ID = 'capital_boss_hulk'`, used at `:2382,2622`),
`src/data/swarmMode.js:472-624` (14 literal `capital_boss_*` score ids), `test/pq-152-02-capital-boss.test.mjs:177-178`
(compares the two constants).

**Proof.** Export census: no file outside `capital-boss.js` names any of the 14 `*_ENCOUNTER` object
re-exports or six of the id constants (`TOLLMAN`, `ALA`, `BROOD_QUEEN`, `TENDRIL`, `ANVIL`, `CRANE`);
the used constants are `CAPITAL_BOSS_ENCOUNTER_ID` (systems), `FOREMAN` (systems/story), `REGENT`
(survivalWave), and six more only in tests. The same string `'capital_boss_hulk'` is declared in two
files. `swarmMode` uses 14 string literals although the constants exist, which is why the six listed
have no production reader — the two sources can drift silently (the existing test guards only the
Hulk id).

**Scale.** 20 dead exports + 14 hardcoded ids; an id rename must touch 2 constants + 14 literals + the
boss module ids (the `CAPITAL_BOSS_ENCOUNTERS` keys are the real map).
**Convergence/removal.** Make `CAPITAL_BOSS_ENCOUNTERS` (keyed by each boss module's `id`) the one
table; import the used id constants in `swarmMode` and delete the 14 object re-exports; move
`CAPITAL_BOSS_ENCOUNTER_ID` to one leaf (`capitalBossIds.js`) or import it from `capital-boss.js` in
`missionsData` (no cycle: `capital-boss.js` imports only boss modules). **Risk.** Low; keep the ids
`tollman/ala/...` stable because they are save/mission fields. **Guard.** Existing capital-boss score
test continues to pin ids; add a grep ratchet for the literal ids outside the boss data.

---

### 11-7 — Authored set-piece / mega-heist lookup is implemented twice and the two data helpers are dead
**Class 2/3.**

**Sites.** `src/data/encounters/set-piece-authored.js:7-19,347-394` (`freezeActors` + `piece` +
`authoredSetPieceEncounter`), `src/data/encounters/mega-heist.js:4-16,61-65` (identical
`freezeActors`/`piece` + `megaHeistEncounterById`), `src/systems/missionShared.js:182-185`
(`authoredEncounterOf` reimplements the combined lookup inline).

**Proof.** Both data helpers have zero callers in `src`, `test`, `scripts`, `tools`; the only live
lookup is the inline `AUTHORED_SET_PIECE_ENCOUNTERS[definition.id] || MEGA_HEIST_ENCOUNTERS[definition.id]`.
The two scaffold functions are identical bodies. **Scale.** ~25 duplicate lines; three ways to answer
"which authored piece is this".
**Convergence/removal.** Keep `missionShared.authoredEncounterOf` (it is the mission-facing authority)
or move the merge into `set-piece-authored.js`; delete the two dead helpers and the duplicate
scaffold in `mega-heist.js` (import `piece` from the other file, or merge both tables into one
`authoredPieces.js`). **Risk.** Low; tests import the tables directly (`authored-set-piece-catalog`).
**Guard.** The existing catalog validator; one lookup test for both tables.

---

### 11-8 — `FLAVOR_TEXT_ENTRIES` is built at module load for script-only consumers
**Class 1/2/6.**

**Sites.** `src/data/flavor/index.generated.js:29` calls
`collectFlavorTextEntries(FLAVOR_MODULES)`; `src/data/flavor/catalog.js:41-79` walks every pack and
deep-freezes a new object per `text` node; consumers are only
`scripts/check-flavor-corpus.mjs:11,43,107` and `scripts/lib/blurbVoiceSources.mjs:7`.

**Proof.** Grep over `src` finds no runtime importer of `FLAVOR_TEXT_ENTRIES`; the runtime systems
import `FLAVOR_PACKS`/`FLAVOR_SOURCE_BY_REF` (`e1EncounterRuntime.js:5`, `v2FlavorRuntime.js:10`,
`ui/station/adBoard.js:35`, `data/bandRadio.js:9`, `setPieceMissionOffers.js:9`,
`uniqueWrecks.js:6`, `ui/uniqueWreckRumorSurface.js:6`). The index module is evaluated in the sim
realm and again wherever the UI imports it, so the corpus walk/freeze can be paid twice.
**Scale.** 10 packs / 3.5k lines / hundreds of text nodes → one frozen object each at load, for a
consumer that only exists at check time.
**Convergence/removal.** Move the `collectFlavorTextEntries` call into
`scripts/lib/blurbVoiceSources.mjs` (it already imports the index) or a new `scripts/lib/flavorCorpus.mjs`
that imports `FLAVOR_MODULES`; keep the pure function in `catalog.js`; stop exporting the prebuilt
array from the generated module. **Risk.** None; scripts only. **Guard.** `check:flavor-corpus` uses
the helper; grep ratchet that no `src` file imports `FLAVOR_TEXT_ENTRIES`.

---

### 11-9 — The user-encounter `order` contract is stale and does not order the merged catalogue
**Class 4.**

**Sites.** `src/data/encounters.js:52-57` (comment: "user range starts at 1000, shipped orders end at
342"), `:100-103` (error: "shipped range is below it"), `:149-182` (`mergeUserEncounters`).

**Proof.** The shipped catalogue contains orders 1100–1323 and 8101–8205; the maximum is 8205, not 342.
`mergeUserEncounters` sorts only the user candidates by their own `order`, copies the shipped registry
first, appends accepted user records, then deletes `order`; it never re-sorts the merged registry, so
a user record with `order: 1000` lands after every shipped record regardless. `claimedOrders` tracks
only user orders, so a user order can numerically collide with a shipped order and nothing notices.
**Scale.** Every user JSON/mod; the field and comments teach a false contract.
**Convergence/removal.** Either re-sort the merged object by `order` (shipped catalogue order is the
base) and validate against shipped orders, or drop `order` from the user schema and order user
records by id. One rule, one comment, one validation message.
**Risk.** User content only; vanilla scheduling unchanged if user records are absent. **Guard.** A
test with a shipped order 1100 and user orders 1000/5000 asserting the merged order (or the absence of
`order`); update the error message.

---

### 11-10 — 25 dead exports and ~10 internal-only exports in scope (cleanup; part of 00b W6)
**Class 2/5.**

**Proof.** Export census over the four folders: 35 declarations have no external name hit; 25 are
dead even in-file (20 capital-boss exports — 14 object re-exports + 6 ids — `megaHeistEncounterById`,
`authoredSetPieceEncounter`, `PORTRAIT_WEATHER_CYCLE_DAYS`, `ARCHIVE_BARKS`, `CHOIR_BARKS`); the other
10 are used only in their
own file and should not be exported (`coastFrame` 1203, `restoredNestActors` 705,
`SPECIAL500_ANNEX_3`, `SPECIAL500_KINDS/CHANNELS/TRIGGER_TYPES/RACE_OUTCOMES`,
`SPECTACLE_TEMPLATES`, both `UNDERSTORY_TIDE_PUSHBACK_*`). Additionally 54 modules export
`spec` (the `lived_*` and `scene_*` families); only `test/vignette-formation-progress.test.mjs:4`
imports one — the other 53 exports are unnecessary API surface.
**Scale.** ~40 lines of dead body plus export surface; two dead bark tables duplicate lines already
authored in `ARCHIVE_REDACTION.pulseLine` / `ARCHIVE_READING_ROOM.usherLine` / `ARCHIVE_INDEX_HEAD.line`
and `CHOIR_CARRIED_RELIC.alarmLine/crackLine` / `CHOIR_BELLS.shatterLine`.
**Convergence/removal.** Delete the 25; drop the `export` keyword on the 10; drop `export` from `spec`
except the one test file (or import the one spec via a test-only helper). Delete the two bark tables
unless a voice is about to use them; if wired, make the structured records the source and delete the
duplicate strings. **Risk.** Low; no behavior. **Guard.** 00b's dead-export ratchet; do not double
count these in the repo total.

---

## 3. Minor / cleanups (not separate ranked findings)

- **`special500` sweep string churn.** `special500Director.update` loops 737 entries every 0.5 s
  (`CHECK_S`), and `firedAt`/`flagKey` build a fresh `` `special500.${id}` `` string for the `after`
  chain and the fired gate (2+ per entry per check ≈ 3k strings/s). The loop is otherwise cheap and
  self-throttled. Fix: precompute `entry.flagKey` once at module load (one authority: `flagKey`), or
  keep an in-memory `Set` of fired ids loaded from flags on init. No behavior change.
- **`encounterOrder` gaps** (1100, 1200, 8101…) are intentional ordering keys used by the generator
  and the migration proof; do not compact them.
- **`presentation.generated.js`** is a second full copy of the catalogue metadata (trigger/shape/
  squads) used by the renderer to plan decode-warm without importing the runtimes. It is generated
  and guarded by `check:encounter-index`; a legitimate duplicate, not a finding.
- **The 5 `spec`-only E1 handlers** are fine: `E1_ENCOUNTER_RUNTIMES` is one authority and all h1–h9
  are used.

---

## 4. Convergence shortlist (one authority, mechanical migration)

1. **Scene helpers** — `crSituationKit`/new `sceneKit`: `blockersNear`, `releaseCastToWorld`, `dist`,
   `alive`, `speedOf`. ~80 copies → 5 functions; start with 1100–1106/568/569 (byte-identical).
2. **Lived vignette table** — one generated spec table + one factory, compile on first fire; 176
   module wrappers and ~50k lines of boilerplate shrink; same content.
3. **Variety ledger** — delete `recentFingerprints`/`recentVarietyKeys`/`encounter:fingerprint`/
   `varietyKey` (or wire exactly one consumer first); one save shape, no false state.
4. **Capital-boss ids** — `CAPITAL_BOSS_ENCOUNTERS` + one leaf id constant; delete 14 object
   re-exports, replace 14 literals in `swarmMode`.
5. **Authored pieces** — one lookup/`piece()`; delete the two dead helpers and the `mega-heist`
   scaffold copy.
6. **Faction barks** — delete `ARCHIVE_BARKS`/`CHOIR_BARKS` or make the structured record the source;
   never keep two copies of the same line.
7. **Flavor corpus** — build `FLAVOR_TEXT_ENTRIES` in `scripts/lib`, not in the runtime index.
8. **User `order`** — re-sort merged catalogue or drop the field; one contract.

---

## 5. Suspicions (unproven; do not act without a check)

1. **`special500` has no mode/run gate.** The director is in the authoritative manifest and runs in
   every host; it never checks `state.run` or `state.mode`. Empty-sector `calendar`/`hashDaily`/
   `simWindow` entries could fire comms/news/memory during a Swarm run if the arena state keeps a
   sector or a story bag. This is a plausible product bug, not proven here; one Swarm boot/probe
   would answer it.
2. **The 3.3 MB eager catalogue cost may be smaller after minification.** The source bytes are exact;
   the parse/eval milliseconds are not measured. A single time-to-first-frame comparison is the
   rationed check.
3. **The 700/706 per-tick scans may be masked by small entity counts** in the sectors where those
   arenas spawn. The pattern is proven; the player-felt cost is not measured.
4. **Reusing one `ai.activity` record in `steerToward`** may be unsafe if the AI adapter retains the
   object across ticks; stride-gating the write is the lower-risk first step.
5. **The K1 hooks may be retained for a future presence-dispatch lane.** The presence system shipped
   without them and no job/doc names them; if the owner still wants K1 scenes, that is a product call
   to wire them, not a reason to keep them dark in the live catalogue.
6. **`recentFingerprints` may be read by an external telemetry probe** that greps a serialized state
   dump by field name. No `src/test/scripts/tools` reader exists; a capture tool would be the only
   blind spot.
7. **Some bespoke scenes declare `shape.choices` but never call `d.offerChoices` or implement
   `choose`** (e.g. `1203-the-declaration.js` has four choices, a physical scene, and no offer path),
   so the choice copy and labels are decorative. A per-scene audit would say whether the prose is
   meant to be read elsewhere; do not delete it until that is checked.

---

## 6. Clean bills

- **Determinism:** zero `Math.random`, `Date.now`, or `performance.now` in all four folders; encounter
  RNG is `d.stream(live, label)`/`state.rng` only. No `JSON.parse(JSON.stringify(...))` clones.
- **Catalogue integrity:** 367/367 numbered files imported; 0 orphans; `buildEncounterCatalog`
  rejects duplicate order/id and mismatched trigger/default; `check:encounter-index` regenerates the
  same graph.
- **`special500`:** all 737 entries share one validated schema; 14 dormant entries carry explicit
  `dormantReason` and are skipped; trigger types are a closed set; the annex waves ride the same
  director. `spectacleLegs` caches `lampCascade` expansion by row identity (`special500Spectacle.js:106-130`)
  and validates anchor zones/params against live tables; the runtime only emits owner-seam cues.
- **`flavor`:** all 10 packs are consumed (ad board, band, graffiti, roaming, hush, quiessence,
  landmark lore, set-piece offers, wreck rumors, rim POI lore); `FLAVOR_SOURCE_BY_REF` is the single
  source index; the corpus has its own validator and review digest. No runtime side effects.
- **`factions`:** 14 kits, symmetric relations enforced by `check-faction-kit`; `FACTION_BY_ID` and the
  four column indexes are the one row map; all tables are consumed except the two dead bark tables
  above. No dead whole modules.
- **Capital boss scores:** all 18 score modules are reachable through `CAPITAL_BOSS_ENCOUNTERS`;
  `requireCapitalBossEncounter` fails closed on unknown ids; plates/acts/beats are pinned by focused
  tests. The problem is the export surface/id duplication, not the data.
- **Save-aware exemplars:** `1310-tether-memorial-line.js` and `1323-the-tool-ledger.js` document
  single-writer ownership, use generation guards, and restore from semantic save records rather than
  entity ids. They are the pattern the other hand-written runtimes should follow.
- **Test-only code:** the only test-only functions in scope are the validators
  (`validateSpecial500`, `validateSpectacleLegs`, `validateAuthoredSetPieceEncounters`), which are
  schema tools rather than shipping behavior; no `*ForBench` setters or debug switches exist in these
  folders.

---

## 7. Limits

- No boot, GPU/GC measurement, or route run; per-tick counts are arithmetic from the call graph, not
  milliseconds.
- The 367-module family was scanned structurally (exports, trigger, runtime shape) and every
  hand-written tick was searched for full-list access; only the 20 named files were line-read in full.
  A dead branch inside an unread bespoke tick could remain.
- Dead-export census counts identifiers; a dynamic string reference or an external capture tool could
  read a reported field. The two save arrays were checked against `src`, `test`, `scripts`, `tools`,
  and save fixtures.
- The dust audit already records the pre-lane dark families; this report only claims the post-lane
  residue (K1 + follow-ons) and does not re-litigate the lane's sizing.
