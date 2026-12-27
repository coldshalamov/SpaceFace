// Build one complete scene plan. GPU preparation and the final capture use the same
// generator, so they agree about which leaves, shadows and pools must be ready.
import { getLoadSession } from '../core/loadSession.js';
import * as parallaxLayers from './parallaxLayers.js';
import { authoredCriticalVisualReadiness } from './partsLibrary.js';
import { ensureOpeningGeneratedScenarioPropPackage } from './precompile.js';
import { bindOpeningEnvironment } from './residencyManager.js';
import { collectOpeningEntityRootCandidatesSteps } from './runtime/openingAdmissionPlanning.js';
import { createOpeningSubmissionPlan } from './openingSubmissionPlan.js';
import { visitStandInBatchMeshes } from './standInBatch.js';
import { updateMatrixWorldSteps } from './staticChildMatrices.js';

export function* buildScenePlan(owner, { state, scene, cam, openingRoster, openingSubmissionCamera, route }, onCandidate = null) {
  // prepareFrame() selects the final entity poses without rendering while the loading shell is
  // visible. Refresh world matrices once so frustum/layer admission observes those exact poses,
  // not the transform cache from the previous scene attachment.
  yield* updateMatrixWorldSteps(scene, true);
  const submissionCamera = openingSubmissionCamera(cam.obj);
  const candidates = [];
  const seenRoots = new Set();
  const addCandidate = (root, metadata = {}) => {
    if (!root || seenRoots.has(root)) return false;
    seenRoots.add(root);
    candidates.push({ root, ...metadata });
    if (onCandidate) onCandidate(root, metadata, submissionCamera);
    return true;
  };

  const playerMesh = owner._meshes.get(state.playerId);
  addCandidate(playerMesh, {
    role: 'player',
    startupRole: 'player-flight-package',
    blocking: true,
    reason: 'player-control-and-first-picture-identity',
    includeOffscreen: true,
  });
  // The loading shell freezes the backdrop clocks. Reconcile the new room's visibility
  // before capturing leaves so Adventure can restore the sky after a Foundry run.
  const skySuppressed = owner.spaceBg?.syncBackdropVisibility() === true;
  if (!skySuppressed) {
    addCandidate(owner.spaceBg?.group, {
      role: 'firstFrameBackground',
      startupRole: 'background-composite',
      blocking: true,
      reason: 'first-picture-background-layer',
      includeOffscreen: true,
    });
  }
  parallaxLayers.syncBackdropVisibility();

  // Parallax layers are production scene roots, not speculative VFX. Near speed motes normally
  // remain dormant, but Continue can restore nonzero motion; admit them when their real draw
  // range is already active instead of relying on the New Game zero-speed assumption.
  parallaxLayers.seatReadyRockSurfaceTextures();
  const derivedPoolRoots = owner._collectOpeningDerivedPoolRoots();
  const frame = yield* openingRoster().refreshSteps();
  if (!frame.current()) return null;
  const vfxRoots = new Set([...(state.render.collectVfxGpuResidencyRoots?.() || []), ...frame.effects]);
  for (const child of scene.children || []) {
    if (!child || !(
      child.name === 'Parallax_FarDust'
      || child.name === 'Parallax_MidDebris'
      || child.name === 'Parallax_NearSpeedMotes'
    )) continue;
    if (frame.visible(child, submissionCamera).length === 0) continue;
    addCandidate(child, {
      role: 'firstFrameBackground',
      startupRole: child.name,
      blocking: true,
      reason: `first-picture-${child.name}`,
      includeOffscreen: true,
    });
  }

  // A light can see a different sibling on an otherwise camera-visible
  // ship. Both passes select from the same attachment.
  const shadowSubmissionCamera = owner._shadowDepthEnabled()
    ? openingSubmissionCamera(owner._activeShadowCamera) : null;
  const admission = getLoadSession(state).opening.loadingAdmission;
  for (const candidate of yield* collectOpeningEntityRootCandidatesSteps(owner._meshes, state.entities, {
    playerId: state.playerId, scene, frame, admission, camera: submissionCamera, shadowCamera: shadowSubmissionCamera,
  })) addCandidate(candidate.root, candidate);

  // These renderer-owned pools are real first-picture draw roots once the final entity frame
  // populates them. They are not entity children and therefore cannot be discovered by the
  // entity-root census above.
  for (const root of derivedPoolRoots) {
    if (!frame.visible(root, submissionCamera, false, shadowSubmissionCamera).length) continue;
    addCandidate(root, {
      role: 'firstFrameDerivedPool',
      startupRole: root.userData && root.userData.shipAuxPool || 'contact-shadow-pool',
      blocking: true,
      reason: 'renderer-owned-first-picture-pool',
    });
  }

  yield;
  for (const root of vfxRoots) {
    // Pool roots with count=0 or visible=false are intentionally absent. A material that has
    // not been instantiated in the first picture cannot hold startup GPU admission.
    if (!root || seenRoots.has(root)) continue;
    const leaves = frame.visible(root, submissionCamera, false, shadowSubmissionCamera);
    if (leaves.length === 0) continue;
    addCandidate(root, {
      role: 'vfx',
      startupRole: 'first-picture-vfx',
      blocking: true,
      reason: 'currently-instantiated-first-picture-vfx',
    });
  }

  const textures = [];
  if (scene.background && scene.background.isTexture === true) textures.push(scene.background);
  if (scene.environment && scene.environment.isTexture === true) textures.push(scene.environment);
  // Pool-owned resources exist at full capacity while their draw range is still empty, so the
  // leaf census cannot name them — yet their buffers upload during cook.layers and the first
  // emission submits that same geometry inside the measured frame. Declare every drawable the
  // pools/first-flight effect roots already own so the receipt's allowed set covers the 0->N
  // growth without weakening the gate for objects that do not exist yet.
  // A waiting ship's instanced silhouette owns real buffers, but cannot
  // substitute for the finished hull in the authored leaf census.
  const poolRoots = [...derivedPoolRoots, ...vfxRoots];
  visitStandInBatchMeshes(scene, mesh => poolRoots.push(mesh));
  const pooledResourceSubjects = frame.select(poolRoots)
    .filter(draw => draw.geometry);
  yield;
  let propPackageVisited = 0;
  for (const candidate of candidates) {
    if ((++propPackageVisited % 8) === 0) yield;
    ensureOpeningGeneratedScenarioPropPackage(candidate.root);
  }
  if (!frame.current()) return null;
  const readiness = authoredCriticalVisualReadiness(state);
  return createOpeningSubmissionPlan({
    candidates, frame, shadowCamera: shadowSubmissionCamera,
    prepareDraw: draw => bindOpeningEnvironment(draw, owner._envMap || scene.environment),
    camera: submissionCamera,
    scene,
    textures,
    flightReady: readiness && readiness.flightReady,
    route,
    bloomActive: true,
    shadows: owner._shadowDepthEnabled(),
    pooledResourceSubjects,
  });
}
// Producer receipts commit with the plan: a superseded plan's census fields never reach
// state.render, so a torn build cannot overwrite the live world's receipt.
export function stampOpeningReceipt(state, plan) {
  const producerCensus = plan && plan.producerCensus;
  if (!producerCensus) return;
  const picture = getLoadSession(state).picture;
  picture.hashes = producerCensus.requiredContentHashes;
  picture.hashesVerified = producerCensus.contentHashesVerified === true;
  picture.globalProgramKeys = producerCensus.globalProgramKeys;
  picture.openingProgramKeys = producerCensus.openingProgramKeys;
  picture.resourceIdentitySets = producerCensus.resourceIdentitySets;
}
