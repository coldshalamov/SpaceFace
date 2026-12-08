# Waste audit 14 — audio, presentation, localization, input, chronicler, onboarding

**Scope:** `src/audio`, `src/presentation`, `src/localization`, `src/input`, `src/chronicler`, `src/onboarding` (111 files opened; ~35k lines including generated catalogs).
**Read first:** `.devshots/perf-audit-2026-12-07.md` and `.devshots/waste-audit-2026-12-08.md`. Findings already there are referenced, never re-reported.
**I changed nothing in the repo except this file.**
**Tree:** shared working tree at 2026-12-08; another agent's in-flight edit can move a line. Generated localization files moved during the sweep, so generated-file *state* is not asserted below; code-shape findings are.

Classes: **1** runtime waste, **2** dead code, **3** competing implementations, **4** fragile coupling, **5** context sink, **6** shouldn't-do, **7** save/load.

---

## 1. Coverage ledger

`F` = finding below, `C` = clean bill, `Q` = already owned by an open `jobs-v2` job (not re-proposed). A file may be both.

| Folder | Files | Lines | Read depth | Classes |
|---|---:|---:|---|---|
| `audio/` | 40 (+AGENTS) | 22k | Every file opened. `audioSystem` read section-by-section (headers, init, play/admission, baked shells, event handlers, frame loop, music, mine, tail); not every one of 11,836 lines. All others full. | C1 F2/F4/F15; C2 F7; C3 F5/F6/F9; C4 F5/F7/F9/F11; C5 F11; C6 F12; C7 — |
| `presentation/` | 29 (+AGENTS) | 6.5k | All full, including all 8 `momentMachine` files and `ADAPTER.md`. | C1 F3/F10; C2 F16; C3 F10; C4 F3; C5 F10; C6 F16; C7 — |
| `localization/` | 25 incl. generated (+AGENTS) | 3.7k + 18.6k data | All source and glossary full; generated catalogs sampled at head and via `READINESS`. | C1 F1/F8; C2 F8; C3 —; C4 suspicion 9; C5 —; C6 —; C7 — |
| `input/` | 1 | 18 | Full. | C |
| `chronicler/` | 8 (+AGENTS) | 1.7k | All full. | C1 C (A1 accepted); C2 C; C3 C; C4 C; C6 C; C7 F13 |
| `onboarding/` | 11 (+AGENTS) | 1.5k | All full. | C1 F14; C2 C; C3 C; C4 F14; C6 C; C7 C |

File marks:

- **audio** — F: `audioSystem`, `bombAudio`, `massAwareSound`, `voiceBudget`, `audioActiveSet`, `synth`, `barkVoice`, `roomTone`, `scoreDirector`, `themeMatrix`, `outputMix`, `hitVoice`. Q: `audioSystem`, `themeMatrix`, `scoreDirector`, `bombAudio`, `fieldAudio`, `combatVerbCues`, `combatFeedbackEar`, `minimalActionAudio`, `worldFeelSeams`, `cuePriorityBus`, `cueVariants`, `outputMix`, `environmentMix`, `threatEar`, `sampleLibrary`, `elementaryVoices`, `barkVoice`, `themeCompose`, `replayAudioTape`, `commissionCues`, `trailerScore`, `synth`. C: `bandBeds`, `barkPcmCache`, `combatJuiceCues`, `emergentPrimitiveVoice`, `gateThroatVoice`, `ironKrakenAudio`, `masslineInstrument`, `outputDeviceFollow`, `recipeCaptions`, `replayAudioWorklet`, `sectorScoreBeds`, `stuntScore`, `wreckCoolingVoice`.
- **presentation** — F: `capitalBossPresentation`, `cueArbitration`, `momentMachine` (test surface only, suspicion). Q: `cueArbitration`, `telegraphPriority`, `vfxAdmissionPriority`. C: `causalVfxGrammar`, `combatChoreography`, `cueRecipes`, `cueRecipesSignatures`, `cueSchema`, `customsWeir`, `enemyMindTells`, `flightOverheadMath`, `miningChoreography`, `releaseGhost`, `routeRibbon` (R3), `stationBerthStage`, `stationLifeClock`, `throttleAnswer`, `travelChoreography`, `wantedSearchVolume`, `worldSiteDamageStates`.
- **localization** — F: `pipeline`, `sourceText`. Q: `pipeline`, `domBridge`, `fonts`, `layout`, `gameLocalization`, `fiveLocales`, `storeCopy`, `idleWarmPolicy`, `barks`. C: `runtime`, `firstHourOverlay`, `glossary/*`, `catalogs/*` (generated data).
- **chronicler** — F: `persistence`. C: `ledger`, `logbook` (A1 accepted), `narrative` (A1), `normalize`, `schema`, `recordsWall`, `voiceBridge`.
- **onboarding** — F: `verbSpeech`. C: `rescueOpening`, `missingThree`, `powerSituations`, `fitFeel`, `openingQuiet`, `firstHalfHourPace`, `storeSentence`, `flightDrill`, `opportunityAdmission`, `trainingWheels`.

Queued owners found in `plans/first-hour/jobs-v2.json` and therefore not re-proposed: `audio-save.aud-cue-table`, `aud-music-transport`, `aud-music-seq-delete`, `aud-music-intensity`, `aud-tick-30hz`, `aud-subscriptions`, `aud-del-dead`, `aud-themecompose-split`, `aud-satellite-a/b/c`, `aud-mix-snapshots`, `aud-mix-delete-duckers`, `aud-zones`, `aud-beds-merge`, `aud-threatear-delete`, `aud-listener-*`, `aud-voice-pools`, `aud-weapon-voices`, `aud-variation`, `ui-screens.del-media-dead-after`, `content.text-delete-bridges`, `content.text-dead-localization`, `ui-screens.language-picker-english-only`, `content.facts-chronicler-projection`, `content.onb-*`, `uiflight.in-*`. The findings above that touch those files are marked Q or Q-adjacent.

---

## 2. Ranked findings

Ranked by (player-felt benefit × confidence) ÷ (removal risk + migration size). Items owned by an open audio job are marked **Q** and are listed here only because the job brief does not name the specific defect.

### F1 — Non-English catalog build lowercases each message once per phrase (≈3M full-string lowercases per locale)
**[Class 1]** `src/localization/pipeline.js:479-502`, `PHRASES` at `:200-430`, `PHRASE_LIST` at `:448`.

**Q-adjacent.** The open `ui-screens.text-delete-bridges` job names `pipeline.js` for taking the catalogs off boot. If it deletes the machine pass, this finding dies with it; if on-demand locale switching keeps the machine pass, the lowercase loop remains.
**Proof.** `machineTranslatePart` loops `PHRASE_LIST` (~160-180 rows). For every row it computes `needle = phrase.toLowerCase()` and then calls `text.toLowerCase().indexOf(needle, from)` (`:483-486`). The message is ~18,569 rows in `catalogs/en-US.generated.json`; `translateMessage` falls through to `machineTranslate` for every row without a reviewed phrase/bark/store/overlay. That is ~18,569 × ~160 full-message `toLowerCase` calls (~3M) every time a non-English catalog is built; `warmTranslatedCatalog` only slices the work into 400-key tasks, it does not reduce total CPU. `keyByEnglishMessage` (`sourceText.js:40`) adds a `localeCompare` sort of all 18,569 keys on the same path.

**Scale.** Every `?locale=`, language switch, or non-English Continue preparation; tens of slices on the main thread during the idle warm.

**Convergence.** Precompute `PHRASE_ROWS = [{ lower: phrase.toLowerCase(), phrase }]` at module load; for each message keep one `lowerText` and refresh it only when a phrase actually replaced; skip rows longer than `lowerText`. Replace the `localeCompare` key sort with inventory order (first key wins) or a code-unit sort; output is unchanged because duplicate English strings already resolve to one key.

**Risk.** Low. The build is deterministic and output-checked by catalog digests/readiness scripts.
**Guard.** A byte-identical translated-catalog digest test over all five locales; a micro-benchmark or counter test asserting `toLowerCase` is called once per message in the common path.

### F2 — Bomb-status audio scans every combat entity at 20 Hz, with per-entity key arrays, even when no status exists
**[Class 1]** `src/audio/bombAudio.js:360-405`, `syncBombAudioLoops` `:544-549`; caller `src/audio/audioSystem.js:10394-10402`.

**Proof.** `syncBombAudioLoops` is called from the 20 Hz loop-position pass on every undocked flight. `collectBombStatusLoopSpecs` starts with `Object.keys(state.combat.entities)` (`:371`), then for each runtime loops `Object.keys(BOMB_STATUS_AUDIO)` (`:377`) and creates a key string per active status (`:386`). A combat table of 100-200 ships/drones therefore allocates one `Object.keys(table)` array holding 100-200 id strings, plus 200-400 two-entry `Object.keys(BOMB_STATUS_AUDIO)` arrays, every 50 ms, even when no target is burning or gooed. `ranked`/`out` are caller arrays but the key arrays are not pooled.

**Scale.** Sustained every undocked flight; O(combatants) at 20 Hz. This is the audio sibling of the S1 "full-list walk per tick" family.

**Convergence.** Hoist `BOMB_STATUS_IDS = Object.keys(BOMB_STATUS_AUDIO)` to module scope; iterate `for (const statusId in runtime.statuses)` (or a status-version stamp on `state.combat`) and early-return when `state.combat.statusCount === 0`. Reconcile only when a `combat:statusApplied` / `combat:statusExpired` receipt or a bomb lifecycle event has occurred since the last pass. `bombAudio` already subscribes to `combat:statusExpired`; the same owner can publish a version.

**Risk.** Low. Status loops are presentation-only; a missed event must not leave a stale loop, so keep the 20 Hz reconcile as a backstop and gate only the *scan*.
**Guard.** A test with 200 combat runtimes and zero statuses asserting no key-array allocation/scan (or a counter on the collector), plus the existing bomb-status tests.

### F3 — Capital boss overlay rebuilds the full boss record and telegraph outlines every frame during a fight
**[Class 1]** `src/presentation/capitalBossPresentation.js:58-185`, `:34-47`, `:323`; per-frame caller `src/ui/capitalBossOverlayMount.js:589`, `:796`; callee `src/systems/capitalBossRecord.js:72-105` (`buildCapitalBossRecord`).

**Proof.** `capitalBossReadouts` already joins `plateSpecs`/`plateRecs` into a pooled `platesOut` array (`:118-138`), then calls `buildCapitalBossRecord(state, r)` (`:143`) which does the same join again: a fresh `plates` array, `plateRecs.find` closure per plate, a `filter(Boolean)` count array, and a fresh record object — every fight, every presented frame. `drawCapitalWarning` calls `capitalShapeOutlines(shape)` (`:41`), which allocates a fresh point array for every arc of every warning, though the cast shape is static.

**Scale.** Every live capital fight at 60 fps (and every telegraph frame): ~4-6 objects, 2-3 arrays, one closure per plate, plus dozens of point objects for outlines.

**Convergence.** Compute `winMeter` and `meterFraction` from the `spec`/`plateRecs` already in hand (or cache the record by `(fightId, tick)`), and store `capitalShapeOutlines(shape)` on the warning record in `remember()`/`restore()` so `drawCapitalWarning` only paints. The pooled readout/plate records already exist; this removes the second join, not the model.

**Risk.** Low. Same numbers by construction; a boss still must draw.
**Guard.** Focused capital-boss overlay test comparing readout `winMeter`/`meterFraction`/`plates` before/after, plus one ui-bench still during a telegraph.

### F4 — Anomaly-evidence audio allocates `Object.keys(book)` every frame, and builds a cue input per candidate, usually for an empty book
**[Class 1]** `src/audio/audioSystem.js:8516-8553`; called from `_updateSectorCues` `:11742` inside the per-frame `_frame` `:10295`.

**Proof.** `_updateAnomalyEvidence` begins `const heardIds = Object.keys(book)` (`:8523`) and walks every heard id; the candidate ring is checked only after that (`:8530`). `book` is normally empty, so the common flight frame allocates an empty array and calls `entities.get` per heard id; when the ring has entries it builds a fresh `resolveAnomalyEvidenceCue({...})` input per candidate (`:8538-8544`), up to the ring cap of 8. `_updateSectorCues` itself is called every frame from `_frame`, not at a stride.

**Scale.** 60 × empty array/s plus up to 8 object builds/frame while a scan candidate is in the ring; all flight, all sessions.

**Convergence.** Early-return when `rt._anomalyCandidates` is empty *before* touching `book`; change `book` to a `Map` and use `for (const [id, last] of book)` (or `for...in` on a null-prototype object); reuse one scratch cue input. This is the same quiet-latch pattern the repo uses elsewhere.

**Risk.** Low. Presentation-only; no new state.
**Guard.** A frame test with an empty candidate ring asserting no `Object.keys`/cue allocation; existing anomaly tests.

### F5 — The arrangement tempo is three tables, and the data contract says there is one
**[Class 3/4, Q-adjacent]** `src/data/audioRecipes.js:4746-4748`; `src/audio/scoreDirector.js:37`; `src/audio/audioSystem.js:9438-9440`; `src/audio/themeMatrix.js:27-30,399`.

**Proof.** `MUSIC_STEMS` says `bpm` is "the ONE tempo for the state: themeMatrix reads it for the motif and the runtime sequencer reads it for the phrase grid. Do not hard-code a second tempo." `scoreDirector.STEM_BPM` hard-codes a second table `{A:122,B:124,C:128,D:116,E:100}`, and `_buildStemVoices` hard-codes the same numbers a third time in a ternary (E reads `MUSIC_STEMS`). The data values are 80/95/130/72/100. The score director's phase boundaries (`phaseBpm`, `PHASE_QUANTIZE_BARS`) and the sequencer's note grid therefore use different tempo numbers from the motif's authored bpm; `stuntScore` adds a fourth consumer of the arrangement table.

**Scale.** Every music bar, every fight/dock transition. Today the two layers are internally consistent because both arrangement copies agree; the next tempo change to one copy silently moves phase boundaries against the note grid. The queue's `aud-music-transport` / `aud-music-intensity` may replace this; if so, put this in that brief rather than building a local fix.

**Convergence.** Make `scoreDirector.STEM_BPM` the one arrangement authority; import it in `audioSystem` and delete the inline ternary; add a test that each stem's sequencer BPM equals `phaseBpm` and that `STEM_BPM.E` equals the boss data row. Document explicitly that authored motif bpm (offline render) and arrangement bpm (live grid) are two layers, or derive one from the other.

**Risk.** Low mechanics, but changing tempo changes feel; do it with the music owner in the job.
**Guard.** A table test for the one arrangement source; a short listening clip if the transport job changes the grid.

### F6 — Five identical FNV-1a hash loops in audio, plus two seeded variants, while `core/rng.hash32` exists
**[Class 3]** `src/audio/barkVoice.js:23-28`; `src/audio/roomTone.js:68-72`; `src/audio/scoreDirector.js:125-129`; `src/audio/themeMatrix.js:277-278`; `src/audio/outputMix.js:18-19`; seeded variants `themeCompose.js:48-53`, `environmentMix.js:112-115`; custom `hitVoice.idUnit` `:74-83`.

**Proof.** The first five are byte-identical FNV-1a over a single string (offset 0x811c9dc5/2166136261, prime 0x01000193/16777619) and produce the same output as `hash32(s)` from `src/core/rng.js:91`. They are used for bark register selection, room signature, sector score identity, unknown sector bed, and station ident notes. `themeCompose`/`environmentMix` xor a seed first (keep those or pass a seed parameter). `hitVoice.idUnit` is a separate `%100` hash; name it as such rather than FNV.

**Scale.** Per bark resolution, per room graph build, per unknown sector lookup, per station dock. Low absolute cost, but five copies of a determinism-adjacent primitive and five places to change.
**Convergence.** Import `hash32` from `core/rng.js` in the five identical sites; keep the seeded two as the only variants (or extend `hash32` with a seed helper). `hitVoice.idUnit` stays local but gets a comment/name saying it is a spread, not an identity hash.
**Risk.** None for ASCII ids; `core/rng.hash32` iterates UTF-16 code units exactly like the copies. `outputMix` iterates code points (`for...of`), so only non-ASCII station ids could differ; station ids are ASCII today.
**Guard.** A vector test (`''`, `'a'`, `'sector_helios_prime'`, a non-ASCII id) asserting the old and new helpers agree; grep ratchet on `function hash32` in `src/audio`.

### F7 — Dead audio surface: a never-read runtime field, a never-called method, an empty listener, and test-only exports
**[Class 2]** `src/audio/audioSystem.js:2972,10059,10063` (`_committedHostiles`); `:5313-5315` (`_evictIfFull`); `:3504` (`ship:boostStop` empty handler); `src/audio/voiceBudget.js:69,94,101,126`; `src/audio/audioActiveSet.js:23-25`.

**Proof.** `rt._committedHostiles` has three writes and no read anywhere in `src`, `test`, `scripts`, or `tools` (`git grep`); the live reads use `context.committedHostiles`/`rt._committedArmed`. `_evictIfFull` has no caller (only its definition). `bus.on('ship:boostStop', (p) => {})` installs a listener that does nothing on an event the telemetry already carries. `oneShotWorldLimit`, `voiceCapFor`, `countConcurrentVoices`, and `oldestDisplaceableVoice` are imported only by `test/audio-voice-pools.test.mjs` / `test/audio-audit-1.test.mjs`; `entityNeedsAudioUpdate` is an exact alias of `entityNeedsExactAudio` used only by `test/performance-worker-save-ui-audio.test.mjs`.

**Scale.** One dead runtime field written on every committed-hostile change, one dead method, one no-op listener; four exported helpers plus an alias keep test-shaped public surface in shipping modules.
**Convergence.** Delete the field writes and `_evictIfFull`; delete the no-op listener. Rewrite the two tests to call `entityNeedsExactAudio`; either delete the four voice-budget helpers or move them to a test helper (`src/testing/audioVoiceBudget.js`) if the test wants to pin them.
**Risk.** Low; only tests assert the helpers.
**Guard.** `git grep` ratchet for `_committedHostiles|_evictIfFull|entityNeedsAudioUpdate`; run the two focused tests.

### F8 — `ensureLocalizationReady` computes reviewed coverage for all five locales, but nothing in `src` reads the result
**[Class 1/2]** `src/localization/sourceText.js:203-205`; `pipeline.js:692-727`.

**Proof.** `for (const locale of SHIPPED_LOCALES) localeReadiness(locale)` is the only call site in `src`. The Settings picker labels use the generated `READINESS.locales[locale].preview` (`sourceText.js:55-58`), not `localeReadiness`; `localeReadiness`/`unreviewedKeys` are otherwise consumed only by checks/scripts. Each call walks all 18,569 English messages and `isReviewedString` (PHRASES lookup, `barkTextMap(locale).has(english)`, store copy, first-hour overlay), and `barkTextMap` builds a 1,455-entry Map per locale. That is ~93k reviewed checks plus five maps on every non-English preparation.

**Scale.** Non-English startup / `ensureLocaleReady`; not the English default route.
**Convergence.** Delete the loop. Keep `localeReadiness` exported for the readiness script/tests; if a runtime caller ever needs it, compute one locale on demand. The generated `READINESS` already carries the picker's `preview` flags and the digest guard.
**Risk.** Low. If a future picker read `localeReadiness`, it can call it lazily.
**Guard.** `git grep` no `localeReadiness(` in `src` except its definition; the localization readiness script still passes.

### F9 — `synth.js` builds a second recipe index in a plain `{}`, contrary to the audioSystem comment
**[Class 3/4]** `src/audio/synth.js:150-155`, `:360`; `src/audio/audioSystem.js:1301-1303`, `:2908` (`rt._caches = {}`), `:5400` (comment claims the cache hits).

**Proof.** `audioSystem` owns `AUDIO_RECIPE_BY_ID = Object.freeze(Object.create(null))` and deliberately made it prototype-less after the `toString` audit bug. `playRecipe` calls `ensureRecipeById(caches)` which sets `caches.recipeById = {}` and fills it from `RECIPES`; `buildLayers` then reads `caches.recipeById[layerId]`. A layered recipe with a layer id `toString`/`constructor` resolves an inherited function. `rt._caches` starts as `{}` and is passed to `playRecipe`, so the second 1,000-row map is built on first play (and again on a fresh runtime), contradicting the comment at `:5400`.

**Scale.** One duplicate map per audio runtime (memory/context), plus a latent prototype-key bug on layered recipe ids; not per frame.
**Convergence.** Give `synth.js` one module-level `Object.create(null)` `RECIPE_BY_ID` built once from `RECIPES`, or pass `AUDIO_RECIPE_BY_ID` from the caller. Delete `ensureRecipeById` and the `caches.recipeById` slot.
**Risk.** Low; same recipe rows. Layer ids are authored, so no behavior change unless an id collides with an Object prototype key.
**Guard.** A test that a layered recipe with a `toString` layer id resolves to no layer (or a clearly authored one), plus an audio recipe integrity test.

### F10 — `cueArbitration` allocates sorted key arrays per cue while claiming an allocation-free decision path
**[Class 1/5, Q-adjacent]** `src/presentation/cueArbitration.js:111-133`; header `:4-6`; declaration `:280-284`.

**Proof.** `laneBudgetReason` does `Object.keys(lanes).sort()` per cue; `chargeCueLanes` does `Object.keys(lanes)` per admitted cue. `CUE_BUDGET_DECLARATION` says `decisionPathAllocation: false` and then admits "allocate only the sorted lane-name array per decision". The lane set is fixed (`camera/vfx/audio/ui/accessibility`) and only five entries; the sort exists only to make the reported blocking lane stable.
**Scale.** Every presentation cue in a saturated scene; two arrays + a sort per cue. Small, but it is on the cue path the module was written to keep allocation-free.
**Convergence.** A module-level `LANE_ORDER = ['camera','vfx','audio','ui','accessibility']` loop replaces both `Object.keys` calls; report the first non-`.none` lane in that fixed order. Delete the sort. No behavior change to lane counting.
**Risk.** Low; same lane caps. `.none` still skipped.
**Guard.** Existing cue-arbitration tests; a test that a full lane reports the same blocking lane in the fixed order.

### F11 — `audioSystem._wallClockMs` exists but five sites inline `performance.now()`/`Date.now()`
**[Class 3/4]** `src/audio/audioSystem.js:4558-4560` (helper); `:6884`, `:6894`, `:8674`, `:8710`, `:10302` (inline sites).

**Proof.** The helper returns ms; sites 6884/6894 use ms, 8674/8710/10302 divide by 1000 for seconds. These are exactly the hold/drain, bark context, capture telemetry and frame `dt` clocks. W14 already owns the repo-wide 25 `now()` copies; this is one file's internal split. A fake clock wired through `_wallClockMs` would miss all five.
**Scale.** Per presented frame (`:10302`), per bark, per held payoff; no big CPU, but the one-clock contract is not true inside the audio owner.
**Convergence.** Replace all five with `this._wallClockMs()` (divide where seconds are required), then migrate the helper to `core/wallNow` with W14. Do not add a sixth helper.
**Risk.** None; identical values.
**Guard.** Grep ratchet for `performance.now|Date.now` in `src/audio/audioSystem.js`; the existing one-frame-loop test.

### F12 — `massAwareSound` ships ~520 lines of test-only offline PCM/FFT tooling
**[Class 6/2]** `src/audio/massAwareSound.js:390-916` (`renderRecipePcmOffline` `:752`, `spectralCentroidHz` `:856`, private LCG/noise/oscillator/biquad/envelope/FFT helpers); imports in `test/cx066-mass-aware-sound.test.mjs:134-139`.

**Proof.** No `src` file imports `renderRecipePcmOffline` or `spectralCentroidHz` (`git grep` across `src`); only the focused audio test does. The runtime half (collision laws, line creak/twang, power signatures, bomb blink) ends at `:387`. A second test (`pq-158-01-impact-ladder.test.mjs:354`) keeps its own spectral-centroid helper, so even the test-side implementation is duplicated.
**Scale.** ~520 lines in a shipping audio module; every reader/import pays the context. Bundle tree-shaking may drop the unused exports, but the source and Node import cost remain, and the test helper is duplicated.
**Convergence.** Move the offline renderer/FFT to `src/testing/audio/offlinePcm.js` (or `tools/audio/`) and update the cx066 test to import it; leave the pure runtime laws in `massAwareSound.js`. Delete the test-local spectral helper and use the moved one where possible.
**Risk.** Low; tests only. `themeCompose` has an analogous queued split (`aud-themecompose-split`), but that job does not name `massAwareSound`.
**Guard.** `git grep` shows no `src` import of the moved names; run `cx066-mass-aware-sound` and `pq-158-01-impact-ladder`.

### F13 — The chronicler's "chunked" restore stringifies and parses the whole archive before the first yield
**[Class 7/1, Q-adjacent]** `src/chronicler/persistence.js:151-168`; caller `src/systems/chronicler.js:449-455`.

**Proof.** `restoreMemoryChunked` does `JSON.stringify(input)` (`:158`), checks the 32 MiB cap, then `JSON.parse(json)` (`:160`) before `yield 'chronicler-canonical'` (`:168`). The generator exists so "the stringify+deep-clone plus the story/profile/legend walks are the brick on a long campaign's archive" can paint between groups; the stringify/clone is the largest single step and cannot paint. A mature archive is up to 4,096 facts plus stories/profiles/legends; the clone doubles peak memory and blocks the load lane.
**Scale.** Every save load/Continue, worst on a long campaign; not per frame.
**Convergence.** The save section is already a private parsed object. Validate it read-only (the comment at `:149-150` says validation is read-only) and adopt a shallow root copy with the validated `stories`/`profiles`/`legends` arrays; keep the 32 MiB guard at the envelope where the bytes exist, or measure the input's approximate size before traversal. If a defensive clone is still required, do it after validation and only for accepted input.
**Risk.** Medium: ownership of the parsed save section and any caller that mutates it. The `_adopt` path currently stores the clone; the save system must not reuse the section. Guard with the restore test and a long-archive fixture.
**Guard.** `test/world-visibility-wiring.test.mjs` restore case; a new test that a 32 MiB-shaped fixture does not block before the first `next()` (or asserts yield count), plus save/load exactness.

### F14 — Onboarding's shelf triggers and rescue latch read the full entity/attachment tables
**[Class 1/4, extends A4/S1]** `src/onboarding/verbSpeech.js:89-107,110-128`; `src/onboarding/rescueOpening.js:300-313`; callers `src/systems/onboarding.js:1255-1266` (0.2 s cadence) and `:3631,3659,3674,3705,3716,3910,4017`.

**Proof.** `shelfLongStraightActive` and `shelfHostileChargeReady` loop `state.entityList || []` and call `isHostile` per entity; the first is gated on above-cap speed and the second on a racked charge, so it is not every tick, but it is a full list walk on the 0.2 s shelf cadence while teaching. `rescuePlayerLatchedTo` does `Object.keys(state.combat.attachments.byId)` and scans every active attachment; during the rescue rail it is called up to several times per tick (same function used by six beat checks). The entity-index `ships` lane and `queryNearbyEntities` already exist for the first; the attachment table already has an id key for the second.
**Scale.** Opening only; 5 Hz full walks and up to ~6 attachment scans/tick while the rescue is active. A4 covers four character-rule copies of the same "player holds a line" predicate; this is the onboarding fifth.
**Convergence.** Use `queryNearbyEntities(state, player.pos, radius, scratch, state.entityIndex?.ships)` for both shelf checks, or one cached nearest-hostile read on the 0.2 s tick. For the rescue, resolve the player's active attachment once per tick and pass the boolean down, or key `byId` by owner+target; delete the repeated `Object.keys` scans.
**Risk.** Low; the opening rail is optional by contract and positions are live reads.
**Guard.** Focused onboarding/rescue tests; `check:sim` exact (the rail is not in the 47-A golden).

### F15 — Place-accent cadence draws `Math.random()` every frame for cues minutes apart
**[Class 1]** `src/audio/audioSystem.js:11736-11740` (fringe tick), `:11746-11754` (station murmur), `:11761-11781` (place context), `:11785-11834` (PA syllables).

**Proof.** Each `_update*` compares `now - last >= 8 + Math.random() * 10` (or 6+8, 14+18, 2+4) every frame, so the random draw happens every frame even though the branch fires every 6-18 seconds. `_updateStationMurmur` and `_updatePlaceContext` are called unconditionally from `_frame`; the fringe branch only in fringe sectors. This is 60-180 draws/s plus an unpredictable cadence that a test cannot pin.
**Scale.** Every flight (place context) / docked stay (murmur) / fringe sector (tick).
**Convergence.** Draw the next delay once when the cue fires and store `rt._nextFringeAt`/`_nextMurmurAt`/`_nextMachineryAt`/`_nextTrafficBlipAt`; compare `now >= nextAt` with no draw. This also makes the spacing reviewable.
**Risk.** None audible; the same distribution.
**Guard.** A test that the next-at stamps are set once per fired cue; no `Math.random` on those lines.

### F16 — `presentation/momentMachine` carries a test/tool surface through the shipped logbook barrel
**[Class 6/2, low]** `src/presentation/momentMachine/index.js:38,52`; `select.js:178-192`; `posePlayback.js:80-114`; `captions.js:84-94`; shipped consumer `src/ui/logbookMedia.js:1`.

**Proof.** The logbook media runtime imports `{ createOfflineCameraLease, planShot, selectMoments }` from the barrel. The barrel also imports/exports `analyzeMomentStream`, `serializeSelection`, `restoreSelection`, `playRecordedPoses`, `verifyRecordedPoses`, `captionSidecar`, `captionVtt`; only tools/tests use those (`tools/moment-machine/*`, `test/moment-machine/*`, `test/al-show-2-theater-4242`). `serializeSelection`/`restoreSelection` have no caller anywhere.
**Scale.** Context/bundle graph only; no per-frame cost. The barrel makes the logbook's import surface look like an offline studio.
**Convergence.** Have `logbookMedia` import `select.js`/`shotPlan.js` directly (no barrel), move the tooling exports to `src/testing/momentMachine` or `tools/`, and delete `serializeSelection`/`restoreSelection` if no offline consumer wants them.
**Risk.** Low; only import paths.
**Guard.** `git grep` no `serializeSelection`; run the moment-machine tests and logbook media tests.

---

## 3. Convergence shortlist

1. **One hash** — import `core/rng.hash32` in `barkVoice`, `roomTone`, `scoreDirector`, `themeMatrix` (inline), `outputMix`; keep the two seeded variants as named seed hashes (F6).
2. **One arrangement tempo** — `scoreDirector.STEM_BPM` is the authority; delete the `audioSystem` inline ternary and the data comment that claims the motif bpm drives the live grid (F5). Fold into `aud-music-transport` if that job lands first.
3. **One recipe index** — `synth.js` module-level null-prototype map or accept `AUDIO_RECIPE_BY_ID`; delete `ensureRecipeById` and `caches.recipeById` (F9).
4. **One wall clock** — `_wallClockMs` for the five audio sites, then `core/wallNow` with W14 (F11).
5. **One lane order** — fixed `LANE_ORDER` in `cueArbitration`, no `Object.keys().sort()` per cue (F10).
6. **One translation pass** — precomputed lowercase phrase table + one lowercased message; keep the existing digest as the output guard (F1).
7. **One test-only audio DSP home** — move `massAwareSound` offline renderer/FFT to `src/testing/audio` (F12); do the same for the `momentMachine` tooling surface (F16) and the four `voiceBudget` test helpers (F7).
8. **One readiness source** — generated `READINESS` for the picker; delete the five-locale `localeReadiness` warm (F8) and make the three digest carriers impossible to diverge (suspicion 9).

---

## 4. Suspicions (unproven; do not queue as work without a measurement)

1. **Audio's teardown releases almost no bus subscriptions.** `audioSystem.js` has 179 `bus.on` calls; `combatVerbCues` adds 44 table rows, `bombAudio` 16, `fieldAudio` 9, `minimalActionAudio` 2, `worldFeelSeams` 4. `destroy()` only disposes `bindTrailerScore`, `bindCommissionCues`, `bindIronKrakenAudio`, `bindOutputDeviceFollow` and the environment/band runtimes. The bus is per simulation, so one registry per page hides this; a re-init/hot reload/test host that reuses the bus doubles sounds. The open `aud-subscriptions` job owns the fix — check it covers all five helper binders, not just the direct `bus.on` block.
2. **The five `_seq*` methods rebuild their chord arrays and `N()` frequencies on every 16th-note step** (~8-9 steps/s per live stem; calm alone is 8 chords × 7 notes). This is likely the largest sustained audio main-thread allocation, but `aud-music-seq-delete` / `aud-music-transport` plan to delete/replace the sequencers. If the transport slips, precompute chord rows per `(stem, score identity)`; do not micro-optimise the old path.
3. **`_updateWreckCooling` scans the whole `entityIndex.wrecks` lane at 10 Hz** to pick the nearest two. If a wreck field is large, a spatial query or an "active hot wrecks" list would bound it. No count measured.
4. **`massAwareSound.classifyField` does `String().toLowerCase().split(regex).filter(Boolean)` per colliding body per contact**, i.e. two arrays per body per collision. Collision rate in debris fields is unmeasured; if it shows in a profile, tokenize once or use a Set of substrings.
5. **`routeRibbon.setPieceRibbons` scans every active mission per frame while a route is live**, and `stationPosFor` falls back to a full `entities.values()` walk when `byStationId` is absent. R3 covers the ribbon allocation, not this scan.
6. **`presentation/momentMachine/ingest.pushEvent` is O(n²) in duplicate checking (`events.some`)**, bounded at 64 tape marks/96 flashes. Tooling only, but a 96-flash kill-cam makes ~4.5k id comparisons per ingest.
7. **`themeMatrix.resolveThemeMatrix` does `MUSIC_STEMS.find` per 10 Hz call** to resolve `stemDef`; a precomputed `Map` keyed by stem id removes a 5-row scan per theme resolve.
8. **`localization.keyByEnglishMessage` sorts all 18,569 keys with `localeCompare`** on the non-English path solely to pick one key for duplicate English strings. If F1 is fixed, this becomes the next largest one-time step; inventory order is deterministic.
9. **The catalog inventory has three generated digest carriers** — `catalogs/en-US.generated.json:4`, `catalogs/en-US.generated.js:7`, `catalogs/readiness.generated.js:2` — and `sourceText.js:200` throws if the loaded JSON digest differs from `READINESS.inventoryDigest`. At one point in this sweep the values differed; the current re-read has them equal, so this is unproven as a live bug. The structural risk is real: one catalog regeneration without regenerating readiness makes every non-English boot fail closed. One generator should emit all three, or both shims should import the JSON digest.
10. **458 exports in these six folders are read only by tests or scripts** (token scan: audio 341, presentation 51, localization 45, onboarding 20; top files `audioSystem` 140, `barkVoice` 24, `layout` 17). Many are authored constants that tests intentionally pin, not dead code; the waste is public surface and test coupling, not runtime. If a cleanup is wanted, move the test-only constants into a `src/testing/.../contracts.js` and keep the assertions; do not delete a pinned audio constant without moving its test.

---

## 5. Clean bills

- **`src/input/textEntry.js`** — one predicate, no imports, DOM-free; the text-entry jobs landed it. No waste.
- **`src/audio/wreckCoolingVoice.js`** — pooled output rows, 0.1 s planner cadence, `core/rng.hash32`, no per-frame objects. Only the lane scan is a suspicion.
- **`src/audio/gateThroatVoice.js`** — caller scratch `out`, no per-frame allocation, one caption admission.
- **`src/audio/outputDeviceFollow.js`** — one settle timer, one `devicechange` listener, disposer returned; visibility replay is bounded.
- **`src/audio/voiceBudget.js` admission** — `admitOneShot` / class counts are allocation-free; only the four unused exports are a finding.
- **`src/audio/sampleLibrary.js`** — event/promise-driven residency, no per-frame sample work; failure retry is bounded.
- **`src/audio/audioSystem.js` mix caches** — `_applySettings`/`_setParam`/`_mineParam` are write-on-change; `applyOutputMix` is the known A2 exception, not re-reported.
- **`src/presentation/worldSiteDamageStates.js`** — frozen lookup, allocation-free `impairedDutyCycle`.
- **`src/presentation/flightOverheadMath.js`** — out-param writers (`resolveSlipstreamInto`, `sampleBellThermal`), no per-frame objects.
- **`src/presentation/cueSchema.js` / `cueRecipes.js` / `cueRecipesSignatures.js`** — pure data/envelope; validation only at checks, not on the cue path.
- **`src/localization/runtime.js`** — cached fallback chain, placeholder parity, no per-lookup chain rebuild.
- **`src/chronicler/ledger.js`** — bounded batch lineage with a `needsLineage` gate; the prior chronicler tick clean bill stands.
- **`src/onboarding/openingQuiet.js` / `trainingWheels.js` / `fitFeel.js`** — pure reads and frozen tables; no DOM/RNG.
- **`src/presentation/telegraphPriority.js`** — pure total functions with caller-passed clocks; no allocation on the rank path.

---

## 6. Limits

- No boot, capture, or runtime measurement was allowed; F1/F2/F3/F13 are allocation/CPU-shape findings, not milliseconds.
- `audioSystem.js` was read section-by-section, not every line; a per-line dead-field census inside its 11.8k lines is still possible.
- The working tree moved during the sweep (generated localization files changed mid-read); generated-file state is not asserted. The code findings were re-read at the cited lines where possible.
- The queued audio redesign (`aud-*`) will replace several files named here; those items are marked Q or suspicion, not new work.
