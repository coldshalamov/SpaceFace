# src/render/ — Agent Notes

Presentation / GPU layer; never writes sim state. System pages: `docs/systems/rendering.md`,
`docs/systems/camera.md`, `docs/systems/audio.md` (sound hooks). Asset pipeline: `assets/AGENTS.md`.
Visual-work front door: `docs/visual-assets/README.md`.

**Style:** a glow has a source and lands on something; bloom blobs read as cheap.

## Silent-fallback trap

`assetLoader.js` returns `null` on authored-load failure and records a diagnostic;
`partsLibrary.js` keeps procedural fallback geometry. The entity stays visible. Inspect
`getAuthoredAssetDiagnostic`; `check:assets:live` launches Chrome. Runtime loads **RELEASE**
(`assets/ships/release/parts/`), not source. A model must be in the source manifest, generated
release manifest, and the appropriate `partsLibrary.js` map. Failure modes:
`assets/ships/AGENTS.md` and `docs/COMMON_BUGS.md` §3.

## Diagnostics vs offline harness

Shipped player diagnostics live in this tree: `src/render/diagnostics.js`,
`src/render/bufferResizeDiagnostic.js`, `src/render/postTelemetry.js`,
`src/render/shaderLinkReporter.js`, and the `assetLoader.js` diagnostic readers. Offline harnesses
under `src/testing/` and `scripts/lib/` are not in the player bundle.

## Non-obvious owners

- `renderer.js`, `precompile.js`, `lod.js` — frame, hitch, quality.
- `assetLoader.js` / `partsLibrary.js` — fetch/validate GLB; ship/role/archetype maps.
- `vfx.js` — pooled cosmetic particles. Player-facing VFX obey
  `docs/visual-assets/VFX_TECHNIQUE_STANDARD.md`. No `THREE.Points` / `THREE.Sprite` / glow card as
  the object itself; distant background stars are the only exception. Inventory:
  `docs/visual-assets/SOFT_CARD_INVENTORY.json`.
- `camera.js` — position-follow only, never yaw. `feel.js` — hit-stop, FOV, vignette, the screen-shake scale.
- `cameraGlide.js` — predictive obstacle clearance: the camera dollies up-and-back along its own view
  ray ahead of solids (renderer `cameraRoofAt` answers any column). Never inside a solid is the
  invariant; tune `GLIDE_TUNING`, with `scripts/probe-camera-clearance.mjs` (a browser probe).
- `post/postPresentation.js` — selective bloom with the shared post constants and shaders; no
  universal cap.
- `floorMarks.js` — the one owner of what lies on an arena deck: laid outline shadows (one instanced
  draw for every body, each kind's footprint baked between frames; a kind's shadows fade in over
  0.15 s on the run clock once baked; a ship, drone or freighter always lays at least
  `SHIP_SHADOW_MIN_STRENGTH`, plus a contact shadow straight beneath it) and the 512-mark ring (one draw: scorch, scrape, dent, glow
  trail, slag splash, press print, each from a sim event). `HullScorchPool` in
  `weapons/contactMarks.js` is for scars attached to hulls. Deck light arrives through
  `sampleLightDirectionField` (stored field, then the hall's fires and lamps, then the key light).
  The deck is lit in linear light and tone-mapped after this pass: a mark colour is a linear-light
  value from `FLOOR_MARK_COLORS`, named by what it should be on screen. A display value written
  raw as a literal shows as rust, brighter than the deck. A body that dies while Burning leaves
  slag; the sim's kill event for that says only `cause: 'wasted'`, and the hearth itself kills
  nothing (CX-181). Focused tests: `test/floor-marks.test.mjs`,
  `test/foundry-stored-light-direction.test.mjs`, `test/floor-marks-room-kills.test.mjs` (boots
  the real sim, so it is slow). The capture waits for the stored light field before it shoots.
- `vfx.update` runs between `prepareFrame` and `drawPreparedFrame` (`src/core/renderUpdatePhase.js`).
  A header that says the pool runs after draw is wrong.
- `snapshotEntity` hashes `entity.data`. A cosmetic latch on an entity is a sim write. Presentation
  flags belong on `state.presentation` or `state.render`.
- Weapon bolts, shield contacts, and force-language pools do not apply damage and do not call
  `Math.random`. Cosmetic `Math.random` stays inside `vfx.js` / `feel.js` speed lines.
- Thruster axis is −ax. Contrail is world-space and age-clocked; do not retune it from the plume
  module.
- `post/spaceRenderGraph.js` owns flight presentation; `post/postPresentation.js` supplies the
  shared post constants and shaders.
- Nested hazard notes: `combat/`, `ships/`, `vfx/`, `forceLanguage/`. The parent note is enough for
  `characters/`, `energy/`, `post/`, `thruster/`, and `weapons/`.

No per-frame allocations in render loops.

Authored async admissions use cancellation/deadline scopes. Fire-and-forget pipeline promises are
observed with `observePipelineAdmission` without changing the original rejection for awaited owners.
Focused lifetime tests: `test/authored-async-liveness.test.mjs`,
`test/renderer-owner-lifetime.test.mjs`.

Streaming admission uses visual envelopes and the upcoming camera zoom; first-flight holds must not
park approaching authored wrecks/stations. Shadow-depth warm-up owns a private shadow map, and live
refresh requests arm both renderer.shadowMap.needsUpdate and light.shadow.needsUpdate. Presentation
rebinds restore mesh/view on promoted same-id entities. Focused tests:
`test/frame-solid-glass-priority.test.mjs`, `test/shadow-depth-admission.test.mjs`,
`test/asteroid-pool-rekey.test.mjs`.
