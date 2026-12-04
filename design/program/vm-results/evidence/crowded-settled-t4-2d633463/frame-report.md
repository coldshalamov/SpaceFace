
CRUCIBLE CPU PROFILE (PQ-210.01)
  GPU                      ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)
  whole-machine CPU busy   40 % of 8 logical cores during the profile window
  route                    CRUCIBLE seed 4242, default kit; at end 9 hostiles (peak 10), 0 projectiles (peak 0), 45 entities, 0 draw calls, 242 programs
  fight progression        1 kills; waves materialized: w1×3 w1×7
  window                   25 s weave-and-shoot, 4644 frames
  active simulation        2.63 → 94.75 s (92.12 s; phase active)
  callback ms p50/p95      13.7 / 24.2; mean 15.4; >33.4 ms: 65
  phase means (ms)         callback 15.4  sim 1.0  present 13.9  render 10.9  vfx 0.4  ui 2.2  feel 0.1  admission 0.0  untracked 0.7
  visible scene lights     point 3/3  spot 4/4  dir 3/4  (visible/total; the visible count is baked into every lit program)
    lit point lights       SF_Nocturne_Point_0 i=1022.88  SF_Nocturne_Point_1 i=158.70  SF_Nocturne_Point_2 i=1288.19
  profiled (main thread)   26383.7 ms total; JS 76.3%, (program) 23.0%, idle 0.4%, GC 0.2%
  TOP SELF TIME BY FUNCTION
     1.   6077.0 ms  23.0%  (program) @ native:0
     2.    601.4 ms   2.3%  WebGLRenderer.renderBufferDirect @ vendor/three.module.js:17970
     3.    504.4 ms   1.9%  unreadyDrawGuard @ src/render/bloom.js:1783
     4.    363.0 ms   1.4%  sabEnvelopeDrain @ scripts/lib/simSabEnvelope.mjs:432
     5.    361.5 ms   1.4%  setProgram @ vendor/three.module.js:19922
     6.    278.9 ms   1.1%  syncEntityViewsSteps @ src/render/renderer.js:33299
     7.    277.4 ms   1.1%  upload @ vendor/three.module.js:6536
     8.    242.7 ms   0.9%  preparePresentedDraw @ src/render/packageCpuDetach.js:1658
     9.    202.9 ms   0.8%  bindVertexArray @ native:0
    10.    199.6 ms   0.8%  refreshUniformsCommon @ vendor/three.module.js:15802
    11.    180.2 ms   0.7%  sabEnvelopeDrain @ scripts/lib/simSabEnvelope.mjs:432
    12.    178.0 ms   0.7%  renderObject @ vendor/three.module.js:19581
    13.    131.5 ms   0.5%  setValue @ vendor/three.module.js:6385
    14.    129.9 ms   0.5%  updateCraftMicroMotion @ src/render/shipMicroMotion.js:1836
    15.    129.5 ms   0.5%  setValueM4 @ vendor/three.module.js:5698
    16.    122.1 ms   0.5%  uniformMatrix4fv @ native:0
    17.    108.5 ms   0.4%  formatFloorPadLabel @ src/ui/floatingText.js:150
    18.    100.6 ms   0.4%  sabEnvelopeDrain @ scripts/lib/simSabEnvelope.mjs:432
    19.     95.8 ms   0.4%  getBindingState @ vendor/three.module.js:2012
    20.     95.7 ms   0.4%  projectObject @ vendor/three.module.js:19305
    21.     93.7 ms   0.4%  renderObjects @ vendor/three.module.js:19554
    22.     91.7 ms   0.3%  uniform3f @ native:0
    23.     90.0 ms   0.3%  bindTexture @ native:0
    24.     89.8 ms   0.3%  inkText @ src/ui/markerCanvas.js:119
    25.     89.4 ms   0.3%  setValueV3f @ vendor/three.module.js:5573
    26.     84.5 ms   0.3%  Object3D.updateMatrixWorld @ vendor/three.module.js:240
    27.     83.5 ms   0.3%  Object3D.updateMatrixWorld @ vendor/three.module.js:240
    28.     80.0 ms   0.3%  setValueV3f @ vendor/three.module.js:5573
    29.     78.0 ms   0.3%  contactCrunElement @ src/ui/hud.js:5868
    30.     76.8 ms   0.3%  updateMatrix @ vendor/three.core.js:7639
    31.     74.9 ms   0.3%  getPropertyValue @ native:0
    32.     70.0 ms   0.3%  projectObject @ vendor/three.module.js:19305
    33.     69.8 ms   0.3%  copyArray @ vendor/three.module.js:5492
    34.     69.7 ms   0.3%  applyTickReply @ src/core/simLaneMain.js:2945
    35.     69.4 ms   0.3%  geometryAttributeFor @ vendor/three.module.js:2116
    36.     68.6 ms   0.3%  refreshMaterialUniforms @ vendor/three.module.js:15706
    37.     67.1 ms   0.3%  authoredBoundaryPreparationSignature @ src/render/runtime/sectorBoundaryLifecycle.js:16
    38.     64.9 ms   0.2%  setValueV1f @ vendor/three.module.js:5532
    39.     64.3 ms   0.2%  (garbage collector) @ native:0
    40.     63.5 ms   0.2%  setValue @ vendor/three.module.js:6520
  SELF TIME BY SOURCE FILE
      6077.0 ms  23.0%  (program)
      5590.9 ms  21.2%  vendor/three.module.js
      2251.3 ms   8.5%  (native)
      1201.2 ms   4.6%  src/render/renderer.js
      1144.3 ms   4.3%  vendor/three.core.js
       741.4 ms   2.8%  scripts/lib/simSabEnvelope.mjs
       656.5 ms   2.5%  src/core/simLaneMain.js
       604.6 ms   2.3%  src/render/bloom.js
       561.9 ms   2.1%  src/ui/hud.js
       439.3 ms   1.7%  src/render/packageCpuDetach.js
       262.7 ms   1.0%  src/render/snapshotFence.js
       253.7 ms   1.0%  src/ui/markerCanvas.js
       192.4 ms   0.7%  src/render/shipMicroMotion.js
       192.0 ms   0.7%  src/render/arenaSets/foundrySet.js
       173.6 ms   0.7%  src/ui/floatingText.js
       160.7 ms   0.6%  src/render/residencyManager.js
       151.3 ms   0.6%  src/render/partsLibrary.js
       142.3 ms   0.5%  src/render/tabletopPolicy.js
       138.0 ms   0.5%  src/render/textureReadiness.js
       134.9 ms   0.5%  src/core/presentationRunner.js
       133.5 ms   0.5%  src/render/dynamicBufferRanges.js
       130.1 ms   0.5%  src/ui/threatHalo.js
       119.3 ms   0.5%  src/runtime/representativeCombatActors.js
       103.8 ms   0.4%  src/core/perfCounters.js
       102.0 ms   0.4%  src/render/floorMarks.js
  console errors           0
