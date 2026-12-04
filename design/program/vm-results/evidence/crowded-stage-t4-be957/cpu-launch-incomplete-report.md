# launch-incomplete CPU profile

Profiled 63780.0 ms of V8 time. JS 59.4%, (program) 10.4%, idle 29.4%, GC 0.8%.

## Top self time by function

- 6621.7 ms (10.4%) — `(program) @ native:0`
- 3648.0 ms (5.7%) — `WebGLUniforms @ vendor/three.module.js:6477`
- 2140.6 ms (3.4%) — `WebGLUniforms @ vendor/three.module.js:6477`
- 1699.9 ms (2.7%) — `WebGLUniforms @ vendor/three.module.js:6477`
- 1527.7 ms (2.4%) — `sfLayoutReadCounter @ src/ui/domInstrumentation.js:196`
- 1166.5 ms (1.8%) — `WebGLUniforms @ vendor/three.module.js:6477`
- 628.6 ms (1.0%) — `getParameters @ vendor/three.module.js:7964`
- 604.0 ms (0.9%) — `getParameters @ vendor/three.module.js:7964`
- 556.2 ms (0.9%) — `frame @ src/core/presentationRunner.js:1565`
- 525.7 ms (0.8%) — `(garbage collector) @ native:0`
- 511.1 ms (0.8%) — `removeEventListener @ native:0`
- 505.5 ms (0.8%) — `WebGLRenderer.renderBufferDirect @ vendor/three.module.js:17970`
- 487.6 ms (0.8%) — `getProgram @ vendor/three.module.js:19662`
- 447.9 ms (0.7%) — `getProgram @ vendor/three.module.js:19662`
- 358.3 ms (0.6%) — `setProgram @ vendor/three.module.js:19922`
- 329.0 ms (0.5%) — `WebGLRenderer.renderBufferDirect @ vendor/three.module.js:17970`
- 316.2 ms (0.5%) — `query @ native:5447`
- 300.2 ms (0.5%) — `preparePresentedDraw @ src/render/packageCpuDetach.js:1658`
- 299.6 ms (0.5%) — `(anonymous) @ src/render/canvasTextureStore.js:77`
- 299.0 ms (0.5%) — `preparePresentedDraw @ src/render/packageCpuDetach.js:1658`
- 275.2 ms (0.4%) — `WebGLUniforms @ vendor/three.module.js:6477`
- 273.7 ms (0.4%) — `sfLayoutReadCounter @ src/ui/domInstrumentation.js:214`
- 270.6 ms (0.4%) — `setProgram @ vendor/three.module.js:19922`
- 266.6 ms (0.4%) — `check @ native:7056`
- 240.7 ms (0.4%) — `loadBakedFoundryIblTexture @ src/render/foundryEnvironment.js:149`
- 223.7 ms (0.4%) — `post @ src/core/simLaneMain.js:5171`
- 222.6 ms (0.3%) — `bindVertexArrayObject @ vendor/three.module.js:2000`
- 220.1 ms (0.3%) — `projectMesh @ vendor/three.module.js:19272`
- 208.4 ms (0.3%) — `bindVertexArrayObject @ vendor/three.module.js:2000`
- 205.4 ms (0.3%) — `buildBundle @ src/render/proceduralPbrFallback.js:128`

## Self time by source file

- 20585.4 ms (32.3%) — `vendor/three.module.js`
- 6621.7 ms (10.4%) — `(program)`
- 2257.1 ms (3.5%) — `src/ui/domInstrumentation.js`
- 1876.7 ms (2.9%) — `(native)`
- 1453.5 ms (2.3%) — `vendor/three.core.js`
- 1115.0 ms (1.7%) — `src/render/packageCpuDetach.js`
- 631.1 ms (1.0%) — `src/render/glInstrumentation.js`
- 623.3 ms (1.0%) — `src/render/canvasTextureStore.js`
- 592.3 ms (0.9%) — `src/core/presentationRunner.js`
- 574.9 ms (0.9%) — `src/core/simLaneMain.js`
- 525.7 ms (0.8%) — `(garbage collector)`
- 490.8 ms (0.8%) — `scripts/lib/simSabEnvelope.mjs`
- 428.6 ms (0.7%) — `src/render/thruster/volume/plumeNoiseVolume.js`
- 294.9 ms (0.5%) — `src/render/visualFactory.js`
- 265.2 ms (0.4%) — `src/render/renderer.js`
- 254.6 ms (0.4%) — `vendor/addons/loaders/GLTFLoader.js`
- 242.3 ms (0.4%) — `src/render/foundryEnvironment.js`
- 224.6 ms (0.4%) — `src/render/proceduralPbrFallback.js`
- 206.3 ms (0.3%) — `src/render/bloom.js`
- 204.9 ms (0.3%) — `src/render/illustratedSurface.js`
- 200.0 ms (0.3%) — `src/render/startupGpuResidency.js`
- 195.5 ms (0.3%) — `src/render/renderPackageLoader.js`
- 193.7 ms (0.3%) — `src/ui/orrery/typeGovernor.js`
- 190.1 ms (0.3%) — `src/ui/screens/mainMenu.js`
- 183.0 ms (0.3%) — `src/render/floorMarks.js`
