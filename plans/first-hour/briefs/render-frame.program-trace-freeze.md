# BUILD BRIEF: render-frame.program-trace-freeze — a headless program-key test, and the last writers that change a program key mid-session deleted

Lane RENDER. Stage 2. firstHour true. P1. About 3.5 hours. movesSim false. dependsOn F3-MANIFEST in the scheduler (see QUESTIONS: the freeze steps do not need it; only the test's data does). Four steps (A, B, C, D); each lands on its own and leaves the game working.

## QUESTIONS FOR THE LEAD

1. The intent says "dynamicLightPool always seats its two lights; shadowMap enabled, tone mapping and fog type constant per preset". On HEAD most of that is already true (section 2). The pool, the fog type and `shadowMap.enabled` are already constant; the real remaining writers are: (a) the `acesToneMapping === false` branch that rewrites `renderer.toneMapping` at renderer.js 29883 and 29983, (b) the context-restore write `shadowMap.enabled = false` at 11556, (c) the two global kill switches in programCanon.js, and (d) the Shadows setting handler (22660-22697), which flips the key light's `castShadow` (a program-key term, `numDirLightShadows`) live when the player toggles Shadows. This brief does (a), (b), (c) and the test. It does NOT touch (d): the handler is welded to `_stageShadowDepthOnSettingEnable` and the shadow depth stage that render-frame.shadows-freeze-delete (stage 3, depends F3-SHADERS) deletes whole, and the 11 tests that pin it (list in section 7) are that job's rewrite. Default taken: (d) stays with shadows-freeze-delete; this job's test treats the shadow term as one value per preset (High true, Low/Balanced/Phone/Integrated false, from `ADAPTIVE_QUALITY_TIERS`) and proves it by enumerating both values, so the 40-key cap holds either way. Say so if you want (d) pulled into this job instead (it adds about 2 hours and touches the 11 tests).
2. F3-MANIFEST is "briefed in parallel and not built". Default taken: this job does not import it. The test carries its own minimal `NEED_SETS` table (section 5, owned by this job, one exported function in the test file). If F3-MANIFEST has landed when this job is built, replace that one function body with the manifest's need-set accessor and keep the rest. Nothing else here reads the manifest, so the scheduler may drop the dependency without loss; I kept it as written because the test is only complete once its data is the manifest's.

## 1. What the player gets (plain words)

No visible change. The point is a guarantee the loader can lean on: the set of shader programs the game links is a closed, countable list that does not change while a run is going. Today the title, a Swarm run and each first-hour sector can each hit a link the first time something appears on screen, which is a frozen frame (R27: nothing a run can show compiles at first sight). After this job a test fails the day anyone adds a light, a shadow, a tone or fog variant, a texture-slot combination or a material role that would make a new program appear mid-flight, and the count of programs is capped at 40 (I16 budget 28-40). The loader jobs (F3-SHADERS, F3-READINESS) then compile the whole list behind the veil.

## 2. What exists today (verified on HEAD, 9c26a5a5da4 plus the working tree)

HEAD moved today: the title dwell runner landed in b6e956d31ef..5152b3aa0f3, and c147d9fb743 added the named hard admission gate `foundry-hall` (`registerHardAdmissionGate`, renderer.js ~35017; `_admitFoundryHallForFlight` compiles each hall chunk on the screen target and a linear scratch target) that is exempt from the short drain caps and bounded only by `FIRST_DRAW_REVEAL_CAP_MS` 20000. That gate is the one place a veil legitimately waits on programs; this job feeds it nothing and must not alter it.

Already frozen (the test pins these, no code change needed):
- `src/render/dynamicLightPool.js:28` `DYNAMIC_LIGHT_POOL_SIZE = NOCTURNE_GPU_POINTS` (= 2, `nocturne/bridge.js:9`). Lines 42-49 create the lights once, `visible = true`, `castShadow = false`, intensity 0. A light is switched by intensity only (`_refresh` 92-104, director update). The only removal is `dispose` (122-130), teardown. `nocturne/director.js:93` also sets `visible = true` for every slot. `test/dynamic-light-pool.test.mjs:27` (count never changes, never hidden) and `:157` (flight scene mounts exactly seven constant lights: key and rim directionals, one hemisphere, the two pool points, the hero rim spot `heroRig.js:95`, the player headlight spot `nocturne/runtime.js:44`) already pin the light set. `precompile.js:278/340` mint stand-in point lights only up to `nocturne.pointLights.length` (2), so they add none.
- Fog type: one `new THREE.FogExp2` (`renderer.js:11022`); every later write (`40893-40912`) changes colour and density only. No `scene.fog =` elsewhere (`git grep -n "scene.fog\b" src/render` = that one write).
- `shadowMap.enabled`: written true by `NocturneRuntime` (`nocturne/runtime.js:58`, `:248`), by `_syncShadowMapEnabled` (`renderer.js:39487-39547`, final `enabled = true` at 39543) and, with the setting off, to `this._nocturne?.shadowConfigured === true` (read-only background, no step depends on it). `nocturne/shadows.js:35` sets the hero spot `castShadow = true` once, structural.
- `src/render/nocturne/shadows.js` and `src/render/sectorDimmer.js` need no edit. The dimmer writes only `light.intensity` of the four rig lights (`sectorDimmer.js:58-71`, never `visible`, never add/remove), so it cannot change a program key; the test pins that.

Still unstable (this job fixes):
- Tone mapping: `renderer.toneMapping = THREE.NeutralToneMapping` once at `renderer.js:10967`, then rewritten at `renderer.js:29883-29885` (`_applySectorPostTransitionOptions`) and `29983-29985` (`_syncPostOptions`) to `NoToneMapping` when `acesToneMapping === false`. Nothing in the game sets that false: `git grep -n acesToneMapping -- src` shows every authored value `true` (`renderer.js:12046`, `12057`) and `settings.video` has no such key (`core/gameState.js:55`); it can only arrive from a hand-edited settings file or a test. Three bakes `toneMapping` into every program key (`bloom.js:1581-1668` already re-derives variants by tone). The shader-side `uAces` uniform (`post/spaceRenderGraph.js:318`, `:382`) is a uniform, not a key, and stays.
- `renderer.js:11556`: on context restore, `if (this._shadowSettingOn && this._keyLight) this.renderer.shadowMap.enabled = false;` ("re-gated by _syncShadowMapEnabled on next frame"). It flips a key-visible flag to a value the very next frame undoes; the long comment at 11659-11662 documents the ~12 s of links it causes when the compile misses it. `armAdmissionShadows` (11663) already re-arms for the compile, so the false write only creates the window.
- `src/render/programCanon.js:83-86` and `:390`: `globalThis.__SF_PROGRAM_CANON_OFF__` and `__SF_PROGRAM_SPECIMENS_OFF__` kill switches that change the key family of every PBR material from outside. Set by `scripts/probe-frame-solid.mjs:217` and by two tests. A switch is a second path (AGENTS.md): delete.
- No test enumerates program keys at all. The nearest are `test/program-canon.test.mjs` (slot collapse), `test/program-specimen-pool.test.mjs` (specimen signatures), `test/material-program-family-keys.test.mjs` (family string only). The live count is not read anywhere headless.
- Key vocabulary that exists and is pure (no GL): `canonicalProgramSpecimenSignature(material, object)` (programCanon.js:203-280, includes slot presence + channel, blending, side, transparent, dithering, fog, toneMapped, instancing/skinning/points/sprite axes), `materialAbiShaderFeatures` and `materialProgramFamilyKey(role, {maps, shadow, features})` (`materialAbi.js:64-94`), `MATERIAL_ABI_ROLE` (9 roles, `materialAbi.js:6-16`, `SHADOW_DEPTH` is the depth pass), `ADAPTIVE_QUALITY_TIERS` (`adaptiveQuality.js:83`: low, medium, high, phone, integrated; only `high` has `shadows: true`).

## 3. The design call (made by the lead and Neon; do not reopen)

Safety net first, then freeze. (1) A headless test enumerates, for each need set (Swarm run, each first-hour sector, title) and each preset, every (material role x object kind x light census x shadow flag x tone x fog) through programCanon.js and fails when a key is missing from the generated table or the total exceeds 40. No GL in the test; the lead reads the live count once from the dev counter. (2) Freeze the inputs that make keys unstable: the pool always seats its two lights, `shadowMap.enabled` is constant, tone mapping and fog type are constant per preset, so keys are static and the loader can compile them all behind the veil.

Implementation of the table (my choice inside that call): programCanon.js gains one pure function, `programKeyTable(needSet, preset)`, plus one frozen constant `PROGRAM_KEY_INPUTS`. The table is data computed from the same functions the runtime uses, so a new axis added to the runtime but not to the table makes the coverage check fail. It is exported for the loader jobs to consume later (they compile exactly this list); no loader code is written here.

## 4. Files owned, and files NOT to touch

Owned (edit): `test/render-program-trace.test.mjs` (new), `src/render/programCanon.js`, `src/render/renderer.js` (only the hunks named in steps B and C), `test/one-tone-curve.test.mjs`, `test/program-canon.test.mjs`, `test/program-specimen-pool.test.mjs`, `scripts/probe-frame-solid.mjs` (three sites, step D).

Read only, no edit needed: `src/render/dynamicLightPool.js`, `src/render/nocturne/shadows.js`, `src/render/sectorDimmer.js`, `src/render/nocturne/runtime.js`, `src/render/nocturne/director.js`, `src/render/materialAbi.js`, `src/render/adaptiveQuality.js`. If the builder finds a reason to edit any of them, say so in the report instead.

Do NOT touch: the Shadows setting handler (renderer.js 22660-22697), `_syncShadowMapEnabled` and `_ensureKeyLightShadows` (39487+, 39568+) and `src/render/runtime/shadowDepthStage.js` (render-frame.shadows-freeze-delete owns them); `registerHardAdmissionGate` / `_admitFoundryHallForFlight` and everything in c147d9fb743 (the veil gate); `src/render/titleDwellRunner.js`, `src/render/precompile.js`, `src/render/contentManifest.js` (F3-MANIFEST); `src/core/**`, `src/systems/**` (movesSim false; `npm run -s check:sim` must stay exact).

## 5. Steps

### Step A: the test and the table (no behaviour change)

programCanon.js additions (pure, node-safe; import `NOCTURNE_GPU_POINTS` from `./nocturne/bridge.js` and the ABI roles from `./materialAbi.js`; neither pulls DOM; `bridge.js` imports only `three` and `registry.js`, and `registry.js` imports only `three`, both checked, so stub nothing; `test/program-canon.test.mjs` already imports programCanon.js headless):

```js
export const PROGRAM_KEY_INPUTS = Object.freeze({
  lights: Object.freeze({ directional: 2, hemisphere: 1, point: NOCTURNE_GPU_POINTS, spot: 2 }), // = the seven constant lights
  tone: 'neutral',      // renderer.toneMapping, written once at renderer init
  fog: 'exp2',          // scene.fog is one FogExp2; only colour/density change
  shadowMapEnabled: true,
});
export const PROGRAM_KEY_BUDGET = 40;                 // I16: 28-40 programs
export function programKeyTable(needSet, { shadows }) // returns a sorted array of key strings
```

Each key is `signature|lights=<d>.<h>.<p>.<s>|dirShadow=<0|1>|tone=<>|fog=<>` where `signature` is `canonicalProgramSpecimenSignature` of a representative (material, object) built for each `needSet.entries` row `{ role, kind, transparent?, vertexColors? }` after `canonicalizeAuthoredProgramState` (so the authored-slot collapse is part of what is counted). `kind` is one of `mesh | instanced | skinned | points | sprite`. For `shadows: true` the table also holds the depth-pass keys for each distinct caster kind (mesh, instanced, skinned), because the shadow depth pass links its own programs. Heads up: `canonicalProgramSpecimenSignature` returns null for BatchedMesh and morph-target axes; the table must fail loudly on a null (throw) rather than skip, so a BatchedMesh row cannot hide. (I16 removes BatchedMesh; any need-set row that still names it should be flagged in the report, not silently dropped.)

test/render-program-trace.test.mjs (headless, imports only programCanon.js, materialAbi.js, adaptiveQuality.js, dynamicLightPool.js, sectorDimmer.js, `three`, node:fs/path; never imports renderer.js, which pulls the DOM). Until F3-MANIFEST lands it owns this local data, exported as `needSets()` so the swap is one function:

- `title`: roles opaque_hull, painted_metal, emissive_drive, glass, transparent_vfx on kinds mesh; transparent_vfx on points and sprite.
- `swarm-run` (Foundry hall plus waves 1-30 casts): opaque_hull, painted_metal, bare_mechanical, glass, emissive_drive, decal_damage, terrain_place on mesh and instanced; opaque_hull, painted_metal, emissive_drive on skinned (bosses); transparent_vfx on points, sprite, mesh.
- `helios-first-hour` (harbour, raider, haulers, dock stage): same roles as swarm-run plus terrain_place on mesh; no skinned.
- Cases: (1) each need set x each of the five presets (`low medium high phone integrated`) produces a non-empty table; (2) coverage: for every row, build the real THREE objects, canonicalize, compute the key the same way the runtime would, and assert it is in `programKeyTable` (a deliberately uncovered probe row, for example a MeshPhysicalMaterial with clearcoat, must be reported missing: this proves the test can fail); (3) the union over all need sets for a preset has at most `PROGRAM_KEY_BUDGET` keys, and the union for `high` (the only preset with depth-pass keys) is the one asserted tightest; print the five counts in the assertion message; (4) light census: build a scene with `DynamicLightPool`, request 200 mixed flashes and sustained ids over 600 simulated frames, and assert the string `[type:visible:castShadow]` of every light in the scene is byte-equal before and after (this extends dynamic-light-pool.test.mjs:27 from count to full census); (5) `applySectorDimmer` run through a fade to level 0 and back changes only `intensity` on the four rig lights (visible, count, castShadow identical); (6) the shadow term: the live driver is the player setting `video.shadows` (default on, `renderer.js:35043` `settings.video?.shadows !== false`), not the tier; `ADAPTIVE_QUALITY_TIERS.*.shadows` (`adaptiveQuality.js:100,124,150,176,204,232`) is only the tier default (high true, the other four false). A per-preset constant tone and shadow term is a model, not the runtime. So the table enumerates BOTH shadow values (true and false) for every preset, and the 40 cap is asserted on the union per preset over both values, so it holds if the setting and the tier disagree. Assert the tier defaults as documentation only.
- Source pins (read renderer.js as text, cheap, they guard step B/C): `renderer.toneMapping =` appears exactly once in renderer.js; `scene.fog =` appears exactly once; `shadowMap.enabled = false` does not appear in renderer.js (read only renderer.js as text; never scan src/render); the settings text `acesToneMapping === false` does not appear. These pins go green only after steps B and C: land them in those steps, not in A.

Land A with the first two source pins omitted. Run the test; it must be green.

### Step B: tone mapping is written once

`renderer.js:29883-29885` and `29983-29985`: delete the `this.renderer.toneMapping = options.acesToneMapping === false ? NoToneMapping : NeutralToneMapping` ternary at both sites (keep the `toneMappingExposure` line above each, exposure is a uniform). `renderer.js:10967` stays the single write (`test/one-tone-curve.test.mjs:191` pins it and still passes). Leave `acesToneMapping` in the graph options; it feeds `uAces`, a uniform.

Rewrite `test/one-tone-curve.test.mjs`. Facts: the preview-renderer class starts at `THREE.NoToneMapping` (line 34, not touched); `fallbackHarness` (line 101) starts `renderer.toneMapping: null`. Once the ternaries are gone the route never writes `toneMapping`, so FIVE assertions fail, not two: lines 121-123 (after `_syncPostOptions` expects Neutral), 129-130 (`authored.renderer.toneMapping === Neutral`), 134-138 (the off switch), 142-145 (after `_applySectorPostTransitionOptions` expects Neutral) and 147-148 (off switch again). Fix: change `fallbackHarness` to start `toneMapping: THREE.NeutralToneMapping` (what the constructor writes at 10967) and replace each of those five with `assert.equal(renderer.toneMapping, THREE.NeutralToneMapping, ...)` meaning "the route leaves the constructor's curve alone"; keep every exposure assertion. For the two off-switch cases (`{ acesToneMapping: false }`) assert toneMapping is STILL Neutral, with the message "tone mapping is one curve for the whole session; a settings file cannot switch it". Add the two source pins (B) to render-program-trace.test.mjs.

### Step C: context restore stops flipping the shadow flag

Delete `renderer.js:11556` (`if (this._shadowSettingOn && this._keyLight) this.renderer.shadowMap.enabled = false;`) and update the comment at 11659-11662 to say the restore keeps `shadowMap.enabled` as it was. The next `_syncShadowMapEnabled` writes the same value, so nothing else changes. Before deleting, confirm in the surrounding code (checked on HEAD: line ~11553 `handleContextRestored` and `_selectPostRoute` only call `_syncShadowMapEnabled`-independent paths; `shadowMap.enabled` is a JS property that survives a context restore) that nothing in rehydrate or `_selectPostRoute` reads `shadowMap.enabled` as false. Leaving it true across a restore is the more R27-safe direction: the compile then sees the shadow variant. No test pins the restore write. The comment rewrite at 11659-11662 must drop the "line above disables shadowMap.enabled" wording, not only add the new sentence. Add the pin scoped to renderer.js only (see step A pins). `armAdmissionShadows` stays. Do NOT edit `src/render/npuPlayground.js:282` or `src/render/shadowDepthAdmission.js:1301`, which also write `shadowMap.enabled = false` and are not this job's.

### Step D: delete the kill switches

programCanon.js: remove the `__SF_PROGRAM_CANON_OFF__` early return (line 86) and the `__SF_PROGRAM_SPECIMENS_OFF__` early return (line 390) and update the doc comment at 83. `scripts/probe-frame-solid.mjs`, three sites (read around each first): line 75 the `NO_CANON` definition (`--no-program-canon`), line 217 the `if (flags.noProgramCanon) window.__SF_PROGRAM_CANON_OFF__ = true;` line plus the `{ noProgramCanon: NO_CANON }` argument at 222 (drop the argument; if the evaluate callback then has no flags use, drop the parameter), and line 883 the report field `programCanon: !NO_CANON`. Leaving any of them is a dead flag that does nothing. `test/program-canon.test.mjs`: in the test at line 95 keep the non-PBR and exempt assertions (95-110), delete the kill-switch block (112-121) and rename the test "non-PBR materials and the exempt flag are respected". `test/program-specimen-pool.test.mjs`: delete the switch block (174-181). Do NOT touch the other `__SF_PROGRAM_` names, which are live and not switches: `__SF_PROGRAM_QUERY_TRAP__` (`scripts/lib/releaseSoakProbe.mjs`, `test/pq-033-02-gl-delete-trap.test.mjs`) and `__SF_PROGRAM_TIMELINE__` (`scripts/probe-shader-compile-timeline.mjs`). `git grep -n -E "__SF_PROGRAM_(CANON|SPECIMENS)_OFF__" -- src test scripts` must then return nothing.

## 6. Traps

- Do not import renderer.js, uiStage or anything that touches `document` from the test; read renderer.js with `fs.readFileSync`. The pool and the director are node-safe (dynamic-light-pool.test.mjs imports them).
- `canonicalProgramSpecimenSignature` reads `texture.channel`, so authored maps must be real `THREE.Texture` objects, not stubs (see `authoredMaps()` in program-canon.test.mjs:12).
- The key light is 1 directional with a shadow term; the hero rim and headlight are spots; the headlight is `castShadow = true` for the whole session (`nocturne/runtime.js:48`), so `numSpotLightShadows` is 1 in every preset. Do not model it as a preset variable.
- `numDirLightShadows` follows `key.castShadow`, which follows the Shadows setting (22675, 39493-39546). That is why the dir-shadow term is enumerated per preset and not hard-coded; do not "freeze" it in this job (QUESTIONS 1).
- The 40 is a model count: it proves the closed list cannot silently grow, not that the live count is 28-40. The lead reads the dev counter once after landing and records the number in the report; if the live count is above the model's, add the missing axis to the table (that is the test doing its job).
- Do not weaken `DYNAMIC_LIGHT_POOL_SIZE` or add a light kind: `dynamic-light-pool.test.mjs:157` pins seven.
- The Foundry hall veil gate (c147d9fb743) compiles chunks on two targets; screen vs linear scratch is an output-target difference of the same keys, not a second key family. Do not model it as an axis.
- Windows CRLF: stage exact paths only; never `git add -A`.

## 7. Tests: add, rewrite, and every file that names what you delete or touch

Add: `test/render-program-trace.test.mjs` (section 5 A, B, C pins).

Rewrite (names deleted or behaviour changed; found with `git grep -n` on HEAD):
- `test/one-tone-curve.test.mjs` (lines 134-138, 147-148: the NoToneMapping branch).
- `test/program-canon.test.mjs` (112-121) and `test/program-specimen-pool.test.mjs` (174-181): `__SF_PROGRAM_*_OFF__`.
- `scripts/probe-frame-solid.mjs` lines 75, 217/222, 883 (step D).

Not touched by this job but named so nobody "fixes" them here (they pin the Shadows setting handler and the key-light flips that render-frame.shadows-freeze-delete rewrites): `test/renderer-settings-runtime-truth.test.mjs`, `test/foundry-render-set.test.mjs`, `test/live-sector-cook-owner-runtime.test.mjs`, `test/opening-player-compile-parentage.test.mjs`, `test/shadow-depth-admission.test.mjs`, `test/renderer-shadow-frame.test.mjs`, `test/rigid-batch-shadow-gate.test.mjs`, `test/illustrated-surface-shadow.test.mjs`, `test/ui-stage-berth-prewarm.test.mjs`, `test/authored-precompile-residency.test.mjs`, `test/nocturne-director-admission.test.mjs`. They stay green here because steps A-D leave those code paths alone. Run the first three plus `nocturne-director-admission` once as a guard.

## 8. Checks (the builder boots nothing; the lead boots)

1. `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1` with at most 8 files per call:
   call 1: `test/render-program-trace.test.mjs test/program-canon.test.mjs test/program-specimen-pool.test.mjs test/one-tone-curve.test.mjs test/dynamic-light-pool.test.mjs test/material-program-family-keys.test.mjs`
   call 2: `test/renderer-settings-runtime-truth.test.mjs test/foundry-render-set.test.mjs test/nocturne-director-admission.test.mjs test/title-veil-handover-gate.test.mjs`
2. `node --check src/render/programCanon.js src/render/renderer.js scripts/probe-frame-solid.mjs test/render-program-trace.test.mjs` (one call each).
3. `npm run -s check:sim` must print `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
4. Stage exact paths; builders launched by the director do not commit unless told.

## 9. Done means (numbers)

- `node --test test/render-program-trace.test.mjs` is green and prints five per-preset key counts, each at most 40 (the model count; report the five numbers). A probe row outside the table makes the coverage test fail (shown once by the builder in the report).
- `git grep -n -E "__SF_PROGRAM_(CANON|SPECIMENS)_OFF__" -- src test scripts` returns 0 lines; `git grep -n -c "toneMapping = " -- src/render/renderer.js` shows exactly one write; `git grep -n "shadowMap.enabled = false" -- src/render/renderer.js` returns 0 lines (npuPlayground.js and shadowDepthAdmission.js keep theirs).
- The light census test shows the seven-light string identical across 600 frames of 200 mixed requests; the dimmer test shows `visible` and count unchanged.
- The two safe-test calls are green; `npm run -s check:sim` prints the hash above.
- Report in this order: what the player now gets (nothing visible; a closed program list), what was checked and what it showed (the five counts), what is still wrong or unverified (the live count against the dev counter is the lead's one read; the Shadows setting's live `castShadow` flip remains until render-frame.shadows-freeze-delete; the need-set data is local until F3-MANIFEST lands).

## 10. Review folded

Applied (all verified against HEAD): (1) step D and Done greps narrowed to `__SF_PROGRAM_(CANON|SPECIMENS)_OFF__`; the QUERY_TRAP and TIMELINE names are live and off limits. (2) `shadowMap.enabled = false` check scoped to renderer.js; npuPlayground.js:282 and shadowDepthAdmission.js:1301 are not ours. (3) Step B rewritten: five failing assertions (121-123, 129-130, 134-138, 142-145, 147-148), harness set to start Neutral. Partly refuted: the brief's "starts null" was true of `fallbackHarness` (line 101, `toneMapping: null`); the reviewer's line 34 is a different class (preview renderer, NoToneMapping). Both are now stated. (4) probe-frame-solid.mjs is three sites (75, 217/222, 883). (5) Shadow term enumerated for both values per preset; tier flag is a default, tone/shadow constants labelled a model. (6) Step C now requires confirming rehydrate does not read the flag, states why leaving it true is safer, and says to drop the "line above disables" comment wording. (7) shadowConfigured marked read-only. (8) bridge.js/registry.js noted node-safe. (9) no change needed. Refused: none.

## LEAD ANSWERS (17:50 2026-12-06)

1. Default accepted: (d), the Shadows setting's live `castShadow` flip, stays with render-frame.shadows-freeze-delete. This job enumerates the shadow term with both values per preset as written.
2. F3-MANIFEST has landed (3ce11646336, 84eacdfd43a), so the test reads the manifest and carries no local table. The need sets are `manifestLevelIds()` (title shell, the Swarm levels and every sector level, sorted) crossed with the presets in `PRESET_NEED_SETS`; for each pair `levelManifest({ tier, levelId, presetId })` gives the rows the level must hold, and `needSetFor(presetId)` the preset. All three are exported from `src/render/contentManifest.js` and are node-safe. Replace the brief's local `NEED_SETS` function with these calls and keep the rest. Drop the F3-MANIFEST dependency note from the report's "still unverified" line.
3. Order: start after render-frame.jump-sector-load lands (one writer in render). render-frame.load-session follows this job.
