import * as THREE from 'three';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';
import { FOUNDRY_LIGHT, resolveLookLighting } from '../../data/lookMoods.js';
import { loadModelTruthCensus } from '../../data/modelTruth.js';
import { SECTORS } from '../../data/sectors.js';
import { resolveSectorVisualProfile } from '../../data/sectorVisualProfiles.js';
import { createFoundrySet } from '../arenaSets/foundrySet.js';
import { disposeAuthoredAssetRuntime } from '../assetLoader.js';
import { beginLookMood, foundryLookProfile } from '../look.js';
import { RETRY_WORLD_DRAW } from '../post/spaceRenderGraph.js';
import { createSpaceBackground } from '../spaceBackground.js';
import { createPictureAuthoredActors } from './pictureAuthoredActors.js';
import { createPictureChaseCamera } from './pictureChaseCamera.js';
import { preparePictureFoundryEnvironment } from './pictureFoundryEnvironment.js';
import { createPictureGpuAdmission } from './pictureGpuAdmission.js';
import { loadPictureImageTexture } from './pictureImageTexture.js';
import { createPictureMassline } from './pictureMassline.js';
import { PICTURE_ASSETS_PENDING } from './pictureSubmission.js';
import { createPictureSkyAdapters } from './pictureSkyAdapters.js';
import { createPictureWeapons } from './pictureWeapons.js';

const WORLD_ORIGIN = Object.freeze({ x: 0, z: 0 });
const ROOM_PLATES = 15;
const SKY_UPLOAD_STEP_BUDGET_MS = 4000;
const SKY_UPLOAD_POLL_MS = 16;

export function observeFoundryDeck(foundation, root, scene, camera, renderer, graph, readSequence) {
  const { geometry, material } = foundation;
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const positionVersion = position?.version;
  const indexVersion = index?.version;
  const mask = foundation.layers.mask;
  const bounds = position ? new THREE.Box3().setFromBufferAttribute(position) : null;
  const worldBounds = new THREE.Box3();
  const clip = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const finiteBounds = box => box && !box.isEmpty()
    && [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z].every(Number.isFinite);
  const validShape = position?.count >= 3 && (!index || index.count >= 3)
    && finiteBounds(bounds) && bounds.min.x < bounds.max.x
    && bounds.min.y < bounds.max.y;
  let submitted = null;
  let before = NaN;
  const { onBeforeRender, onAfterRender } = foundation;
  function inColor(drawRenderer, drawScene, drawCamera, drawGeometry, drawMaterial) {
    return drawRenderer === renderer && drawScene === scene && drawCamera === camera
      && drawGeometry === geometry && drawMaterial === material && material.colorWrite === true
      && !scene.overrideMaterial && !renderer.__sfExactTargetTouch
      && renderer.getRenderTarget() === graph.sceneTarget;
  }
  foundation.onBeforeRender = function (...args) {
    onBeforeRender.apply(this, args);
    before = inColor(...args) ? renderer.info.render.calls : NaN;
  };
  foundation.onAfterRender = function (...args) {
    onAfterRender.apply(this, args);
    if (inColor(...args) && renderer.info.render.calls > before) submitted = readSequence();
    before = NaN;
  };
  return {
    get submitted() { return submitted; },
    reset() { submitted = null; before = NaN; },
    failure(sequence) {
      let attached = false;
      let visible = true;
      if (foundation.parent === root) {
        for (let current = foundation; current; current = current.parent) {
          if (!current.visible) visible = false;
          if (current === scene) {
            attached = true;
            break;
          }
        }
      }
      const layerCompatible = foundation.layers.mask === mask && camera.layers.test(foundation.layers);
      const materialCompatible = foundation.material === material && material.visible === true
        && material.colorWrite === true && material.depthWrite === true;
      const validGeometry = validShape && foundation.geometry === geometry && position === geometry.getAttribute('position')
        && position.version === positionVersion && index === geometry.index && index?.version === indexVersion
        && geometry.drawRange.start === 0 && geometry.drawRange.count === Infinity;
      const eligible = attached && visible && layerCompatible && materialCompatible && validGeometry;
      if (eligible && submitted === sequence) return null;
      let intersectsFrustum = null;
      if (validGeometry && clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements.every(Number.isFinite)
          && foundation.matrixWorld.elements.every(Number.isFinite)
          && finiteBounds(worldBounds.copy(bounds).applyMatrix4(foundation.matrixWorld))) {
        frustum.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
        intersectsFrustum = frustum.intersectsBox(worldBounds);
      }
      if (eligible && foundation.frustumCulled === true && intersectsFrustum === false) return null;
      const eye = camera.matrixWorld.elements;
      return { submitted, attached, visible, layerCompatible, materialCompatible, validGeometry, intersectsFrustum,
        frustumCulled: foundation.frustumCulled, eye: [eye[12], eye[13], eye[14]] };
    },
  };
}

export function confirmFoundryWorldDraw({ isCurrent, confirmBatch, requiredFailure, hasActiveBatch, retryDirect }) {
  if (!isCurrent()) return false;
  const failure = confirmBatch() ? requiredFailure() : { kind: 'batch-coverage' };
  if (!isCurrent()) return false;
  if (!failure) return true;
  if (!hasActiveBatch()) return false;
  retryDirect(failure);
  return RETRY_WORLD_DRAW;
}

// The app may stage this scene without exposing its surface. Ordinary-route admission
// also needs action effects and resolved camera intent from that route.
export function createFoundryStreamWitness(lives, report) {
  if (!Array.isArray(lives) || lives.length < 1 || lives.length > 7) return null;
  if (lives.some(life => !Number.isSafeInteger(life?.id) || life.id < 1
      || !Number.isSafeInteger(life.generation) || life.generation < 1)) return null;
  const watched = lives.map(({ id, generation }) => ({ id, generation, observed: new Set() }));
  return (snapshot, presentationSequence, phase, diagnoseLife) => {
    const { observation, actors } = snapshot ?? {};
    if (!observation || !actors?.byId) return;
    for (const life of watched) {
      if (life.observed.has('drawn')) continue;
      const { id, generation } = life;
      const actor = actors.byId.get(id);
      if (actor?.occupantGeneration !== generation) continue;
      const diagnostic = phase === 'selected'
        ? { disposition: 'selected', eligibility: 'unknown', reason: 'packet-membership' }
        : diagnoseLife?.(actor, phase) ?? { disposition: 'unknown', eligibility: 'unknown', reason: 'no-life-proof' };
      const key = diagnostic.disposition === 'drawn'
        ? 'drawn' : `${diagnostic.disposition}:${diagnostic.eligibility}`;
      if (life.observed.has(key)) continue;
      life.observed.add(key);
      report({ stage: 'picture', id, generation, birthTick: actor.birthTick, ...diagnostic,
        epoch: observation.epoch, coverageTick: observation.coverageTick,
        packetSequence: observation.sequence, presentationSequence });
    }
  };
}

export async function preparePictureScene({ renderer, graph, data, signal, postObservation }) {
  const { admissionGeneration, lifecycleGeneration, settings, shadows, background, modelTruthCensusUrl } = data;
  if (!Number.isSafeInteger(admissionGeneration) || !Number.isSafeInteger(lifecycleGeneration)
      || !Number.isInteger(background) || typeof shadows !== 'boolean' || typeof modelTruthCensusUrl !== 'string') return null;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(background);
  const size = renderer.getSize(new THREE.Vector2());
  const chase = createPictureChaseCamera({ viewport: { width: size.x, height: size.y }, settings, frameOrigin: WORLD_ORIGIN });
  const { camera } = chase;
  beginLookMood('foundry', 0);
  const look = resolveLookLighting(foundryLookProfile({}));
  const ambient = new THREE.AmbientLight(look.ambientColor, look.ambient);
  const key = new THREE.DirectionalLight(look.keyColor, look.key);
  const rim = new THREE.DirectionalLight(look.rimColor, look.rim);
  const fill = new THREE.DirectionalLight(look.fillColor, look.fill);
  const { keyOffset, shadowExtent, shadowFar } = FOUNDRY_LIGHT;
  key.castShadow = shadows;
  key.shadow.camera.left = key.shadow.camera.bottom = -shadowExtent;
  key.shadow.camera.right = key.shadow.camera.top = shadowExtent;
  key.shadow.camera.far = shadowFar;
  key.shadow.camera.updateProjectionMatrix();
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  scene.add(ambient, key, key.target, rim, fill);
  const set = createFoundrySet(scene, {
    renderer, requireAuthoredProps: true, shadows, signal,
    loadDeckTexture: path => loadPictureImageTexture(runtimeAssetUrl(path, import.meta.url), signal),
  });
  let actors;
  let admission;
  let weapons;
  let line;
  let environment;
  let sky;
  let skyState;
  let skySector;
  let openingSkyStatus = 'pending';
  let skyUploadTimer;
  let lastPresentAt;
  const environmentLoad = new AbortController();
  let disposed = false;
  let selected = 0;
  let weaponObservationSequence = 0;
  let lastTick = null;
  let currentWave = 0;
  let lineLayers = 0;
  let expectLine = false;
  let deckProof;
  let confirmedWorld = null;
  let selectedShot = null;
  let streamWitnessSnapshot = null;
  let selectedTick = 0;
  let rigidCoverageStarted = false;
  let rigidCoverageEnded = false;
  const banks = [];
  const bankIds = new Set();
  const observeFailures = data.observe === true || data.observeFailure === true;
  const report = observeFailures && postObservation ? postObservation : () => {};
  const streamWitness = createFoundryStreamWitness(data.foundryStreamWitnessLives, details => {
    postObservation?.('foundry-stream-witness', details);
  });

  function requiredWorldFailure(sequence, retainWeaponProof = false) {
    const sequenceMatches = selected === sequence;
    const deckFailure = deckProof.failure(sequence);
    const deckSatisfied = deckFailure == null;
    const deckSubmitted = deckProof.submitted === sequence;
    const lineSubmitted = lineLayers === (expectLine ? 7 : 0);
    const actorsSubmitted = sequenceMatches && deckSatisfied && lineSubmitted && actors.confirm();
    const geometrySubmitted = actorsSubmitted;
    const weaponsSubmitted = weapons.confirmColorDraw({
      retainForRetry: retainWeaponProof, observationSequence: weaponObservationSequence,
    });
    if (!geometrySubmitted || !weaponsSubmitted) {
      report('roster-color-missing', { sequence, submittedDeck: deckProof.submitted, lineLayers, expectLine,
        geometrySubmitted, weaponsSubmitted, failure: weapons.lastFailure,
        sequenceMatches, deckSatisfied, deckSubmitted, lineSubmitted, actorsSubmitted,
        ...(deckFailure ? { deckFailure } : null) });
      return {
        kind: !sequenceMatches ? 'sequence' : !deckSatisfied ? 'deck' : !lineSubmitted ? 'line'
          : !actorsSubmitted ? 'actors' : 'weapons',
        sequenceMatches, deckSatisfied, deckSubmitted, lineSubmitted, actorsSubmitted, weaponsSubmitted,
        ...(deckFailure ? { deckFailure } : null),
        ...(weaponsSubmitted ? null : { weaponFailure: { ...weapons.lastFailure } }),
      };
    }
    return null;
  }

  function retryDirect(failure) {
    actors.rollbackRigidBatch();
    // Only draws from the retried world may satisfy this frame's submission receipt.
    deckProof.reset();
    lineLayers = 0;
    weapons.retryColorDraw();
    if (key.castShadow) {
      renderer.shadowMap.needsUpdate = true;
      key.shadow.needsUpdate = true;
    }
    const retry = { attempt: 1, sequence: selected, tick: selectedTick, failure };
    report('roster-rigid-batch-direct-retry', retry);
    if (data.traceTimeline === true) performance.mark(`sf.picture.rigidBatchDirectRetry:${JSON.stringify(retry)}`);
  }

  function confirmWorld() {
    const batched = actors.hasActiveRigidBatch();
    const result = confirmFoundryWorldDraw({
      isCurrent: () => !disposed && !signal.aborted && !renderer.getContext().isContextLost(),
      confirmBatch: actors.confirmRigidBatch,
      requiredFailure: () => requiredWorldFailure(selected, batched),
      hasActiveBatch: actors.hasActiveRigidBatch,
      retryDirect,
    });
    if (result === true) {
      if (batched && !weapons.confirmColorDraw({ observationSequence: weaponObservationSequence })) return false;
      confirmedWorld = selected;
    }
    return result;
  }

  function prepareOpeningSky() {
    clearTimeout(skyUploadTimer);
    openingSkyStatus = 'pending';
    skyState.mode = 'loading';
    const started = performance.now();
    const lanes = [sky.deepSkyPlates, sky.deepSkyBases];
    function finish(status) {
      openingSkyStatus = status;
      skyState.mode = 'flight';
      report('roster-sky-ready', {
        status, sector: skySector, elapsedMs: Math.round(performance.now() - started),
        plate: sky.deepSkyPlates?.readyId ?? null, base: sky.deepSkyBases?.readyId ?? null,
      });
    }
    function step() {
      if (disposed || signal.aborted) return;
      const gl = renderer.getContext();
      if (gl.isContextLost()) return finish('failed');
      if (performance.now() - started >= SKY_UPLOAD_STEP_BUDGET_MS) return finish('timeout');
      try {
        const status = sky.completeOpeningSky();
        if (status !== 'pending') return finish(status);
        const lane = lanes.find(lane => lane?.transitioning);
        if (lane?.pump({ beforeFlight: true })) gl.flush();
      } catch {
        return finish('failed');
      }
      // Give texture decoding, GL work and incoming worker messages a turn before the
      // next lane or retry. This surface can still be hidden, with no worker rAF pacing.
      skyUploadTimer = setTimeout(step, SKY_UPLOAD_POLL_MS);
    }
    if (lanes.some(lane => lane?.transitioning)) skyUploadTimer = setTimeout(step, SKY_UPLOAD_POLL_MS);
    else step();
  }

  function enterSky(plan) {
    if (!plan) return false;
    if (skySector === plan.sectorId && skyState?.meta.seed === plan.seed) return true;
    const sector = SECTORS.find(row => row.id === plan.sectorId);
    if (!sector) return false;
    if (!sky) {
      skyState = { meta: { seed: plan.seed }, settings, mode: 'flight',
        run: { kind: 'survival', arenaId: plan.arenaId },
        render: { gpu: { tier: data.gpuTier || 'integrated' } } };
      sky = createSpaceBackground(scene, skyState, { renderer, camera, ...createPictureSkyAdapters(signal) });
    } else {
      skyState.meta.seed = plan.seed;
      skyState.run.arenaId = plan.arenaId;
    }
    sky.onSectorEnter(sector, foundryLookProfile(resolveSectorVisualProfile(sector)));
    skySector = sector.id;
    return true;
  }

  function installBanks(snapshot) {
    banks.length = 0;
    let wave = 0;
    bankIds.clear();
    for (const actor of snapshot.actors.entities) {
      if (actor.data.roomKind !== 'plate') continue;
      wave ||= actor.data.roomWave;
      if (actor.data.roomWave !== wave || bankIds.has(actor.data.roomToyId)) return false;
      bankIds.add(actor.data.roomToyId);
      banks.push(actor);
    }
    if (!wave || banks.length !== ROOM_PLATES) return false;
    if (wave === currentWave) return true;
    if (!set.installBanks(banks, wave)) return false;
    currentWave = wave;
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', dispose);
    clearTimeout(skyUploadTimer);
    environmentLoad.abort();
    try {
      actors?.dispose();
      weapons?.dispose();
      line?.dispose();
    } finally {
      try {
        try { sky?.dispose(); }
        finally { set.dispose(); }
      }
      finally {
        try { environment?.dispose(); }
        finally {
          key.dispose();
          disposeAuthoredAssetRuntime(renderer);
        }
      }
    }
  }

  signal.addEventListener('abort', dispose, { once: true });
  try {
    signal.throwIfAborted();
    await Promise.all([
      set.ready,
      loadModelTruthCensus(modelTruthCensusUrl),
      preparePictureFoundryEnvironment(renderer, scene, environmentLoad.signal).then(prepared => {
        if (disposed) prepared.dispose();
        else environment = prepared;
      }),
    ]);
    signal.throwIfAborted();
    if (observeFailures) {
      const gl = renderer.getContext();
      const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
      report('roster-environment-ready', { source: environment.source,
        buffer: [buffer.x, buffer.y],
        parallelShaderCompile: !!gl.getExtension('KHR_parallel_shader_compile'),
        renderer: rendererInfo ? gl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) });
    }
    const foundation = set.root.getObjectByName('Foundry deck foundation');
    if (!foundation?.isMesh) throw new Error('Foundry deck did not mount');
    deckProof = observeFoundryDeck(foundation, set.root, scene, camera, renderer, graph, () => selected);
    admission = createPictureGpuAdmission({ renderer, scene, camera, graph, signal, traceTimeline: data.traceTimeline === true,
      shadowLight: data.prepareShadowDepth === true ? key : null,
      prepareNormals: data.prepareNormals === true,
      onRejected: details => report('roster-asset-rejected', details),
    });
    actors = createPictureAuthoredActors({
      scene, camera, renderer, graph, signal, admissionGeneration, lifecycleGeneration, origin: WORLD_ORIGIN, settings,
      admission, traceTimeline: data.traceTimeline === true,
      onRejected: details => report('roster-asset-rejected', details),
      onRigidTrial: observeFailures || data.traceTimeline === true ? details => {
        report('roster-rigid-batch-trial', details);
        if (data.traceTimeline === true) performance.mark(`sf.picture.rigidBatchTrial:${JSON.stringify(details)}`);
      } : null,
      onStockDraw: data.observe === true ? details => report('roster-stock-color', { ...details, sequence: selected }) : null,
    });
    weapons = createPictureWeapons(scene, { settings, renderer, graph,
      actorRootFor: actor => actors.rootFor(actor.id, actor.occupantGeneration) });
    line = createPictureMassline(scene);
    for (const [index, mesh] of line.meshes.entries()) {
      mesh.onAfterRender = (_renderer, drawnScene, drawnCamera) => {
        if (drawnScene === scene && drawnCamera === camera && renderer.getRenderTarget() === graph.sceneTarget) {
          lineLayers |= 1 << index;
        }
      };
    }
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    scene, camera,
    supportsSubmittedLine: true,
    readCameraFrame: chase.readCameraFrame,
    async prepareActionPrograms(isActive, observePreparation) {
      // The live pools already own their materials. Compile their HDR programs without
      // submitting a draw or populating a projectile, beam, or tether life.
      for (const root of [...weapons.drawRoots, ...line.meshes]) {
        if (!isActive()) return;
        observePreparation?.('prepare-action-programs', root.name || root.material?.name);
        const receipt = await admission.compileObjectPipelines(root, { isActive, includeMaterialVariants: true });
        if (!isActive()) return;
        if (receipt.skipped) {
          throw new Error(`Action program admission failed (${root.material.name}: ${receipt.reason})`);
        }
      }
    },
    resize(viewport) {
      if (!chase.resize(viewport)) return false;
      size.set(viewport.width, viewport.height);
      return true;
    },
    prepareWaveLighting(plan) {
      // The sector sky contributes a directional light even at zero intensity.
      // Install it before compiling action programs for the flight light census.
      return enterSky(plan);
    },
    prepareWavePlan(plan) {
      // Start uploads and reserve composition after the action variants link.
      prepareOpeningSky();
      actors.prepareWavePlan(plan);
    },
    applySnapshot(snapshot, sequence, cameraControls) {
      selected = 0;
      deckProof.reset();
      selectedShot = null;
      streamWitnessSnapshot = null;
      if (!snapshot?.wavePlan) return PICTURE_ASSETS_PENDING;
      streamWitness?.(snapshot, sequence, 'selected');
      if (!snapshot?.observation || snapshot.actors?.handbackPoses?.size || !enterSky(snapshot.wavePlan) || !installBanks(snapshot)) {
        streamWitness?.(snapshot, sequence, 'room-rejected');
        if (observeFailures) {
          const handbacks = [];
          for (const actor of snapshot?.actors?.handbackPoses?.values() ?? []) {
            handbacks.push({ id: actor.id, generation: actor.occupantGeneration, birthTick: actor.birthTick,
              kind: actor.type, recipe: actor.visualRecipe?.key, radius: actor.radius });
            if (handbacks.length === 4) break;
          }
          report('roster-room-rejected', { sequence, handbacks });
        }
        return null;
      }
      if (openingSkyStatus === 'pending') {
        streamWitness?.(snapshot, sequence, 'sky-pending');
        return PICTURE_ASSETS_PENDING;
      }
      if (openingSkyStatus !== 'ready') return null;
      const actorsReady = actors.select(snapshot);
      if (lastTick == null) {
        const stockStatus = actors.openingStockStatus(snapshot.wavePlan);
        if (stockStatus === 'failed') {
          report('roster-opening-stock-rejected', { sequence, wave: snapshot.wavePlan.wave });
          return null;
        }
        if (stockStatus === 'pending' && (actorsReady || actors.waitingForAssets)) {
          streamWitness?.(snapshot, sequence, 'opening-stock-pending', actors.streamLifeDiagnostic);
          return PICTURE_ASSETS_PENDING;
        }
      }
      if (!actorsReady) {
        streamWitness?.(snapshot, sequence, 'roster-blocked', actors.streamLifeDiagnostic);
        if (!actors.waitingForAssets || lastTick != null) {
          if (observeFailures) report('roster-actor-pending-or-rejected', {
            sequence, coverageTick: snapshot.observation.coverageTick, packetSequence: snapshot.observation.sequence,
            waiting: actors.waitingForAssets, lives: actors.pendingLives(),
            ...(!actors.waitingForAssets ? { refusal: actors.lastRefusal } : null),
          });
        }
        return actors.waitingForAssets ? PICTURE_ASSETS_PENDING : null;
      }
      const tick = snapshot.observation.coverageTick;
      const dt = lastTick == null ? 0 : Math.max(0, (tick - lastTick) / 60);
      if (!chase.update(snapshot, { cameraControls })) {
        report('roster-camera-rejected', { sequence, tick });
        return null;
      }
      const player = snapshot.actors.byId.get(snapshot.observation.playerId);
      if (!actors.syncPools(player, shadowExtent)) {
        report('roster-pool-rejected', { sequence, tick });
        return null;
      }
      key.target.position.set(player.pos.x, 0, player.pos.z);
      key.position.set(player.pos.x + keyOffset.x, keyOffset.y, player.pos.z + keyOffset.z);
      rim.position.set(player.pos.x - keyOffset.x, 55, player.pos.z - keyOffset.z);
      fill.position.set(player.pos.x - keyOffset.z, 34, player.pos.z + keyOffset.x);
      if (weapons.apply(snapshot, { camera, viewportHeight: size.y, frameOrigin: WORLD_ORIGIN }) !== true) {
        if (observeFailures) report('roster-weapons-rejected', { sequence, tick, failure: weapons.lastFailure,
          shots: snapshot.projectiles.entities.slice(0, 6).map(({ id, ownerId, visualRecipe }) =>
            ({ id, ownerId, key: visualRecipe?.id, mode: visualRecipe?.flight?.mode })) });
        return null;
      }
      if (data.observe === true) {
        selectedShot = snapshot.projectiles.entities.find(shot => shot.ownerId === player.id
          && weapons.hasVisibleProjectile(shot.id, shot.occupantGeneration));
      }
      lineLayers = 0;
      const lineStatus = line.apply(snapshot);
      if (lineStatus === null) {
        report('roster-line-rejected', { sequence, tick });
        return null;
      }
      expectLine = lineStatus;
      set.frame(dt);
      sky.update(dt, tick / 60, camera.position);
      lastTick = tick;
      selectedTick = tick;
      selected = sequence;
      if (streamWitness) streamWitnessSnapshot = snapshot;
      weaponObservationSequence = snapshot.observation.sequence;
      confirmedWorld = null;
      const frame = { time: tick / 60 };
      if (actors.hasActiveRigidBatch?.()) {
        frame.confirmWorld = confirmWorld;
        frame.getWorldNormalScope = () => actors.hasActiveRigidBatch() ? actors.withWorldNormals : null;
        if (key.castShadow) frame.withWorldShadows = actors.withWorldShadows;
      }
      return frame;
    },
    confirmSubmission(sequence) {
      if (confirmedWorld !== sequence && requiredWorldFailure(sequence)) return false;
      streamWitness?.(streamWitnessSnapshot, sequence, 'confirmed', actors.streamLifeDiagnostic);
      if (observeFailures && !rigidCoverageEnded) {
        const coverage = actors.rigidBatchCoverage?.();
        const active = coverage != null && coverage.colorSlots > coverage.colorBatches;
        if (active !== rigidCoverageStarted) {
          rigidCoverageStarted = active;
          rigidCoverageEnded = !active;
          report('roster-rigid-batch-status', { active, sequence, tick: selectedTick, ...coverage });
        }
      }
      const presentedAt = performance.now();
      if (lastPresentAt !== undefined) skyState.render.lastPresentDtMs = presentedAt - lastPresentAt;
      lastPresentAt = presentedAt;
      if (selectedShot) {
        const { id, occupantGeneration, ownerId, worldEpoch } = selectedShot;
        report('roster-player-shot-color', { id, occupantGeneration, ownerId, worldEpoch, sequence, coverageTick: selectedTick });
      }
      actors.didSubmit();
      return true;
    },
    dispose,
  };
}
