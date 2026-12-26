# Renderer

[Rendering](../../docs/systems/rendering.md) · [Camera](../../docs/systems/camera.md) · [Visual assets](../../docs/visual-assets/README.md)

## Frame ownership

- `renderer.js` prepares the frame. `src/core/renderUpdatePhase.js` runs `vfx.update` between
  `prepareFrame` and `drawPreparedFrame`. `post/spaceRenderGraph.js` owns the flight pass.
  `post/postPresentation.js` supplies shaders, shared constants and selective bloom.
- `snapshotEntity` hashes `entity.data`. Put cosmetic latches in `state.presentation` or `state.render`.
  Keep allocations out of frame loops and damage in the simulation.
- `camera.js` follows position only. `cameraGlide.js` uses `cameraRoofAt` to move up and back
  along the view ray ahead of solids. Keep the camera clear when tuning `GLIDE_TUNING`.
  `feel.js` owns hit-stop, FOV, vignette and shake scale.
- `precompile.js` handles warm-up and `lod.js` detail. Shipped diagnostics include
  `diagnostics.js`, `bufferResizeDiagnostic.js`, `postTelemetry.js` and `shaderLinkReporter.js`.
  Keep offline harnesses in `src/testing/` or `scripts/lib/`.

## Assets and lifetime

`assetLoader.js` returns `null` on failure. `partsLibrary.js` can still draw procedural
geometry. Check `getAuthoredAssetDiagnostic` when a model looks wrong. The game loads
[release assets](../../assets/ships/AGENTS.md) via the parts maps.

- Use cancellation and deadlines for async loads. `observePipelineAdmission` observes
  detached promises while preserving rejection for callers that await them.
- Stream against visual bounds and upcoming zoom. Keep approaching wrecks and stations
  eligible during first flight. Rebind mesh and view when promoting an entity with the same id.
- Warm shadow depth on a private map. Live refresh needs both `renderer.shadowMap.needsUpdate`
  and `light.shadow.needsUpdate`.

## Effects

- Give glow a source and a surface to light. Use [volume and motion](../../docs/visual-assets/VFX_TECHNIQUE_STANDARD.md)
  for the object itself. Reserve points, sprites or glow cards as standalone objects for distant stars.
  [VFX](vfx/AGENTS.md) and [forces](forceLanguage/AGENTS.md) share the particle pool.
  Keep cosmetic randomness in `vfx.js` and `feel.js` speed lines.
- [Ship](ships/AGENTS.md) thrust points along −ax. The world-space contrail ages independently of the plume.
- `floorMarks.js` draws instanced shadows and a 512-mark event ring. Baked outlines fade in over
  0.15 s of run time. Ships, drones and freighters retain `SHIP_SHADOW_MIN_STRENGTH` plus contact
  shadows. `HullScorchPool` in `weapons/contactMarks.js` owns hull scars.
- Deck marks use linear `FLOOR_MARK_COLORS` before tone mapping. `sampleLightDirectionField`
  falls back from the stored field to fires and lamps, then key light. Wait for the stored
  field when comparing captures. Burning deaths leave slag even when the event only reports
  `cause: 'wasted'`. The hearth itself does no damage.
