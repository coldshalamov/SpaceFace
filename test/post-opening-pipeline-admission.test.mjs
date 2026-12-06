import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

import {
  bindEnvironmentToStandardMaterials,
  collectFirstFlightEffectRoots,
  collectFirstFlightLayerDrawables,
} from '../src/render/latePipelineAdmission.js';
import { shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';
import { isEntityRenderRelevant } from '../src/render/renderer.js';
import { isInitialAuthoredCompositionEntity } from '../src/render/partsLibrary.js';
import { resolveTouchDrawableSession } from '../src/render/runtime/openingAdmissionPlanning.js';
import { cookLiveSceneGpu } from '../src/render/liveSceneCook.js';
import { touchSubjectOnExactTarget } from '../src/render/openingGpuAdmission.js';
import { waitForCurrentRenderPipelines, waitForOpeningGpuResources } from '../src/render/pipelineReadiness.js';

test('loading waitForCurrentRenderPipelines drains optional post-opening pipelines after the exact plan', async () => {
  const timeline = [];
  const state = {
    mode: 'loading',
    render: {
      pipelinePrecompileReady: Promise.resolve(),
      captureOpeningSubmissionPlan: () => {
        timeline.push('exact:capture');
        return { complete: true, firstPlayablePipelineSet: { complete: true } };
      },
      drainOpeningSubmissionPlan: async () => {
        timeline.push('exact:drain');
      },
      preparePostOpeningPipelines: async () => {
        timeline.push('post-opening');
        return { skipped: false };
      },
    },
  };

  assert.equal(await waitForCurrentRenderPipelines(state, 1000), true);
  assert.deepEqual(timeline, ['exact:capture', 'exact:drain', 'post-opening']);
  assert.equal(typeof state.render.postOpeningPipelinesReady?.then, 'function');
  assert.equal(typeof state.render.liveSceneCookReady?.then, 'function');
  assert.equal(state.render.liveSceneCook.skipped, true);
  assert.equal(state.render.liveSceneCook.reason, 'no-live-scene');
});

test('cookLiveSceneGpu compiles and uploads the live scene subjects', async () => {
  const calls = [];
  const scene = { name: 'live-sector' };
  const camera = { name: 'flight-cam' };
  const state = {
    mode: 'loading',
    render: {
      renderer: {
        compileAsync: async (subject, cam) => {
          calls.push(['compile', subject.name, cam.name]);
        },
      },
      scene,
      camera,
    },
  };
  const result = await cookLiveSceneGpu(state, {
    prepareResidency: async (_renderer, subject) => {
      calls.push(['buffers', subject.name]);
      return { skipped: false, textures: 2 };
    },
  });
  assert.equal(result.liveScene, true);
  assert.equal(result.programs.method, 'compileAsync');
  assert.deepEqual(calls, [
    ['compile', 'live-sector', 'flight-cam'],
    ['buffers', 'live-sector'],
  ]);
});

test('loading cook uses the live scene programs and buffers, not a dummy catalog', async () => {
  const cooked = [];
  const state = {
    mode: 'loading',
    render: {
      cookLiveSceneGpu: async () => {
        cooked.push('live');
        return { skipped: false, liveScene: true };
      },
    },
  };
  const result = await cookLiveSceneGpu(state);
  assert.deepEqual(cooked, ['live']);
  assert.equal(result.liveScene, true);
  assert.equal(state.render.liveSceneCook.liveScene, true);
});

test('flight mode refuses a live-scene cook so dummy mid-flight prewarm stays dead', async () => {
  const result = await cookLiveSceneGpu({
    mode: 'flight',
    render: { scene: {}, renderer: {}, camera: {} },
  });
  assert.equal(result.skipped, true);
  assert.equal(result.reason, 'not-loading');
});

test('post-opening drain is optional so existing loading mocks without it still pass', async () => {
  const state = {
    mode: 'loading',
    render: {
      pipelinePrecompileReady: Promise.resolve(),
      captureOpeningSubmissionPlan: () => ({
        complete: true,
        firstPlayablePipelineSet: { complete: true },
      }),
      drainOpeningSubmissionPlan: async () => {},
    },
  };
  assert.equal(await waitForCurrentRenderPipelines(state, 1000), true);
});

test('standard materials pick up the live PMREM so compile and first bloom share the env key', () => {
  const envMap = { isTexture: true, mapping: 306 };
  const painted = { isMeshStandardMaterial: true, envMap: null, needsUpdate: false };
  const shader = { isShaderMaterial: true, envMap: null, needsUpdate: false };
  const already = { isMeshStandardMaterial: true, envMap, needsUpdate: false };
  const scene = {
    material: painted,
    traverse(fn) {
      fn({ material: [painted, shader] });
      fn({ material: already });
    },
  };
  assert.equal(bindEnvironmentToStandardMaterials(scene, envMap), 1);
  assert.equal(painted.envMap, envMap);
  assert.equal(painted.needsUpdate, true);
  assert.equal(shader.envMap, null);
  assert.equal(already.needsUpdate, false);
});

test('first-flight effect roots are the live plume, plasma, combat pools, and 47-A spindle', () => {
  const scene = {
    traverse(fn) {
      fn({ name: 'plume-system:family_industrial_main_plume', userData: { continuousPlume: true } });
      fn({ name: 'rcs-system:hitch_kestrel_rcs_impulse', userData: {} });
      fn({ name: 'sf-liquid-plasma-root', userData: {} });
      fn({ name: 'sf-retro-volume-root', userData: {} });
      fn({ name: 'sf-retro-jets-root', userData: {} });
      fn({ name: 'SF_RibbonTrail', userData: {} });
      fn({ name: 'Evidence_Spindle_47A', userData: {} });
      fn({ name: 'SF_VFX_ParticleShardStreaks', userData: {} });
      fn({ name: 'SF_TrailStreakInstances', userData: {} });
      fn({ name: 'SF_VFX_glow_sprite_instances', userData: {} });
      fn({ name: 'ShipNavLight_Pool', userData: { shipAuxPool: 'navLight' } });
      fn({ name: 'SF_WeaponEnergyBolts', userData: {} });
      fn({ name: 'SF_ArcadeBladePool', userData: {} });
      fn({ name: 'sf-combat-beam-core-pool', userData: {} });
      fn({ name: 'SF_QuarksBatchedRenderer', userData: {} });
      fn({ name: 'SF_FieldPipInstances', userData: {} });
      fn({ name: 'SF_ActionAnswers', userData: {} });
      fn({ name: 'sf-energy-massline', userData: {} });
      fn({ name: 'sf-massline-swing-trace', userData: {} });
      fn({ name: 'sf-massline-latch-rim', userData: {} });
      fn({ name: 'sf-massline-chain-readout', userData: {} });
      fn({ name: 'SF_Precompile_Hitch_Main_Plume', userData: { precompileStaging: true } });
      fn({ name: 'SF_Precompile_TrailStreak', userData: { precompileStaging: true } });
      fn({ name: 'SF_Precompile_WeaponEnergyBolts', userData: { precompileStaging: true } });
    },
  };
  const roots = collectFirstFlightEffectRoots(scene);
  assert.deepEqual(roots.map((root) => root.name), [
    'plume-system:family_industrial_main_plume',
    'rcs-system:hitch_kestrel_rcs_impulse',
    'sf-liquid-plasma-root',
    'sf-retro-volume-root',
    'sf-retro-jets-root',
    'SF_RibbonTrail',
    'Evidence_Spindle_47A',
    'SF_VFX_ParticleShardStreaks',
    'SF_TrailStreakInstances',
    'SF_VFX_glow_sprite_instances',
    'ShipNavLight_Pool',
    'SF_WeaponEnergyBolts',
    'SF_ArcadeBladePool',
    'sf-combat-beam-core-pool',
    'SF_QuarksBatchedRenderer',
    'SF_FieldPipInstances',
    'SF_ActionAnswers',
    'sf-energy-massline',
    'sf-massline-swing-trace',
    'sf-massline-latch-rim',
    'sf-massline-chain-readout',
  ]);
});

test('first-flight layer drawables include count-0 and drawRange-0 meshes', () => {
  const hiddenStrip = {
    name: 'snake',
    isMesh: true,
    geometry: { drawRange: { start: 0, count: 0 } },
  };
  const emptyPlume = {
    name: 'plume-layer:core',
    isInstancedMesh: true,
    count: 0,
    geometry: { uuid: 'high' },
  };
  const root = {
    name: 'sf-liquid-plasma-root',
    traverse(fn) {
      fn(this);
      fn(hiddenStrip);
      fn(emptyPlume);
    },
  };
  assert.deepEqual(
    collectFirstFlightLayerDrawables([root]).map((object) => object.name),
    ['snake', 'plume-layer:core'],
  );
});

test('GPU-stage loading builds the on-table 47-A spindle, not the far wreck', () => {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 } };
  const spindle = {
    id: 2, type: 'payload', alive: true, pos: { x: 92, z: 0 },
    data: { scenarioActorId: 'evidence_spindle_47a', assetRef: 'asset.slice.47a_spindle' },
  };
  const nearbyWreck = {
    // Beyond the opening runway: a packaged wreck within the table + prefetch radius is part of the initial
    // authored composition and is relevant on purpose.
    id: 3, type: 'wreck', alive: true, pos: { x: 3400, z: 2200 },
    data: { assetRef: 'asset.slice.bourse_carrier_wreck' },
  };
  const loading = {
    mode: 'loading',
    playerId: 1,
    entities: new Map([[1, player], [2, spindle], [3, nearbyWreck]]),
    camera: { zoom: 144 },
    render: {},
  };
  // Today's rule (VISIBLE-1, renderer.js entityInsideNearSolidDeadlineBand): a collision body inside
  // the 600 WU contact band of the player is relevant in every mode, loading included, because the
  // player can hit it. The on-table spindle collides, so it is relevant before and after GPU admission.
  assert.equal(isInitialAuthoredCompositionEntity(spindle, loading), false,
    'the on-table spindle still stays out of the opening composition; its dedicated cook lane builds it');
  assert.equal(isEntityRenderRelevant(spindle, loading), true,
    'a solid inside the contact band is relevant even while loading');
  assert.equal(isEntityRenderRelevant(nearbyWreck, loading), false);
  // Without the contact-solid rule (a non-colliding spindle), the original gate still holds: the
  // cook lane admits it only once live-sector GPU admission opens.
  const ghostSpindle = { ...spindle, collides: false };
  loading.entities.set(2, ghostSpindle);
  assert.equal(isEntityRenderRelevant(ghostSpindle, loading), false);
  loading.render.liveSectorGpuAdmission = true;
  assert.equal(isEntityRenderRelevant(ghostSpindle, loading), true);
  assert.equal(isEntityRenderRelevant(spindle, loading), true);
  assert.equal(isEntityRenderRelevant(nearbyWreck, loading), false);
});

test('uncompiled ordinary roots are held; protected roots still submit', () => {
  assert.equal(shouldSubmitEntityMesh({ pipelinesPending: true }), false);
  assert.equal(shouldSubmitEntityMesh({ isPlayer: true, pipelinesPending: true }), true);
});

test('GPU residency recooks the live scene with a real present after maps land', async () => {
  const timeline = [];
  const state = {
    mode: 'loading',
    render: {
      prepareOpeningGpuResources: async () => {
        timeline.push('gpu');
        return { skipped: false };
      },
      cookLiveSceneGpu: async (options) => {
        timeline.push(['present-cook', options.present, options.skipBuffers]);
        return { skipped: false, liveScene: true, present: { skipped: false } };
      },
    },
  };
  assert.equal(await waitForOpeningGpuResources(state, 1000), true);
  assert.deepEqual(timeline, ['gpu', ['present-cook', true, true]]);
  assert.equal(typeof state.render.liveScenePresentReady?.then, 'function');
});

test('pipeline warmup does not whole-scene 1x1 when prepareLiveSectorBeforeFlight will cook', async () => {
  const cooked = [];
  const state = {
    mode: 'loading',
    render: {
      pipelinePrecompileReady: Promise.resolve(),
      captureOpeningSubmissionPlan: () => ({
        complete: true,
        firstPlayablePipelineSet: { complete: true },
      }),
      drainOpeningSubmissionPlan: async () => {},
      prepareLiveSectorBeforeFlight: async () => ({ skipped: false }),
      cookLiveSceneGpu: async () => {
        cooked.push('warmup-whole-scene');
        return { skipped: false, liveScene: true };
      },
    },
  };
  assert.equal(await waitForCurrentRenderPipelines(state, 1000), true);
  assert.deepEqual(cooked, []);
});

test('GPU residency prefers a live-sector upgrade drain before the present cook', async () => {
  const timeline = [];
  const state = {
    mode: 'loading',
    render: {
      prepareOpeningGpuResources: async () => {
        timeline.push('gpu');
        return { skipped: false };
      },
      prepareLiveSectorBeforeFlight: async () => {
        timeline.push('live-sector');
        return { skipped: false };
      },
    },
  };
  assert.equal(await waitForOpeningGpuResources(state, 1000), true);
  assert.deepEqual(timeline, ['gpu', 'live-sector']);
});

test('GPU residency still cooks the live sector when opening prepare times out', async () => {
  const timeline = [];
  const state = {
    mode: 'loading',
    render: {
      prepareOpeningGpuResources: () => new Promise(() => {
        timeline.push('gpu-hang');
      }),
      prepareLiveSectorBeforeFlight: async () => {
        timeline.push('live-sector');
        return { skipped: false };
      },
    },
  };
  assert.equal(await waitForOpeningGpuResources(state, 20), false);
  assert.equal(state.render.requiredPackageAdmission.status, 'pending');
  assert.equal(state.render.requiredPackageAdmission.ready, false);
  assert.notEqual(state.render.requiredPackageAdmission.status, 'rejected');
  assert.ok(timeline.includes('live-sector'));
});

test('same-sector F9 recook skips the opening GPU 1x1 and still cooks the live sector', async () => {
  const timeline = [];
  const state = {
    mode: 'loading',
    world: { currentSectorId: 'sector_helios_prime' },
    render: {
      admissionRunGeneration: 4,
      requiredPackageAdmission: {
        status: 'accepted',
        ready: true,
        packageId: 'ship_kestrel',
        reason: '',
        generation: 4,
      },
      sessionLiveSectorCookedId: 'sector_helios_prime',
      prepareOpeningGpuResources: async () => {
        timeline.push('gpu');
        return { skipped: false };
      },
      prepareLiveSectorBeforeFlight: async () => {
        timeline.push('live-sector');
        return { skipped: false };
      },
    },
  };
  assert.equal(await waitForOpeningGpuResources(state, 1000), true);
  assert.deepEqual(timeline, ['live-sector']);
});

test('admission queues compiles during loading and retries the starting sector after the exact plan', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const readiness = await readFile(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');
  const parts = await readFile(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
  assert.match(renderer, /state\.mode === 'loading'[\s\S]{0,700}?opening-submission-plan-owns-first-picture/,
    'loading still bypasses the broad authored-root watermark');
  assert.match(renderer, /if \(subject\) void admitSubjectPipelines\(subject/);
  assert.match(renderer, /_pendingPostOpeningSector/);
  assert.match(renderer, /preparePostOpeningPipelines/);
  assert.match(renderer, /live-scene-cook-owns-next-sector/);
  assert.match(renderer, /cookLiveSceneGpu/);
  assert.match(renderer, /revealSubjectForCompile/);
  assert.match(renderer, /per-subject-touch/);
  assert.match(renderer, /prepareLiveSectorBeforeFlight/);
  assert.match(renderer, /waitForOpeningCompositionSettled/);
  assert.match(renderer, /warmupLiveFlightEffects/);
  assert.doesNotMatch(renderer, /openingSubmissionValidation\?\.ok !== false/);
  assert.match(renderer, /hold-deferred-through-first-flight/);
  assert.match(renderer, /deferAutoFlush: \(\) => shouldDeferPipelineAutoFlush\(/,
    'the broad admission tail stays deferred while the veil holds the first-control window');
  assert.doesNotMatch(renderer, /admissions flush now, so their per-object admission draws land under the veil/);
  assert.match(renderer, /holdFirstFlightStreaming/);
  assert.match(renderer, /holdAuthoredUpgradeQueueForFirstFlight/);
  assert.match(renderer, /resumeAuthoredUpgradeQueueForLoadingHulls/);
  assert.match(renderer, /session-recook-hold-leftover-fx/);
  assert.match(renderer, /held-first-flight/);
  assert.match(renderer, /prepareLiveSectorAfterJump/);
  assert.match(renderer, /sectorShellAdmission/);
  assert.match(renderer, /firstFlightResidencyHoldUntil/);
  assert.match(renderer, /collectFirstFlightEffectRoots/);
  assert.match(renderer, /collectVfxGpuResidencyRoots/);
  assert.match(renderer, /Count-0 combat pools|first and leave count-0 combat pools/);
  assert.match(renderer, /bindEnvironmentToStandardMaterials/);
  assert.match(renderer, /enqueueMissingMeshBuilds/);
  assert.match(renderer, /releaseOpeningGraphPublication/);
  assert.match(renderer, /collectPreparedAuthoredCompileRoots/);
  assert.match(renderer, /Do not touchSubjectOnExactTarget\(scene\)/);
  assert.match(renderer, /framebuffer\/texture feedback loop/);
  assert.match(parts, /requestOpeningCompositionUpgrades/);
  assert.match(parts, /waitForOpeningCompositionSettled/);
  assert.match(parts, /compiling !== true/);
  assert.match(parts, /holdAuthoredUpgradeQueueForFirstFlight/);
  assert.match(parts, /pumpAuthoredUpgradeQueue/);
  assert.match(parts, /collectPreparedAuthoredCompileRoots/);
  assert.match(parts, /collectFirstFlightCookEntities/);
  assert.match(renderer, /pumpAuthoredUpgradeQueue/);
  assert.match(renderer, /liveSectorGpuAdmission/);
  assert.match(renderer, /isFirstFlightCookEntity/);
  assert.match(renderer, /collectFirstFlightCookEntities/);
  assert.match(renderer, /first-flight-cook/);
  assert.match(renderer, /firstFlightBufferRoots/);
  assert.match(renderer, /for \(const root of firstFlightRoots\) addFirstFlightBufferRoot/);
  assert.match(renderer, /1x1 of firstFlightRoots on F9 TDR'd Intel/);
  assert.match(renderer, /session-recook-skip-bloom-touch/);
  assert.match(renderer, /holdFirstFlightShadow/);
  assert.match(renderer, /collectFirstFlightLayerDrawables/);
  assert.match(renderer, /Nearby opening ships first-drew mule\/wasp LOD0/);
  assert.match(renderer, /collectVfxGpuResidencyRoots\(\)/);
  assert.match(renderer, /Include count-0 and drawRange-0 effect layers/,
    'the opening cook still walks the count-0 and drawRange-0 effect layers (comment reworded from "effect drawables")');
  assert.match(renderer, /restLiveFlightEffectsAfterCook/);
  const bloom = await readFile(new URL('../src/render/bloom.js', import.meta.url), 'utf8');
  assert.match(bloom, /unstampedVisible/);
  assert.match(bloom, /spacefaceGpuResident/);
  assert.doesNotMatch(renderer, /SF_LiveSectorShadowDepthAdmission/);
  // (/compileAsteroid/ pinned a local variable removed 2026-10-02 (834c18df0b); the asteroid pool wiring is
  // asserted by the identifiers that follow.)
  assert.match(renderer, /asteroidInstancePool/);
  assert.match(renderer, /liveSectorGpuAdmission/);
  assert.match(renderer, /FIRST_FLIGHT_ROCK_COOK_CAP/);
  assert.match(renderer, /geometryPending/);
  assert.match(renderer, /spacefaceGeometryResident/);
  assert.doesNotMatch(renderer, /gpu-residency-already-prepared/);
  assert.doesNotMatch(renderer, /includeGlobalPipelines:\s*true/);
  assert.doesNotMatch(renderer, /precompilePipelines\(/);
  // markSubjectPipelinesPending latches strict-true admission and counts co-held roots before
  // releasing the latch (accab5a30: residency waits for upload settle, not just compile).
  assert.match(renderer, /markSubjectPipelinesPending[\s\S]{0,300}?pending === true[\s\S]{0,200}?data\.pipelinesPending = true/);
  assert.match(readiness, /preparePostOpeningPipelines/);
  assert.match(readiness, /liveScenePresentReady/);
  assert.match(readiness, /prepareLiveSectorBeforeFlight/);
  assert.match(readiness, /typeof render.prepareLiveSectorBeforeFlight !== 'function'/);
  assert.match(readiness, /Same-sector F9 recook skips the opening 1x1/);
  assert.match(readiness, /Recapturing first-picture compiled 37 extra programs/);
  assert.match(renderer, /session-recook-keep-gpu/);
  assert.match(renderer, /reattachResidentGpuMeshes/);
  assert.match(renderer, /restored hulls showed status missing/);
  assert.doesNotMatch(renderer, /session-recook-opening-buffers/);
  assert.match(renderer, /session-recook-visuals-already-ready/);
  assert.match(renderer, /hulls-only-hold-leftover-fx/);
  assert.doesNotMatch(renderer, /deferredStartupPrecompile|backgroundPipelinePrecompileReady/);
  assert.doesNotMatch(renderer, /scheduleUpgradeFrame/,
    'must not relitigate upgrade-frame scheduling');
});

test('individual exact-target touches reuse only the current cook drawable census on both routes', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const scene = {}, otherScene = {}, census = { scene, generation: 7, drawables: [] };
  assert.strictEqual(resolveTouchDrawableSession(census, scene, 7), census);
  assert.equal(resolveTouchDrawableSession(census, otherScene, 7), null);
  assert.equal(resolveTouchDrawableSession(census, scene, 8), null);
  assert.equal(resolveTouchDrawableSession(null, scene, 7), null);
  assert.match(renderer, /_touchPostRoute\(this\._selectPostRoute\(\), subject, cam\.obj, scene, \{ drawableSession, \.\.\.programOptions \}\)/,
    'the exact touch passes the current cook drawable census plus the caller program options');
  assert.match(renderer, /const restore = revealSubjectWithAncestors\(subject\);[\s\S]{0,140}touchExactTargetSubject\(subject\)/,
    'the owner reveal/submit cancellation envelope remains in place');
  assert.match(renderer, /typeof isActive === 'function' && !isActive\(subject\)\)\) throw ownerInactiveTouchError\(\)/,
    'the exact touch still checks the source owner before drawing');
});

test('exact-target touch restores the cached-session visibility state after a draw failure', () => {
  const scene = new THREE.Scene();
  const subject = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const sibling = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(subject, sibling);
  const drawableSession = { scene, generation: 7, drawables: [subject, sibling] };
  const failure = new Error('injected-touch-failure');
  const renderer = {
    autoClear: true,
    getRenderTarget: () => null,
    setRenderTarget() {},
    render() {
      assert.equal(sibling.visible, false, 'the cached census hides non-subject drawables for the touch');
      throw failure;
    },
  };
  try {
    assert.throws(
      () => touchSubjectOnExactTarget(renderer, null, subject, {}, scene, { drawableSession }),
      (error) => error === failure,
    );
    assert.equal(subject.visible, true);
    assert.equal(sibling.visible, true, 'the per-call census hide restores after a throwing draw');
    assert.equal(subject.frustumCulled, true);
    assert.equal(sibling.frustumCulled, true);
    assert.equal(renderer.autoClear, true);
  } finally {
    subject.geometry.dispose();
    sibling.geometry.dispose();
    subject.material.dispose();
    sibling.material.dispose();
  }
});

test('grouped opening touches use the renderer’s live filter even with a cached census', () => {
  const scene = new THREE.Scene();
  const selected = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const other = new THREE.Mesh(selected.geometry, selected.material);
  const latePeer = new THREE.Mesh(selected.geometry, selected.material);
  scene.add(selected, other);
  const drawableSession = { scene, drawables: [selected, other] };
  scene.add(latePeer);
  const camera = new THREE.PerspectiveCamera();
  let nativeCalls = 0;
  const renderer = {
    autoClear: true,
    getRenderTarget: () => null,
    setRenderTarget() {},
    canFilterExactTargetDrawables: (world, eye) => world === scene && eye === camera,
    render() { assert.fail('the cached whole-scene visibility path is unnecessary'); },
    renderExactTargetDrawables(world, eye, keep, admission) {
      nativeCalls++;
      assert.equal(admission, true);
      assert.equal(world, scene);
      assert.equal(eye, camera);
      assert.ok(keep.has(selected));
      assert.ok(!keep.has(other));
      assert.ok(!keep.has(latePeer), 'a late arrival cannot leak from a stale census into the draw');
      assert.equal(other.visible, true, 'native filtering does not mutate sibling visibility');
    },
  };
  try {
    const report = touchSubjectOnExactTarget(renderer, null, [selected], camera, scene, { drawableSession });
    assert.equal(nativeCalls, 1);
    assert.equal(report.drawn, 1);
    assert.ok(!report.incomplete);
  } finally {
    selected.geometry.dispose();
    selected.material.dispose();
  }
});
