# Renderer

`renderer.js` prepares the frame. `src/core/renderUpdatePhase.js` runs `vfx.update` before
`drawPreparedFrame`. `post/spaceRenderGraph.js` owns the flight pass.

## What can be surprising

- `snapshotEntity` hashes `entity.data`. Cosmetic state belongs in `state.presentation`
  or `state.render` so it stays out of replays and saves.
- `partsLibrary.js` can draw a fallback when `assetLoader.js` returns `null`.
  `getAuthoredAssetDiagnostic` identifies the [model](../../assets/ships/AGENTS.md) that loaded.
  For pop-in, consider visual bounds, upcoming zoom and whether both mesh and view
  were rebound when an ID was reused.
- `cameraGlide.js` uses `cameraRoofAt` to clear solids along the view ray.
  `feel.js` handles shake, hit-stop and FOV.
- `observePipelineAdmission` observes detached loads while preserving rejection for callers
  that await them. Cancellation and deadlines help when switching sessions.
- Shadow warm-up uses a private map. Live refresh needs both
  `renderer.shadowMap.needsUpdate` and `light.shadow.needsUpdate`.

[Volume and motion](../../docs/visual-assets/VFX_TECHNIQUE_STANDARD.md) give effects shape.
Glow works best with a visible source and a surface to light.
`floorMarks.js` handles deck marks, `HullScorchPool` handles hull scars.
For lighting comparisons, let the stored field replace the temporary lamp and fire estimates.
