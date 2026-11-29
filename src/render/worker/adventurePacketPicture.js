import * as THREE from 'three';
import { loadModelTruthCensus } from '../../data/modelTruth.js';
import { DEFAULT_QUALITY_PRESET } from '../adaptiveQuality.js';
import { disposeAuthoredAssetRuntime, trimIdleKtx2Workers } from '../assetLoader.js';
import { getAssetResidency } from '../assetResidency.js';
import { resolveAuthoredSectorPost, resolveEffectiveSectorPost } from '../bloom.js';
import { SHADOW_ORTHO_EXTENT } from '../shadowCasterPolicy.js';
import { createPictureAdventureEnvironment } from './pictureAdventureEnvironment.js';
import { createPictureAuthoredActors } from './pictureAuthoredActors.js';
import { createPictureChaseCamera } from './pictureChaseCamera.js';
import { createPictureGpuAdmission } from './pictureGpuAdmission.js';
import { createPictureMassline } from './pictureMassline.js';
import { PICTURE_ASSETS_PENDING } from './pictureSubmission.js';
import { createPictureWeapons } from './pictureWeapons.js';

const TRIAL_TRIM_IDLE_KTX2_AFTER_FIRST_DRAW = false;

/** Own the committed Adventure scene on one surface and authenticated sector entry. */
export async function preparePictureScene({ renderer, graph, data, signal, postObservation }) {
  const { admissionGeneration, lifecycleGeneration, settings, gpuTier, modelTruthCensusUrl } = data;
  if (!Number.isSafeInteger(admissionGeneration) || !Number.isSafeInteger(lifecycleGeneration)
    || typeof modelTruthCensusUrl !== 'string') return null;
  const report = (stage, details) => {
    if (data.observeFailure || (data.traceAdventureResidency === true && stage === 'adventure-residency-seat')
      || (data.traceAdventureAssetMemory === true && stage === 'adventure-asset-memory')) {
      postObservation?.(stage, details);
    }
  };
  report('adventure-model-census', null);
  await loadModelTruthCensus(modelTruthCensusUrl);
  signal.throwIfAborted();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(data.background ?? 0);
  const origin = { x: 0, z: 0 };
  const size = renderer.getSize(new THREE.Vector2());
  const chase = createPictureChaseCamera({ viewport: { width: size.x, height: size.y }, settings, frameOrigin: origin, fieldRunway: true });
  const { camera } = chase;
  const environment = createPictureAdventureEnvironment({ scene, camera, renderer, settings, gpuTier, signal });
  const admission = createPictureGpuAdmission({ renderer, scene, camera, graph, signal, traceTimeline: data.traceTimeline,
    onRejected: details => report('roster-asset-rejected', details) });
  const actors = createPictureAuthoredActors({ scene, camera, renderer, graph, signal, settings,
    mode: 'adventure', streamAdventurePlaces: true, admissionGeneration, lifecycleGeneration, origin, admission,
    adventureSpatialLiveActors: data.adventureSpatialLiveActors === true,
    adventurePrefetchLimit: data.traceAdventureResidency === true ? data.adventurePrefetchLimit : undefined,
    onAdventureResidency: data.traceAdventureResidency === true
      ? details => report('adventure-residency-seat', details) : undefined,
    onRejected: details => report('roster-asset-rejected', details),
    onStockDraw: details => report('roster-stock-drawn', details) });
  const toLocalXZ = (x, z, out) => {
    out.x = x - origin.x;
    out.z = z - origin.z;
    return out;
  };
  const weapons = createPictureWeapons(scene, { settings, toLocalXZ, renderer, graph,
    actorRootFor: actor => actors.rootFor(actor.id, actor.occupantGeneration) });
  const line = createPictureMassline(scene, { frameOrigin: origin });
  const playerLocal = {};
  let prepared;
  let requestedDescriptor;
  let disposed = false;
  let selectedSequence = 0;
  let shownTime = null;
  let lineLayers = 0;
  let expectLine = false;
  let rosterReported = false;
  let viewportRevision = 0;
  let stockViewportRevision = -1;

  async function prepareTrafficStock() {
    const revision = viewportRevision;
    stockViewportRevision = revision;
    const ready = await actors.prepareAdventureStock(prepared);
    if (!ready && !disposed && !signal.aborted && revision === viewportRevision) {
      // Current committed lives still have the ordinary exact-root path. A
      // later uncovered birth cannot claim a stock draw it never submitted.
      report('roster-stock-incomplete', { sectorId: prepared.sectorId });
    }
  }

  for (const [index, mesh] of line.meshes.entries()) {
    mesh.onAfterRender = (_renderer, drawnScene, drawnCamera) => {
      if (drawnScene === scene && drawnCamera === camera && renderer.getRenderTarget() === graph.sceneTarget) {
        lineLayers |= 1 << index;
      }
    };
  }

  report('adventure-waiting-sector', null);

  return {
    scene, camera,
    supportsSubmittedLine: true,
    supportsStagedResize: true,
    readCameraFrame: chase.readCameraFrame,
    async prepareAdventureScene(descriptor, isActive) {
      requestedDescriptor = descriptor;
      report('adventure-preparing-sector', { sectorId: descriptor.sectorId, revision: descriptor.revision });
      const missing = [descriptor.placePicture, descriptor.fieldPicture, descriptor.farPicture]
        .find(picture => picture.status !== 'ready');
      if (missing) {
        report('roster-environment-rejected', { reason: missing.reason });
        return false;
      }
      const ready = await environment.prepare(descriptor);
      if (!isActive() || requestedDescriptor !== descriptor) return false;
      if (!ready) {
        report('roster-environment-rejected', { reason: environment.failureReason });
        return false;
      }
      const video = settings?.video ?? {};
      const preset = video.qualityPreset ?? DEFAULT_QUALITY_PRESET;
      const budget = preset === 'low' || preset === 'integrated' || preset === 'igpu60';
      graph.setOptions(resolveAuthoredSectorPost(resolveEffectiveSectorPost(video), environment.postProfile, budget));
      prepared = descriptor;
      report('adventure-environment-ready', { sectorId: descriptor.sectorId });
      return true;
    },
    async prepareActionPrograms(isActive) {
      const descriptor = prepared;
      const current = () => !!descriptor && isActive() && prepared === descriptor && requestedDescriptor === descriptor;
      for (const root of [...weapons.drawRoots, ...line.meshes]) {
        if (!current()) break;
        const receipt = await admission.compileObjectPipelines(root, { isActive: current, includeMaterialVariants: true });
        if (current() && receipt.skipped) throw new Error(`Action program admission failed (${receipt.reason})`);
      }
      if (current()) await prepareTrafficStock();
      const ready = current() && await actors.prepareAdventureVisualReserves(descriptor, current);
      if (isActive() && (!current() || !ready)) throw new Error('Adventure visual reserve admission failed');
    },
    resize(viewport) {
      if (!chase.resize(viewport)) return false;
      size.set(viewport.width, viewport.height);
      environment.resize();
      viewportRevision++;
      return true;
    },
    viewportCommitted() {
      if (stockViewportRevision !== viewportRevision) void prepareTrafficStock();
    },
    reportPendingAssets(snapshot, stalled) {
      if (!data.observeFailure) return;
      report(stalled ? 'adventure-picture-assets-stalled' : 'adventure-picture-assets-pending', {
        tick: snapshot.observation.coverageTick,
        revision: snapshot.observation.adventureSceneRevision,
        ...(snapshot.adventureScene ? { lives: actors.pendingLives({ requiredOnly: true }) }
          : { reason: 'scene-descriptor-or-required-life-unavailable' }),
      });
    },
    applySnapshot(snapshot, sequence, cameraControls, prepareViewport) {
      selectedSequence = 0;
      const descriptor = snapshot?.adventureScene;
      if (!descriptor) return PICTURE_ASSETS_PENDING;
      const coverageTick = snapshot.observation.coverageTick;
      if (!prepared || descriptor.epoch !== prepared.epoch || descriptor.sectorId !== prepared.sectorId
        || descriptor.enterSerial !== prepared.enterSerial || descriptor.seed !== prepared.seed) {
        report('adventure-picture-binding-rejected', { coverageTick, sectorId: descriptor.sectorId, enterSerial: descriptor.enterSerial });
        return null;
      }
      if (snapshot.actors.handbackPoses.size) {
        if (data.observeFailure) {
          const ids = [];
          for (const id of snapshot.actors.handbackPoses.keys()) {
            ids.push(id);
            if (ids.length === 5) break;
          }
          report('adventure-picture-unowned-actors', { coverageTick, ids });
        }
        return null;
      }
      const time = snapshot.observation.simTime;
      if (!Number.isFinite(time)) return null;
      const dt = shownTime == null ? 0 : Math.max(0, time - shownTime);
      origin.x = descriptor.frameOrigin.x;
      origin.z = descriptor.frameOrigin.z;
      if (!chase.update(snapshot, { origin, originSequence: descriptor.frameOriginSeq, cameraControls })) {
        report('adventure-picture-camera-rejected', { coverageTick });
        return null;
      }
      const player = snapshot.actors.byId.get(descriptor.playerId);
      const cameraFrame = chase.readCameraFrame();
      if (!player || !environment.update(dt, time, toLocalXZ(player.pos.x, player.pos.z, playerLocal), cameraFrame)) {
        report('adventure-picture-environment-rejected', { coverageTick });
        return null;
      }
      if (!actors.select(snapshot, cameraFrame)) {
        if (actors.waitingForAssets) return PICTURE_ASSETS_PENDING;
        report('adventure-picture-actor-selection-rejected', {
          coverageTick, sequence: snapshot.observation.sequence, refusal: actors.lastRefusal,
        });
        return null;
      }
      prepareViewport?.();
      if (!actors.syncPools(player, SHADOW_ORTHO_EXTENT)) {
        report('adventure-picture-pool-rejected', { coverageTick });
        return null;
      }
      if (!weapons.apply(snapshot, { camera, viewportHeight: size.y, frameOrigin: origin })) {
        report('adventure-picture-weapons-rejected', { coverageTick });
        return null;
      }
      lineLayers = 0;
      expectLine = line.apply(snapshot);
      if (expectLine === null) {
        report('adventure-picture-line-rejected', { coverageTick, attachmentId: snapshot.line?.tether?.attachmentId });
        return null;
      }
      selectedSequence = sequence;
      shownTime = time;
      return { time };
    },
    confirmSubmission(sequence) {
      if (selectedSequence !== sequence || lineLayers !== (expectLine ? 7 : 0)) {
        report('adventure-picture-line-draw-rejected', { sequence, selectedSequence, lineLayers, expectLine });
        return false;
      }
      if (!actors.confirm()) return false;
      if (!weapons.confirmColorDraw()) {
        report('adventure-picture-weapon-draw-rejected', { sequence });
        return false;
      }
      actors.didSubmit();
      if (!rosterReported) {
        rosterReported = true;
        if (data.traceAdventureAssetMemory === true) {
          try {
            report('adventure-asset-memory', {
              cacheOwnership: getAssetResidency(renderer).cacheOwnershipTotals(),
              liveAuthoredRoots: actors.measureSubmittedAdventureAssetMemory(),
              // The committed snapshot does not expose ownership of the transport bank.
              packetBackingBytes: null,
            });
          } catch { /* An advisory sample must not change native submission. */ }
        }
        if (TRIAL_TRIM_IDLE_KTX2_AFTER_FIRST_DRAW) {
          const trim = trimIdleKtx2Workers();
          report('adventure-ktx2-first-submit-trim', trim);
        }
        report('adventure-first-actor-roster', actors.adventureResidency());
      }
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try { actors.dispose(); }
      finally {
        try { weapons.dispose(); }
        finally {
          try { line.dispose(); }
          finally {
            try { environment.dispose(); }
            finally { disposeAuthoredAssetRuntime(renderer); }
          }
        }
      }
    },
  };
}
