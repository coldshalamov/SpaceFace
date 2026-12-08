# Waste audit 15 — save, runtime, testing, small areas

**Scope:** `src/save`, `src/runtime`, `src/testing`, `src/observability`, `src/economy`, `src/law`,
`src/shipjack`, `src/sports`, `src/gallery`, `src/physicalCargo`, `src/response`, `src/nemesis`,
`src/main.js`.
**Read first:** `.devshots/perf-audit-2026-12-07.md` and
`.devshots/waste-audit-2026-12-08.md`. Findings already in those reports are referenced, never
re-reported. **I changed nothing in the repo except this file.**
**Tree:** working tree at 2026-12-08. Line numbers are the tree as read; another agent's in-flight
edit may shift them.

---

## 1. Coverage ledger

`F` = finding below, `C` = clean bill, `Q` = already queued/known in the prior audits.

| Folder | Files | Lines | Read depth | Classes |
|---|---:|---:|---|---|
| `save/` | 16 | 14,242 | all 16 opened. Full: `saveWorker`, `sharedPlayerStore`, `sectionTable`, `registry`, `saveDirtyJournal`, `saveSyncGzip`, `saveStoreGeneration`, `slotStill`, `saveSlotIdentity`, `profileSettings`, `ironmanChoice`, `physicsSaveValidation`, `checksum`, `catalogStationRestore`. `saveSystem` ~3.5k/10.6k: header, update/autosave, capture, write, load/index, restore, normalize, worker protocol. `migrations` structure + first 120. | C1 F1-F3; C2 Q(W6/W11); C3 F4, Q(W11/W19/W22); C4 F4/F11; C5 Q(W12); C6 C; C7 F1-F4 |
| `runtime/` | 40 | 13,592 | Full: manifest (≈1-820 + export map), `laneSimulationService` (header, host, pack, tick projection, RPC), `resolveRuntimeManifest`, `runtimeProfiles`, `runtimeFingerprint`, `renderPath`, `presentationRegistry`, `registryLifecycle`, `createAuthoritativeRuntime`, `laneSystemFacades`, `representativeCombatActors` (330-529), `bindRuntimeToState`, `workerContinueTransition`, `survivalRoundPlan`, `bootFetch`. Scanned: `adventure*` recipes (8), combat draw/frame/publisher (6), `committedCombatFrame`, `projectileDrawFrames`, `localCombatPublication`, `nodeSystemFactoryTable`, `liveFlightStep`, `referenceInputTape`, `foundryVisualReservePlan`, `requiredCombatOutcomes`, `requiredWeaponOutcomes`, `flightActionLedger`. Headers only: remainder. | C1 F6/F9; C2 C; C3 F5/F7; C4 C; C5 F5 (`laneSimulationService` 3.65k); C6 F5; C7 C |
| `testing/` | 49 | 18,543 | All 49 enumerated. Full: `AGENTS.md`, `lab/index.js`, `lab/runScenario.js` (public boundary), `playerTruth/impulseObserver.js`. Headers/import surfaces for the rest (tooling by design). | C6 F5; otherwise C (tooling; no player route) |
| `observability/` | 2 | 625 | Both full. | C1 F10 (lab-only); else C |
| `economy/` | 13 | 3,605 | Full: `marketModel`, `customsRisk`, `freightCausality`. Headers/key paths: `stationConditions`, `demandModel`, `economyMath`, `economyModel`, `economyPulse`, `economyResources`, `economyMissionTerms`, `tradePlanning`, `stationMarketProfile`, `regionalSupply`. | C1 F6/F8; C2 Q(W6); C3 F11, Q(W10); C4 F11; C7 C |
| `law/` | 2 | 222 | Both full. | C |
| `shipjack/` | 7 | 1,085 | `model`, `market` full; `yardOperations`, `fleetOperations`, `componentProvenance`, `fleetPersistence`, `ownedOperations` scanned. | C (prior audit clean accepted) |
| `sports/` | 11 | 2,378 | `session` 1-240, `stepper`, `live` key paths; remainder scanned. | C1 Q(A6); C3 C |
| `gallery/` | 8 | 1,439 | `live`, `score`, `system` full; `venue`, `judge`, `catalog`, `validate`, `assets` scanned. | C1 Q(A6); else C |
| `physicalCargo/` | 3 | 411 | `captureKernel` full; `payloadMath`, `settlementGate` full. | C |
| `response/` | 11 | 3,198 | `runtime` key paths (create/step/report/snapshot), `live` known E6; `incidents`, `physics`, `pilot`, `settlement`, `gates`, `equipment`, `models`, `constants` scanned. | C1 Q(E6); else C |
| `nemesis/` | 3 | 544 | All full. | C (prior clean accepted) |
| `main.js` | 1 | 1,932 | Full. | C3 F7; C6 C (dev routes under `SF_DEBUG`) |

Classes: 1 runtime waste, 2 dead code, 3 competing implementations, 4 fragile coupling,
5 context sink, 6 things the game shouldn't do, 7 save/migration/loading.

---

## 2. Ranked findings

Ranked by (player-felt benefit × confidence) ÷ (removal risk + migration size).

### F1 — Every save stringifies the whole payload twice; the worker then parses it twice more
**[Class 7/1]** `src/save/saveSystem.js:1258,2117,2138,2232`;
`src/save/saveWorker.js:39-42,192,115,120`.

**Proof.** `serialize()` stringifies `data` only to hash it (`safeStringify(data)` → `fnv1a`, `:1258`)
and returns `data`. The manual writer then stringifies the *envelope* again (`_writeSlot:2232`). The
paced lane repeats the pair (`:2117` data hash, `:2138` envelope write). The worker repeats it once
more: `encodeSavePayload` stringifies data and envelope (`saveWorker.js:39-42`), then
`encodeSavePayloadFinal` `JSON.parse`s the encoded JSON for the preflight (`:192`), then
`gzipEnvelopeJson` `JSON.parse`s it again for the gzip wrapper (`:115,120`). A 2-3 MB save therefore
pays 2 stringifies + 1 hash on the writer lane and 2 stringifies + 2 parses + a byte scan in the
worker. The quota path adds a fourth full parse/walk of the bytes it just wrote
(`saveSystem.js:2334` `_prepareEnvelopeString(json)`).

**Scale.** Every manual save and exit save: main-thread JSON cost on the click task (a visible
hitch on a mature save). Every autosave: worker CPU and save completion latency. Not a per-frame
cost.

**Convergence.** One encode leaf that returns `{ dataJson, json, checksum }`, built from **one**
`JSON.stringify(data)` and one string assembly in the existing key order
(`...descriptor, checksum, data`). `_writeSlot` already accepts `options.json`
(`saveSystem.js:2218`), so the manual lane passes it. The worker can preflight the session/data
*before* encoding (`preflightSaveImport` already accepts the value with `.data`), and
`gzipEnvelopeJson` can take the descriptor/checksum it already has instead of re-parsing. Delete
the second stringify and both worker parses; keep one full-graph preflight walk.

**Risk.** The saved bytes and checksum are the compatibility contract: key order is
insertion-order-sensitive (`sectionTable.js:1-3`). **Guard:** byte-compare a fixture save and its
checksum before/after; run `check:save-schema`, `check:save-import-safety`, `check:save-fuzz`, and
one round-trip load.

---

### F2 — One successful save invalidates the whole slot index; the next menu visit re-reads and re-hashes every save
**[Class 7/1]** `src/save/saveStoreGeneration.js:38-53,97-100`;
`src/save/saveSystem.js:2782-2808,2849-2883,3737-3749`.

**Proof.** `localStorage.setItem` is wrapped to bump `saveStoreGeneration`
(`saveStoreGeneration.js:64-77`), and every save writes the primary + index. `_slotStoreSignature`
returns a cached `raws` Map only when `cache.sig === 'gen:'+generation`
(`saveSystem.js:2785-2794`); after a write the sig differs, so the next `listSlots`/Continue
enumerates every `sf.save.*`/`sf.recovery.*` key and `getItem`s every blob (`:2795-2801`), then
`_scanStoredSlots` runs a full-string `fnv1a` over each one — and a full parse/migrate for any blob
whose index hash is missing or foreign (`:3331-3348`). `deleteSlot` already avoids exactly this:
it splices the merged cache and stamps the new generation with a direct index write
(`:3737-3749`, with a comment naming the cost). The write path has no equivalent patch, although
`_publishSaveResult` has the new envelope in hand (`:2539`).

**Scale.** All slots × full save bytes per write; on a mature store that is several multi-MB
`getItem` copies plus an FNV pass per blob before an authoritative list/Continue consult can paint.
An autosave lands, then the next Continue/title consult pays the full rescan; the Save/Load card
view avoids the click cost only by kicking the same full walk asynchronously.

**Convergence.** In `_publishSaveResult`, patch `_slotIndexCache` with the same card
`_updateIndex` already builds (`slotCardFromEnvelopeData(slot, envelope, sectorNameOf)`), advance
the recovery card from the `write.mirrorPatch`, and stamp `sig:'gen:'+saveStoreGeneration`. Reuse
the `deleteSlot` pattern; keep the generation walk as the authority for *external* writers. The
index remains a cache, not the source of truth.

**Risk.** A missed second key (recovery copy, older-autosave history) can leave one stale card;
patch every key the write reports. **Guard:** a test that saves, then calls `listSlotsIndexCards()`
with a `localStorage.getItem` spy and asserts zero blob reads (and one read on an external write).

---

### F3 — Manual save and pre-load rollback each deep-copy the whole snapshot a second time
**[Class 7/1]** `src/save/saveSystem.js:2018-2032,6320,6672-6686,6731`.

**Proof.** `serializeData()` is built from the section table; every reader either clones
(`clonePlain` in the section fallbacks, `_callSerialize` clones unless the owner set
`saveSnapshotOwned === true`, `:1634`) or opts into ownership. The live Quick lane then
`structuredClone(captured)`s that already-detached graph (`:2026`) and even times it as a separate
`detach.structuredClone` phase. The rollback snapshot has the same shape: `serializeData()` then
`_prepareEnvelope({data})`, which `clonePlain`s the whole graph (`:6320`) and walks it again with
`preflightSaveImport` (`:6310`). Both paths pay a full extra copy of a multi-MB graph.

**Scale.** One extra deep copy per manual Quick save and per Continue from a live run (the latter
also does a full preflight/normalize of the *outgoing* world before touching the incoming save).

**Convergence.** Make the detach contract explicit: add a dev-only assertion that every captured
root is not reachable from live state, then remove the `structuredClone` at `:2026`. Add
`_prepareEnvelope(env, { detached:true })` for rollback capture to skip `clonePlain`; keep the
checksum skip it already documents (`:6669-6671`). If any section is later found to return live
references, fix that serializer (it is a contract bug), not every save.

**Risk.** A section returning a live array would let the worker encode observe post-capture
mutations. **Guard:** capture, mutate a live entity's position/hull, encode, and assert the bytes
match the pre-mutation capture; plus `check:sim` exact.

---

### F4 — The catalog-station restore map is built twice on every load
**[Class 7]** `src/save/saveSystem.js:9263,7027`; `src/save/catalogStationRestore.js:65-91`.

**Proof.** `normalizeRestorableData` validates by building `createCatalogStationRestore(...)` and
throws the result away (`:9263`); `_restore` then builds it again for the live restore (`:7027`).
Each build stringifies every saved station with a sorted-key replacer and walks story/missions for
alias-evidence collisions (`catalogStationRestore.js:70-80`).

**Scale.** Per load, once or twice per station + one evidence walk; small next to the save parse,
but pure duplicate work on the critical Continue path.

**Convergence.** Return the built map from `normalizeRestorableData` (it already mutates `data` in
place) and pass it through the prepared result; `_restore` uses it when present and keeps the
rebuild as the fallback for direct/test callers.

**Risk.** Low; the map is read-only restore bookkeeping. **Guard:** a load test injecting a counter
into `createCatalogStationRestore` and asserting one call; existing catalog-station tests.

---

### F5 — The shipped sim worker statically imports test and `scripts/` code
**[Class 6/3]** `src/runtime/laneSimulationService.js:64-109,2120,2569`;
`src/runtime/presentationRegistry.js:13-42`.

**Proof.** The worker module imports nine `../../scripts/lib/*` modules (`simReadModel`,
`simScenarioDriver`, `simCommandChannel`, `simEventBridge`, `simRealm`, `simSabEnvelope`,
`npcJobsMirror`, `ceresNinthMouthMirror`) and `../testing/playerTruth/impulseObserver.js`. The
observer is instantiated only inside the `playerTruthImpulseObserver` RPC (`:2119-2124`), but the
static import puts `testing/playerTruth/impulseObserver.js` (152 lines) and
`impulseReceipts.js` (566 lines) on every player's worker module graph; the scripts/lib modules are
production runtime dependencies living outside `src/`.

**Scale.** Constant context/bundle weight; the observer is inert until a probe installs it, so the
runtime cost is zero, but the shipped graph depends on the tooling folder and the test module can
be revived by any RPC caller.

**Convergence.** Move the observer to `src/sim/` (or make the RPC `await import()` it behind the
existing probe/dev gate); move the genuinely runtime-shared `scripts/lib` modules into
`src/sim/`/`src/core/` and leave thin script re-exports, or document them as the one shared
runtime library. No logic change.

**Risk.** Low; worker protocol is tested. **Guard:** an import-boundary check that `src/**` may not
import `src/testing/**` or `scripts/**` outside an allow-list.

---

### F6 — Market history recomputes every commodity's 64-point curve every 15 s
**[Class 1]** `src/runtime/laneSimulationService.js:2157-2171`;
`src/ui/station/screens/market.js:670,832,863`;
`src/economy/marketModel.js:272-300,414-431,486-519,755-774`.

**Proof.** With no `commodityId`, the `marketHistory` RPC loops every listed commodity and calls
`marketHistoryFor` (`laneSimulationService.js:2170`). Each call rebuilds 64+ points; each point
re-runs `eventsAffecting` over six event epochs and `regimeFactorAt` over up to three regime runs
(`marketModel.js:272-300,106-159`). The market screen requests the all-commodity form on open and
again every `MARKET_HISTORY_REFRESH_MS = 15_000` while docked (`market.js:670,832,863`), and copies
the whole map into its cache (`:854-861`). Only the newest point can change between refreshes; the
rest of the window is a pure function of a fixed `t`.

**Scale.** ~40-80 commodities × 64 points × ~10 hashes/event checks ≈ tens of thousands of hashes
per refresh on the sim worker, every 15 s docked; the UI already caches the previous arrays.

**Convergence.** Keep one bounded per-station history ring (the old 64-point ring this replaced) and
append the new tail on refresh, or memoize `priceHistoryPoints` per `(station, commodity, rounded t
window)`; the pure evaluator stays the authority. The screen's cache can then diff by request seq.

**Risk.** A cached point must be byte-identical to a fresh evaluation; event/regime edges must still
insert their kinks. **Guard:** a table test comparing cached history to `marketHistoryFor` at the
same simTime, including an event edge inside the window.

---

### F7 — `main.js` carries a second SHA-256 implementation
**[Class 3]** `src/main.js:1914-1918`; `src/runtime/runtimeFingerprint.js:104-106`.

**Proof.** `main.js` defines a local async `sha256Hex` using WebCrypto for the scenario contract
hash; `runtime/runtimeFingerprint.js` already exports a sync pure `sha256Hex` (used by
`saveSystem` and manifest fingerprints). Two implementations of one digest, one of which is never
reused.

**Scale.** Once per boot; correctness/context risk, not frame time.

**Convergence.** Import `sha256Hex` from `runtimeFingerprint.js` in `main.js` and delete the local
function (the runtime one is deterministic in Node and browser, no `node:crypto`). Keep the async
WebCrypto call only if a non-blocking contract is needed — it is not for one small JSON document.

**Risk.** None; same hex output. **Guard:** existing boot/scenario-contract checks.

---

### F8 — `stationInfo` scans the whole content registry before reaching its own Map
**[Class 1]** `src/economy/stationMarketProfile.js:16-32`;
callers `src/economy/marketModel.js:618,648,676,790`.

**Proof.** The module builds `STATION_INFO` once from authored `SECTORS` (`:4-14`), then
`stationInfo` prefers `state.content.sectors`, linearly scanning every sector and station before
falling back to the Map. `marketContextFor`/`marketRowsFor`/`marketRegimeStateFor` call it per
quote/row; the market screen and `market.js` quote surfaces use those per row per refresh.

**Scale.** 35 station comparisons per quote; bounded, but pure repeat work where the module already
has the answer. It also allocates a fresh info object (including a `services` copy) per call.

**Convergence.** Build the override map once per `state.content` in a `WeakMap` (the
`sectorEventContext` pattern at `marketModel.js:603-640`) and return the cached record; or make the
authored map the authority when `state.content.sectors` is structurally identical. Do not allocate
`services` copies on the read path.

**Risk.** Runtime content overrides must still win; key the cache on the registry object. **Guard:**
a test with an override sector/station asserting the override wins after the first call.

---

### F9 — Per-step feature-map snapshot/apply/restore allocates ~15 objects (labs/legacy only)
**[Class 1]** `src/runtime/createAuthoritativeRuntime.js:119-128`;
`src/data/featureFlags.js:132-164`.

**Proof.** `withFeatureMaps` calls `snapshotFeatureMaps()` (5 object spreads), then
`applyFeatureConfigToMaps` (clones the config, 5 more objects, and returns *another* snapshot of 5
objects that the caller discards), then restores. `step`/`runTicks`/`keepalive` all go through it.
The dedicated worker path is exempt (`dedicatedWorker ? fn => fn() : withFeatureMaps`, `:180`), so
this is lab/legacy-host cost, not the player worker.

**Scale.** ~900 small objects/sec at 60 Hz in labs/legacy hosts; no player impact today. Still a
"recompute something unchanged" pattern the runtime will carry into any future main-lane host.

**Convergence.** Snapshot once at init and restore only on dispose, or skip apply when the feature
config is the same frozen object (it is immutable per runtime). Remove the unused snapshot return
from `applyFeatureConfigToMaps` (only tests read it).

**Risk.** Lab isolation between sequential profiles; keep a test that steps two profiles in one
process. **Guard:** existing `authoritative-manifest`/profile tests plus an allocation count.

---

### F10 — `canonicalStateHash` deep-clones the snapshot twice and hashes it 8 times
**[Class 1/6]** `src/observability/sessionSamplers.js:92-110,112-119`.

**Proof.** `canonicalStateSnapshot(state)` already deep-clones every root key and entity through
`canonicalClone` (sorted keys). `canonicalStateHash` then calls
`stableObservatoryStringify(snapshot)`, which calls `cloneObservatoryValue` on the snapshot — a
second full deep clone — before `JSON.stringify`. It then runs `fnv1a` over the same encoded string
eight times (`:108`) to build a 64-char digest. Only `testing/lab/checkpoint.js` consumes it, so
this is lab-only.

**Scale.** Two full O(world) clones + 8 full-string passes per checkpoint in the lab; not the
player route.

**Convergence.** Stringify the already-canonical snapshot (cloneValue sorts keys) and compute the
digest in one pass, mixing lane/size into one FNV state; if the 8-lane shape is pinned, compute
eight 32-bit lanes in the same character loop.

**Risk.** Checkpoint digests change; re-record the lab goldens once. **Guard:**
`test/session-samplers.test.mjs` + checkpoint tests.

---

### F11 — `customsRisk` says it mirrors constants its owner now imports; the local copies are dead
**[Class 3/4, low, extends W6/W10 family]** `src/economy/customsRisk.js:20-30`;
`src/systems/economy.js:70-76,157-158`.

**Proof.** The header says the tunables "mirror the shipped economy.runScan tunables
(economy.js:46-50)", but `systems/economy.js` now imports `scanChance`, `FINE_MULT`, `BRIBE_FRAC`
from `customsRisk` (`:70-76`). The file still declares `BASE_SCAN = 0.25` and
`SCAN_LO/SCAN_HI` at `:157-158`, which are not referenced anywhere else in that file (the imported
helpers do the work). So the comment describes a mirror that no longer exists, and the local
constants are dead.

**Scale.** Constant context + a future divergence trap (someone edits the local constant expecting
the scan to move). Not on a tick path.

**Convergence.** In the systems owner's file (outside this brief): delete `BASE_SCAN`, `SCAN_LO`,
`SCAN_HI`; update the `customsRisk` header to name it as the single source, and import all three
there if a caller still needs them. One definition, one law.

**Risk.** Low. **Guard:** `test/economy-*`/customs tests that pin scan odds and fine totals.

---

## 3. Convergence shortlist (mechanical, one authority wins)

1. **One save encode pass** (F1): `saveWorker.encodeSavePayloadFinal` becomes the only stringifier;
   main and worker eliminate the checksum-only stringify, the preflight parse, and the gzip parse.
   Keep byte layout + fixture checksum.
2. **Delta-patch the slot index after a write** (F2): reuse `deleteSlot`'s cache splice
   (`saveSystem.js:3737-3749`) in `_publishSaveResult`; keep the generation walk for external
   writes only.
3. **Detach once** (F3): `serializeData()` is already detached by contract; delete the
   `structuredClone` at `:2026` and add a `detached` prepare for rollback capture.
4. **Runtime import boundary** (F5): the worker may import `src/**` only; move the impulse observer
   and the shared `scripts/lib` modules into `src/sim`/`src/core`, leave re-exports.
5. **History ring** (F6): keep the pure evaluator, append only the tail; the UI already caches the
   full map.
6. **One SHA-256** (F7): `runtimeFingerprint.sha256Hex` wins; delete `main.js`'s local copy.

---

## 4. Suspicions (unproven leads, ranked by payoff)

1. **`saveSnapshotOwned` coverage is the bigger save-capture cost.** `_callSerialize` clones every
   serializer that did not opt in (`saveSystem.js:1634`); 26 systems are marked, and many shipped
   systems are not. If an unmarked serializer already returns a fresh graph, its clone is pure
   waste on every save. Needs a per-system audit (out of this brief), then either mark the honest
   ones or move the clone behind a dev assertion.
2. **The market sidebar may not need every commodity's history.** `market.js:832` asks for all
   histories; if the screen draws one chart and a list sparkline, the RPC should take the visible
   ids. Check the actual consumers before building the ring in F6.
3. **`_prepareEnvelopeStringAsync` re-reads version/preflight state the worker just proved.** The
   `prepared.preflighted` guard is correct for old workers, but the main thread still calls
   `readSaveVersion` (`:6062`) and re-checks the envelope shape; harmless, not worth a row.
4. **Recovery-only slot cards after F2.** If the patch omits `_recoveryCard`, a recovery-only slot
   can serve a stale card until the next external write. Patch every key in `write.mirrorPatch`,
   not just the primary.
5. **`sports`/`gallery` status wrappers** are already A6 findings; do not re-open them without
   measuring. Their per-tick `publish()` is the same shape, not a new family.
6. **`stationMarketProfile` cache staleness.** If `state.content.sectors` can be replaced by New
   Game+ without replacing `state`, key the WeakMap on the registry object, not just `state`.
7. **`scripts/lib` may be intentionally runtime-shared.** If so, F5 is a naming/ownership problem,
   not a deletion; move and document rather than duplicate.
8. **`laneSystemFacades` save case exposes identical `delete` and `deleteSlot`**
   (`laneSystemFacades.js:131-134`). Keep both only if a live caller needs the alias; otherwise one
   name, one hop.

---

## 5. Clean bills (verified, not re-reported)

- **Save envelope/version/migration ladder:** one `CURRENT_VERSION` source, contiguous migrations,
  format → version ≤ current → checksum → migrate → one apply, cached previous-generation
  verdicts, atomic write + read-back rollback. Prior clean bill accepted and re-read at the key
  seams.
- **Autosave policy:** 10 s debounce, 5 min interval, one allocation-free hostile scan per calm
  retry second, chunked capture, worker fallback, supersede/rollback receipts.
- **`sharedPlayerStore.js`:** capability memo, tombstones, keepalive byte budget, serialized PUT
  chain, bounded boot fetch. No duplicate storage backend in this folder.
- **`saveDirtyJournal.js`:** bounded ring, clone-at-record, non-destructive peek, acknowledge by
  sequence. Clean.
- **Save byte measurement / gzip bounds:** `saveTextByteLength`, `decodeSaveEnvelopeForWriter`,
  fflate vendoring, 12 MiB ceilings. Clean.
- **Runtime manifest:** one init/update order, clock lists validated, mode scopes validated,
  event-only ids excluded from update, `getSystemClock` throws on a missing declaration.
- **`resolveRuntimeManifest` / `runtimeProfiles`:** frozen config, explicit slots in the hash,
  evidence class never upgraded. Clean.
- **`registryLifecycle` / `createAuthoritativeRuntime`:** deterministic teardown order, partial-init
  rollback, disposed-runtime guards. Clean apart from F9's lab allocation.
- **`renderPath.js`:** one memoized switch, documented precedence, no per-call env reads.
- **`law/`, `physicalCargo/`, `nemesis/`:** pure, bounded, no RNG/wall time on gameplay paths.
- **`shipjack/`:** bounded normalization, one-way terminal ids, quote fingerprint includes the
  economic facts. Prior audit clean accepted.
- **`observability/sessionReport.js`:** pure transform, seconds/ms split documented, no network.
- **`testing/`:** lab/tooling by design; public/internal certification boundary is explicit.
- **`main.js` dev routes:** all dev/probe imports are inside `SF_DEBUG_ONLY` and stripped from the
  player bundle.
- **Known, not repeated:** the save worker module/string twin (00b W11), the three/four card
  projections and `readSaveVersion` copies (00b W11/W19/W22), and the `saveSystem` 10.6k context
  sink (00b W12). Those remain open where their reports say so; this pass did not find a cheaper
  way to fix them than the ones already named.

---

## 6. Not verified / limits

- No boot, capture, or GPU/GC measurement (house rules). The save/load numbers above are
  allocation and parse counts, not milliseconds; the T4 batch is the only pricing lane.
- `saveSystem.js` was read at its seams, not line-by-line (3.5k of 10.6k). The finder relied on
  `git grep` callers for the write/load/index paths; a line-by-line read could find more dead
  normalization inside the 900-line normalize block.
- The dead-export census was not re-run (prior W6 covers it globally); this report names only
  folder-specific dead code that the prior report did not name.
- `testing/` was not line-read end to end: it is tooling, and the only shipped-surface risk found
  is F5.
- Suspicions 1-3 need a consumer/owner audit outside this read-only brief.
