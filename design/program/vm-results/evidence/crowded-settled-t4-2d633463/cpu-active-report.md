# active CPU profile

Profiled 32470.8 ms of V8 time. JS 77.1%, (program) 22.2%, idle 0.3%, GC 0.3%.

## Top self time by function

- 7222.9 ms (22.2%) — `(program) @ native:0`
- 678.7 ms (2.1%) — `unreadyDrawGuard @ src/render/bloom.js:1783`
- 647.9 ms (2.0%) — `WebGLRenderer.renderBufferDirect @ vendor/three.module.js:17970`
- 441.4 ms (1.4%) — `setProgram @ vendor/three.module.js:19922`
- 429.7 ms (1.3%) — `syncEntityViewsSteps @ src/render/renderer.js:33299`
- 330.9 ms (1.0%) — `upload @ vendor/three.module.js:6536`
- 298.8 ms (0.9%) — `from @ scripts/lib/simSabEnvelope.mjs:271`
- 285.7 ms (0.9%) — `refreshUniformsCommon @ vendor/three.module.js:15802`
- 253.1 ms (0.8%) — `preparePresentedDraw @ src/render/packageCpuDetach.js:1658`
- 210.2 ms (0.6%) — `renderObject @ vendor/three.module.js:19581`
- 191.9 ms (0.6%) — `bindVertexArray @ native:0`
- 175.8 ms (0.5%) — `updateCraftMicroMotion @ src/render/shipMicroMotion.js:1836`
- 154.2 ms (0.5%) — `formatFloorPadLabel @ src/ui/floatingText.js:150`
- 151.0 ms (0.5%) — `materialTextureFault @ src/render/textureReadiness.js:87`
- 145.7 ms (0.4%) — `Object3D.updateMatrixWorld @ vendor/three.module.js:240`
- 145.3 ms (0.4%) — `bufferSubData @ native:0`
- 144.3 ms (0.4%) — `sabEnvelopeDrain @ scripts/lib/simSabEnvelope.mjs:432`
- 143.9 ms (0.4%) — `uniformMatrix4fv @ native:0`
- 132.9 ms (0.4%) — `updatePresentedSceneMatrices @ src/render/presentedSceneMatrices.js:7`
- 130.8 ms (0.4%) — `setValue @ vendor/three.module.js:6385`
- 129.5 ms (0.4%) — `refreshMaterialUniforms @ vendor/three.module.js:15706`
- 128.5 ms (0.4%) — `copyArray @ vendor/three.module.js:5492`
- 127.7 ms (0.4%) — `setValueV3f @ vendor/three.module.js:5573`
- 126.9 ms (0.4%) — `projectObject @ vendor/three.module.js:19305`
- 126.3 ms (0.4%) — `Object3D.updateMatrixWorld @ vendor/three.module.js:240`
- 124.0 ms (0.4%) — `checkPresentedTextureSlot @ src/render/packageCpuDetach.js:1619`
- 117.0 ms (0.4%) — `projectObject @ vendor/three.module.js:19305`
- 114.5 ms (0.4%) — `sabEnvelopeDrain @ scripts/lib/simSabEnvelope.mjs:432`
- 113.3 ms (0.3%) — `(garbage collector) @ native:0`
- 108.8 ms (0.3%) — `projectObject @ vendor/three.module.js:19305`

## Self time by source file

- 7222.9 ms (22.2%) — `(program)`
- 6886.7 ms (21.2%) — `vendor/three.module.js`
- 2571.1 ms (7.9%) — `(native)`
- 1483.9 ms (4.6%) — `src/render/renderer.js`
- 1083.3 ms (3.3%) — `vendor/three.core.js`
- 907.9 ms (2.8%) — `scripts/lib/simSabEnvelope.mjs`
- 792.9 ms (2.4%) — `src/render/bloom.js`
- 768.2 ms (2.4%) — `src/core/simLaneMain.js`
- 720.1 ms (2.2%) — `src/render/vfx.js`
- 538.8 ms (1.7%) — `src/render/packageCpuDetach.js`
- 392.1 ms (1.2%) — `src/render/snapshotFence.js`
- 301.7 ms (0.9%) — `src/ui/hud.js`
- 245.5 ms (0.8%) — `src/render/dynamicBufferRanges.js`
- 239.9 ms (0.7%) — `src/render/shipMicroMotion.js`
- 225.7 ms (0.7%) — `src/render/residencyManager.js`
- 221.7 ms (0.7%) — `src/ui/floatingText.js`
- 217.8 ms (0.7%) — `src/ui/threatHalo.js`
- 208.4 ms (0.6%) — `scripts/lib/simReadModel.mjs`
- 180.1 ms (0.6%) — `src/render/floorMarks.js`
- 178.6 ms (0.6%) — `src/render/partsLibrary.js`
- 175.2 ms (0.5%) — `src/runtime/representativeCombatActors.js`
- 155.2 ms (0.5%) — `src/render/textureReadiness.js`
- 145.2 ms (0.4%) — `node_modules/three.quarks/dist/three.quarks.esm.js`
- 138.6 ms (0.4%) — `src/render/presentationWorld.js`
- 136.1 ms (0.4%) — `src/render/arenaSets/foundrySet.js`
