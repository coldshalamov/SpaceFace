# Waste audit 07 — render core, VFX, weapons/combat renderers

**Scope:** `src/render/` root render spine (renderer, partsLibrary, vfx, visualFactory, bloom,
spaceBackground, tabletopPolicy, assetLoader, packageCpuDetach, residencyManager, pipelineReadiness,
startupGpuResidency, precompile, openingSubmissionPlan, openingGpuAdmission, staticBatchGeometryCache,
staticChildMatrices, shadowCasterPolicy, snapshotFence, worldFrame, worldSitePresentation) plus every
file under `src/render/vfx/**`, `weapons/**`, `combat/**` (incl. `gas/`), `forceLanguage/**`,
`post/**`, `energy/**`, `spectrum/**` — 139 JS files, ~164k lines.

**HEAD:** working tree read on 2026-12-08 (some sibling agents' edits present; nothing changed by
me). Read first: `.devshots/perf-audit-2026-12-07.md` (64) and
`.devshots/waste-audit-2026-12-08.md` (22). Neither is re-reported; where a finding extends one, it
says so. `plans/first-hour/jobs-v2.json` checked: 118 jobs name at least one of these files. The
queued surfaces below are **not** re-proposed: `F4-VFX`, `rc.*` (fx pools/callers/director/recipes),
`render-frame.*` (del-renderer-dead-code, del-release-mode, partslibrary-throttles,
residency-ledgers-collapse, program-cache, adventure-opening-load, post-graph-*, del-rigid-batch,
pose-bracket, sky-*, draw-guards-delete, precompile-stubs-delete), and built-but-off rows 3, 4, 6,
12 (lean passes, lean effects, instance layer, two post pipelines).

**Method:** hot-path files read in full or in their update/prepare/draw bodies with the rest
scanned; every folder file at least export- and call-site-scanned; every finding traced to callers
with `git grep`/Grep. Coverage ledger at the end states full-read vs scan.

---

## Ranked findings

### F1 — The VFX accessibility gate is reimplemented 8× with three different meanings
**[Class 3/4]** Canonical: `src/render/vfxAccessibility.js:36-45` (`video.motionReduce`, flash =
`video.flashReduce || accessibility.flashReduce || accessibility.reducedFlash`). Private copies:

| File | Motion keys read | Flash keys read |
|---|---|---|
| `actionVfx.js:411` | video.motionReduce, a11y.reducedMotion, a11y.motionReduce, motionPreference | video.flashReduce, a11y.flashReduce, a11y.reducedFlash |
| `forceLanguage/emergentPrimitivePools.js:499` | video.motionReduce, a11y.motionReduce, a11y.reducedMotion, **a11y.reduceMotion** | same 3 |
| `forceLanguage/fieldForcePresentation.js:194` | video.motionReduce, a11y.reducedMotion, a11y.motionReduce | same 3 |
| `vfx/bombDetonationVfx.js:269` | video.motionReduce, a11y.reducedMotion, a11y.motionReduce | same 3 |
| `vfx/statusMatterVfx.js:529` | same | same |
| `vfx/stationOperationVfx.js:222` | same + motionPreference | same |
| `vfx/hazardFireVfx.js:344` | **a11y.reducedFlash/flashReduce counted as motion**; video.motionReduce not read | n/a |

**Proof:** `settings.video.motionReduce` is the runtime contract that
`src/ui/accessibility.js:265-272` keeps as the effective value (it writes it on every motion-choice
change); the canonical resolver reads exactly that. `hazardFireVfx` is called with
`_worldSiteA11y` (`renderer.js:30720-30721,30728` via `hazardArcVfx.js:698`), which sets
`reducedFlash` from `accessibility.flashReduce` — so a player who only asks to reduce **flashing**
gets frozen brazier flames and 40 % wakes (`updateFlames(reduced)` zeroes the clock at `:136`) and
frozen coil arcs (`hazardArcVfx.js:705` treats `reducedFlash` as `reduced`), while the rest of the
VFX keep moving. `emergentPrimitivePools` reads a key (`reduceMotion`) that no settings writer
produces. The canonical resolver and the copies also disagree on whether legacy
`accessibility.reducedMotion` is honored.

**Scale:** every presented frame on the effect paths listed; the visible outcome differs by which
effect the player is looking at. This is an accessibility contract, not a cosmetic nit.

**Convergence:** import `resolveVfxAccessibilityProfile` everywhere; add `motionReduced` /
`flashReduced` booleans to its returned frozen profile (it already returns three frozen profiles) and
pass them down. `hazardFireVfx` uses `profile.motionReduced` only. Delete the seven private
predicates. Keep `state.settings.video.motionReduce` as the single runtime source; do not add a
second reader of `motionPreference`.

**Risk:** low; behaviour changes only for players using the affected settings, in the intended
direction. `emergentPrimitivePools`/`fieldForcePresentation` currently honor a legacy alias some
saves may still carry; the bootstrap (`src/core/graphicsProfileBootstrap.js:114-118`) normalizes it
to `motionPreference`, so the canonical flag is already correct after boot.
**Guard:** `test/vfx-accessibility-one-gate.test.mjs` — a table over settings fixtures (full,
motion-only, flash-only, both, legacy alias) asserting every owner resolves the same pair; plus a
grep ratchet that `motionReduce||a11y` occurrences live only in `vfxAccessibility.js`.

---

### F2 — Shield collapse and re-knit flashes are computed, decayed and uploaded for a bubble that can never be drawn
**[Class 6/5, extends W12 doc-drift]** `src/render/weapons/shieldBubblePresentation.js:30-32`
(`shouldPresentShieldBubble` returns `shield > 0 && hasContact`; `flash` and `collapseTime` are
parameters it ignores), `:90-140` (collapse sets `uFlash = 2.4`, `_collapseTimer = 0.32`; re-knit
sets `uFlash`; both then decay every frame), `renderer.js:7512-7517` (pooled lane hides the bubble
unless the predicate passes) and `renderer.js:31517-31530` (fallback lane calls the updater for every
visible ship every frame). `test/inf-shield-reknit.test.mjs:48-56` **pins this invisibility**
("flash alone no longer presents a sphere ... a re-knit remains bookkeeping"), while the module
header at `:34-44` still promises a visible re-online sweep and a break tear.

**Proof:** `shouldPresentShieldBubble(0, 2.4, ...)` and `(4, SHIELD_REKNIT_FLASH, false, 0.32)` both
return false by the first clause; no other code sets `shieldBubble.visible = true` in the fallback
lane (`renderer.js:7513` sets it false for the pooled lane; `shieldBubblePresentation.js:130` is the
only writer of the fallback). So the collapse/reknit flash is never on screen.

**Scale:** every shielded ship with a fallback `shieldBubble` mesh runs
`updateEntityShieldBubblePresentation` per visible frame (`renderer.js:31523`). The quiet latch
normally collapses that to one call, but the `_collapseTimer` clause (`:136`) deliberately keeps it
disarmed for 0.32 s (≈19 frames at 60 Hz) after every shield break, and `uFlash *= pow(...)` +
`setShieldShellClock` run each of those frames for a hidden mesh. In a 30-ship furball that is
~570 hidden-bubble updates per 0.32 s; on the pooled lane the same predicate is queried per present
for every shielded ship (cheap, no draw, no upload).

**Convergence:** delete the collapse flash, the re-knit flash, `_collapseTimer` and the
`uFlash` writes that only feed them; keep the hit bite (`entity.shield < previousShield - 0.5`) which
is legitimately visible through `hasContact`. Rewrite the module header to the pinned rule ("flash
never presents a sphere by itself"). If the owner wants the
re-knit cue back, it must be a real presentation rule (e.g. present for 0.12 s when
`flash > epsilon`), not dead work.

**Risk:** low; the tests already assert the current invisible rule, so this is deletion of a channel
that cannot draw. The pooled shield still receives `uFlash` for visible contacts (keep that write).
**Guard:** rewrite `test/inf-shield-reknit.test.mjs` to assert (a) no-contact frames leave
`shieldBubble.visible === false` and do not write `uFlash`, and (b) a contact frame still writes it;
delete the source-text assertions.

---

### F3 — Two render layers still hand-walk the whole entity list per frame/cadence while the index lanes ship
**[Class 1/3, extends the first audit's S1 into render]** The renderer already has the fast pattern:
`vfx.js:6979` uses `indexedTypeScan(state, 'stations')`, `vfx.js:12611-12612` uses indexed
`pickups`/`payloads` with a lane-version quiet latch, and `flowEnvironment.js:147-165` uses the
spatial hash with a bounded rotating scan. Two owners missed it:

- `src/render/vfx/kit/shipMarkers.js:149-186` — `ShipMarkers.update` walks **all** of
  `state.entityList` every presented flight frame (`vfx.js:11909-11936` calls it unconditionally in
  flight), filtering `type === 'ship'`, then re-uploads three instance attributes for every visible
  ship. The `entityIndex.ships` lane is exactly that filter.
- `src/render/vfx/statusMatterVfx.js:145-160` — `collectHeatedMaterialBodies` walks
  `state.entityList`, then runs `queryAsteroidField` over the same neighbourhood and sorts the merged
  result with a comparator that calls `Math.hypot` twice per comparison. Called every 0.12 s from
  `vfx.js:15296-15308` (~8 walks/s). Eligible types (`asteroid/wreck/prop/payload/cargo_pod/pickup`)
  are exactly what the index buckets carry.

**Proof:** `git grep "state.entityList" src/render` names these two among the per-frame/per-cadence
sites; the other hits spot-checked are load/build/probe/event-gated paths (the dev-only
`poseAgeRecorder` walk is R4). A 300-entity sector pays 18k predicate passes/s just for contact
shadows and ~2.5k/s + a cap-sized sort for hot-material admission; a 600-entity convoy doubles it.
War/peace frame cost is not claimed — the walks are provable, the milliseconds are not.

**Scale:** per frame (markers), 8 Hz (status matter), every flight.

**Convergence:** shipMarkers takes `entityIndex.ships` when the index is ready, with the current list
as fallback (same membership contract as `indexedTypeScan`). Status matter iterates the index's type
buckets + the existing rock query and replaces the full sort with a bounded top-`STATUS_CAP` pass
(the output is already truncated to `STATUS_CAP` after sorting, so a heap/insertion bound is
equivalent). Keep the local `admit()` predicate and radius test unchanged.

**Risk:** low-medium: lane membership must equal `type === 'ship'` / the six admitted types,
including docked and dead rows. The fallback keeps fixtures working.
**Guard:** a membership-equality test over a fixture with visible, docked, dead and far rows
(old walk vs lane); a quiet-frame test that ShipMarkers performs zero attribute uploads when the
ship set and poses are unchanged.

---

### F4 — `precompilePipelines` is 263 dead lines in the opening module (test-only)
**[Class 2/6]** `src/render/precompile.js:397-659`. No `src` caller: the only import is
`test/authored-precompile-residency.test.mjs:10,25`. The production opening uses
`precompileGlobalPipelines` / `precompileAdventureOpeningPipelines`
(`src/render/titlePipelineWarm.js:125,143`), and two tests actively pin that the renderer must not
call the dead one (`test/first-flight-gpu-hold.test.mjs:237`,
`test/post-opening-pipeline-admission.test.mjs:429`: `assert.doesNotMatch(renderer,
/precompilePipelines\(/)`).

**Proof:** `git grep -n "precompilePipelines" -- src test scripts tools` returns the definition, the
one test import, and two comments/tests asserting it is absent from the live path. It is the largest
export in the file with no `src` consumer (`adventureOpeningWarmKeepAlive` and
`getPrecompileKeepAliveDiagnostics` are smaller test-only siblings).
**Scale:** 263 lines of the 1,927-line opening module; it also builds probe entities and scenarios
that keep imports alive (`makeProbeEntity`, `adventureOpeningWarmSpecs`) so dead code enlarges the
module's review surface and its test surface.
**Convergence:** move the scenario to a test fixture (`test/helpers/precompile-scenario.mjs`) or
delete it; keep `makeProbeEntity` only if a live/test caller still needs it (it does:
`title-adventure-opening-warm.test.mjs:35`). Do this inside the open
`render-frame.precompile-stubs-delete` job rather than a new one.
**Risk:** none to the live route; the test must be rewritten to call the live global warm path or
the fixture.
**Guard:** dead-export ratchet (one definition, zero non-test callers) and the existing two
`doesNotMatch` guards.

---

### F5 — Bench/test seams shipped inside `partsLibrary.js`, including one with no caller at all
**[Class 6/2, extends W7's ForBench family]** `src/render/partsLibrary.js`:

- `runAuthoredInstanceCameraDirtyMicrobench` (`:19483-19577`, ~95 lines) — instantiates
  `ownerCount` (default 80) owners and runs `frames` (default **2000**) pool syncs with a moving
  camera. `git grep` across `src test scripts tools` returns **zero** callers. It is a benchmark
  that ships in the 21k-line production module.
- `runAuthoredInstanceFrameContractProbe` (`:19579+`) — test-only today
  (`test/render-entity-frame.test.mjs:142-144`).
- `sharedMaterialForProbe` / `dedicatedMaterialForProbe` / `resetSharedMaterialsForProbe`
  (`:20993-21003`) — test seams over the live shared-material pool; five test files import them.
- `hashString` (`:20984`) duplicates the FNV-1a copies in F8.

**Proof:** declaration + caller census; the microbench is the only export in the assigned 139 files
with zero references anywhere (not even a test). The other four are named by tests, so they are
class-6 "test surface in a shipping module", not dead.
**Scale:** ~95 dead lines with a 2000-frame loop a future probe can accidentally trigger; the pool
seams expose test-only cache clearing (`sharedMaterialVariants.clear()`) from a production export.
**Convergence:** delete the microbench. Move the contract probe + the three pool seams to
`src/testing/renderMaterialProbes.js` (it already imports the same THREE) and update the test
imports; if a benchmark is still wanted, put it in `scripts/bench-*`, not in the module.
**Risk:** low; only tests import the survivors.
**Guard:** extend the dead-export census baseline; `test/render-entity-frame.test.mjs` and the five
material tests must pass from the new path.

---

### F6 — Per-frame world-clock probe mirror for an audience of scripts
**[Class 2/6, extends W2/W9]** `src/render/worldFrame.js:186-226` publishes nine
`state.render.worldClock*` fields on every frame through `setWorldClockPublishTarget(state.render)`
(`renderer.js:33518`), after aggregating up to 64 layer advances (`noteWorldLayer`, called ~6×/frame
by the render lanes). The only readers are `scripts/probe-owner-baseline.mjs:451-458`,
`scripts/check-backend.mjs:38` and `test/world-frame.test.mjs`. No `src` consumer.

**Proof:** `git grep "worldClockSpread" -- src` returns only `worldFrame.js`; the three readers are
tools/tests. The spread object itself is a module singleton mutated in place, so the cost is nine
property writes + one min/max pass per frame, not allocations — this is contract hygiene, not a
frame-time win.
**Scale:** every presented frame, whole session.
**Convergence:** arm the publish target only when a probe asks (`globalThis.__SF_WORLD_CLOCK_PROBE__
= true` or a `?worldclock=1` query), or leave `getWorldClockSpread()` for tests and delete the
`state.render` mirror + `setWorldClockPublishTarget`. The probe baseline script can call the getter
through the bridge it already uses.
**Risk:** none to gameplay; probe output changes shape, so update the two scripts in the same
change.
**Guard:** grep ratchet that `worldClockSpreadMs` appears only in `worldFrame.js`/tests/tools.

---

### F7 — FNV-1a "id → seed" is reimplemented 20+ times across render, with three different shapes
**[Class 3]** Exemplars: `vfx.js:1175`, `vfx/statusMatterVfx.js:45`, `vfx/stationOperationVfx.js:24`,
`vfx/masslineReleaseMatter.js:10`, `vfx/npcJobSignatureMethods.js:165`, `actionVfx.js:79`,
`forceLanguage/fieldForcePresentation.js:18`, `weapons/energyBoltPool.js:27`,
`bombPresentation.js:43`, `hazardStormRead.js:44`, `engineWash.js:44`, `gateEmergenceRead.js:45`,
`dockApproachBeacons.js:69`, `ironKrakenDebris.js:24`, `partsLibrary.js:1346,20984`,
`visualFactory.js:203`, `seekerTell.js:60`, `opticCellPresentation.js:96`,
`materialLibrary.js:26`, `proceduralPbrFallback.js:32`, plus `contentManifest.js:1122`,
`programBinaryCache.js:146`, `imageSourceDedupe.js:120` (these last three hash different domains).
Shapes: `for (const c of String(id))`, `charCodeAt` loop, and a numeric-id fast path
(`energyBoltPool.js:27`), returning either uint32 or `[0,1)`.

**Proof:** identifier/constant census above; `src/render/vfx/bodyHitRead.js:48-58` already carries
the better mixer (`seed01`, with id/tick/salt) used by the body-hit picture. There is no single
`hash32`/`seed01` authority in the render layer (spaceBackground and planetFactory each have their
own `mulberry32` too).
**Scale:** constant context; any change to seed semantics (e.g. id 0, string coercion) is a 20-file
edit and can silently change cosmetic layouts between systems.
**Convergence:** one leaf `src/render/seed.js` exporting `hash32(value) -> uint32` and
`seed01(id, tick, salt) -> [0,1)` (move `bodyHitRead`'s implementation), then migrate the cosmetic
callers. Keep each call site's numeric output identical by keeping the same algorithm; do not
"improve" the hash in the same change (that changes pictures).
**Risk:** low only if migration is value-preserving; the numeric-id fast path in energyBoltPool is
not identical to the string path and must be preserved deliberately.
**Guard:** a table of (input → expected) values captured from every current implementation before
the move; test the unified helper against it.

---

### F8 — Spectrum overlay rebuilds static silhouette geometry and per-ray strings every paint
**[Class 1, small]** `src/render/spectrum/frame.js:64` calls `silhouetteRings()`; that function
(`spectrum/silhouettes.js:6-12`) maps every `SPECTRUM_PROP_KINDS` entry and every footprint point
into fresh objects on every build. `buildSpectrumFrame` itself is called every 0.1 s while the scan
is live (`spectrum/overlay.js:41-63`), and `segment()` allocates a `pixels` array + strings per ray
and per prop ring.

**Proof:** `SPECTRUM_PROP_KINDS` is authored and frozen at import; the rings are pure and immutable.
The overlay's own change binder already skips identical `d` strings, but the string and ring objects
are built before that comparison.
**Scale:** minigame only, ~10 paints/s; props count is small. This is the lowest-value finding here,
listed for completeness because P6 covered the sim side and not the overlay.
**Convergence:** compute `silhouetteRings()` once at module init (freeze it), and build `d` into a
reused string array or compare a numeric signature before joining. Keep the same SVG output.
**Risk:** none; output is string-identical.
**Guard:** extend the spectrum overlay test to assert two consecutive paints with unchanged input
produce zero new allocations (or at least no `setAttr` write) and identical `d`.

---

## Convergence shortlist

1. **One accessibility resolver** (`vfxAccessibility.js`) with `motionReduced`/`flashReduced`;
   migrate 8 render owners, fix `hazardFireVfx`'s flash-as-motion bug (F1). Highest player value.
2. **Delete the shield flash channel and collapse timer**; keep the contact bite; rewrite the module
   header to the pinned rule (F2).
3. **Use the index lanes in `shipMarkers` and `statusMatter`**; keep the walk as the fallback and
   add a membership-equality guard (F3). This is the render-side completion of the S1/tagged-census
   idea.
4. **Move test-only surfaces out of shipping render modules**: `precompilePipelines` (F4),
   `runAuthoredInstanceCameraDirtyMicrobench` + the partsLibrary pool seams (F5). Fold into the open
   `render-frame.precompile-stubs-delete` / a small dead-export job.
5. **Gate or delete the world-clock probe mirror** (F6); no gameplay risk.
6. **One render seed helper** (F7), value-preserving.

Already queued elsewhere — do not duplicate: F4-VFX (`EFFECTS_LEAN_DEFAULT`), lean passes
(`PASSES_LEAN_DEFAULT`), instance layer, two post pipelines, `render-frame.del-rigid-batch`,
`render-frame.del-renderer-dead-code` (SYNC_ENTITY_LOD_RETAIN, typeof guards),
`render-frame.residency-ledgers-collapse`, `render-frame.program-cache`.

---

## Suspicions (unproven, top effort only)

1. **Opening-path duplication.** `openingSubmissionPlan.js` builds a full first-picture manifest
   (leaf collect, producer census, SHA-256 per package, receipt + validation) and
   `titlePipelineWarm.js` separately runs `precompileGlobalPipelines` /
   `precompileAdventureOpeningPipelines`. Both execute on a normal boot. I did not prove any leaf or
   program is compiled twice; if it is, first-load time is the cost. Next step: instrument the
   opening cook ledger (`pipelineReadiness.js:831-890`) and compare the program subject sets.
2. **`_syncFrameMembrane` runs 2–3× per frame** (`vfx.js:12224`, `:12239` in the frozen branch,
   `:12250`). The comment says same-origin is a no-op, and the call is cheap, but the first and
   second calls sit with only `_updateVerbMarks` between them. Confirm whether the reproduction is
   needed; if not, one call after the hold decision removes a per-frame state read.
3. **`staticChildMatrices.js` sync/stepped twins duplicate the mark pass** (`freezeStaticChildMatrices`
   `:125-137` vs `*Steps` `:143-178`; hidden freeze `:221-236` vs `:276-313`; unfreeze `:243-268` vs
   `:315-386`). Output is intended identical; a fix to one mark rule can drift the other. No player
   evidence of drift today.
4. **`worldSitePresentation` per-fixture materials** (`:34-41`): one `MeshBasicMaterial` per fixture
   (≤12/site) and per-frame opacity/scale writes even when the component status is unchanged. Sites
   are few and the cap is low; listed only so a future batching pass knows it exists.
5. **`spectrum` overlay and `silhouettes` use `SPECTRUM_PROP_KINDS.find`** in `silhouetteBounds` per
   call; if a probe calls it per prop per paint it is O(kinds²). Small; folded into F8.

---

## Clean bills (read, no finding)

- **`snapshotFence.js`** — one extrapolation owner, documented bounds, typed-column packing,
  fast/stepped paths with commit restore; the `poseSpanAlpha`/`renderTable` duplicate is W19, not
  re-reported. The stepped pack allocates its map/list only while parked, not per frame.
- **`bloom.js`** — default present; passes are fixed, draw census laps only counters when unarmed,
  program/geometry guards are `__SPACEFACE_DEV__`-gated, distortion count is producer-flag based.
- **`spaceBackground.js`** — hero rebuild is grid-gated, parallax closed-form from absolute camera,
  uniform writes only; `_updateRegionTint` uses cached palette Colors; no per-frame allocation found.
- **`tabletopPolicy.js`** — pure, memoized `_glassCache`/`_submitCullCache`; `camera.js` imports the
  chased-framing functions rather than keeping a second copy; no duplicate math.
- **`worldFrame.js`** (other than F6) — one frame record, one clock; `frameClock` memoizes per frame;
  `easedPacingScale` is a WeakMap read + ramp value.
- **`staticBatchGeometryCache.js`** — lease/refcount + idle trim design is sound; per-call stats are
  arithmetic only.
- **`shadowCasterPolicy.js`** — band hysteresis and texel-snap pose gate are deliberate; the
  ForBench pair is W7, not re-reported.
- **`weapons/presenter.js`, `energyBoltPool.js`, `ribbonPool.js`, `shieldContacts.js`** — module
  scratch, fixed pools, per-entity maps; presenter has a composite quiet latch.
- **`vfx/stationOperationVfx.js`, `bombDetonationVfx.js`, `statusMatterVfx.js`,
  `combatContactVfx.js`, `quarksSystem.js`, `powerFx.js`** — fixed slot pools, in-place stats,
  quiet-empty latches; only their accessibility predicates are F1.
- **`vfx/bodyHitRead.js`, `impactFeel.js`, `vfx/livingVfxCatalog.js`** — pure, zero-allocation,
  deterministic; good examples of the wanted shape.
- **`forceLanguage/flowEnvironment.js`** — spatial hash/index first, bounded rotating fallback scan;
  the model for F3.
- **`post/spaceRenderGraph.js`** — opt-in; per-material uniform maps built at construction, no
  per-frame `Object.entries`; queued post-graph work owns its cutover.
- **`energy/energyMaterials.js`** — shader/material factory; no per-frame allocation; callers own
  material lifetime.
- **`worldSitePresentation.js`** — validated recipe, capped fixtures, socket-only attachment,
  dispose restores materials; per-frame writes noted only as suspicion 4.
- **`spectrum/frame.js`/`overlay.js`/`silhouettes.js`** — small, deterministic, change-binder
  guarded; F8 is the only waste.
- **`assetLoader.js`, `packageCpuDetach.js`, `residencyManager.js`, `startupGpuResidency.js`,
  `pipelineReadiness.js`, `openingGpuAdmission.js`, `visualFactory.js`** — landed/queued jobs own
  their remaining cleanup (`render-frame.asset-loader-one-retain`,
  `residency-ledgers-collapse`, `program-cache`, `adventure-opening-load`, `rc.*`); no *new*
  per-frame finding beyond F3. `visualFactory`'s shared geometry/material/merge caches are the
  better pattern the character builders should adopt (first audit G1-G6).

---

## Coverage ledger

`F` = read in full; `H` = header + exports + update/prepare/draw bodies + whole-file scan;
`S` = export/import/call-site scan only (pure recipes, authored data, shader strings).

| File(s) | Read |
|---|---|
| `renderer.js` | H (prepareFrame, drawPreparedFrame, syncEntityViews, shadow policy, rigid batch, opening, diagnostics; 37,957 lines) |
| `partsLibrary.js` | H (+ F on probe tail, syncSceneState, shared materials; 21,083) |
| `vfx.js` | H (index, update/_updateFrame, overlay quartet, membrane, world step, smoke hulls; 18,604) |
| `visualFactory.js`, `bloom.js`, `spaceBackground.js` | H (8,159 / 4,365 / 4,284) |
| `tabletopPolicy.js`, `assetLoader.js`, `packageCpuDetach.js`, `residencyManager.js`, `pipelineReadiness.js`, `startupGpuResidency.js`, `precompile.js`, `openingSubmissionPlan.js`, `openingGpuAdmission.js`, `snapshotFence.js` | H (1.5k–3.3k each) |
| `staticBatchGeometryCache.js`, `staticChildMatrices.js`, `shadowCasterPolicy.js`, `worldFrame.js`, `worldSitePresentation.js` | F |
| `vfx/`: `bodyHitRead`, `impactFeel`, `livingVfxCatalog`, `stationNightLights`, `spectrum/*`, `shipMarkers`, `powerFx` update, `quarksSystem` update, `flowEnvironment` scan, `bolusCable`, `stationOperationVfx` update, `bombDetonationVfx` update, `statusMatterVfx` update, `combatContactVfx` update, `vfxWakeRegistry` table, `damagedPortVfx` cadence | F/H |
| `vfx/` remaining (~35 pure recipe/read modules: `actionEventRecipes`, `actionPrimitives`, `causeMarks`, `doctrineTellVfx`, `effectsCause`, `explosionPresentationVfx`, `fragmentFamilies`, `hazardArcVfx`, `hazardFireVfx`, `kit/*`, `material*`, `runtime/*`, `npcJobSignatureMethods`, `weaponImpactVfx`, `worldCueRecipes`, …) | S (exports + hot-loop allocation grep + callers) |
| `weapons/` all 19 files | H for presenter/energyBoltPool/ribbonPool/shieldBubble/shieldContacts/shieldShell; S for contactMarks/recipes/ribbon geometry and the rest |
| `combat/` all 22 files incl. `gas/*`, `densityVolumeData/*` | H for persistentBeams/phasedExplosions/instancedSpritePool/gasVolumeData headers + update paths; S for the rest |
| `forceLanguage/` all 13 files | H for flowEnvironment/fieldForcePresentation/emergentPrimitivePools; S for the rest |
| `post/spaceRenderGraph.js`, `energy/energyMaterials.js`, `spectrum/*` | H (post/energy), F (spectrum) |
| `vfx/AGENTS.md`, `combat/AGENTS.md`, `forceLanguage/AGENTS.md`, `src/render/AGENTS.md` | F |

**Not re-audited:** the first audit's 64 findings and the second audit's 22; the landed/queued jobs
listed at the top; GPU/shader/overdraw cost (needs the rationed T4 boot). No boot, no build, no test
run was performed — this report is static evidence plus caller traces.
