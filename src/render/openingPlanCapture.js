// Capture is the publication boundary. A plan can span multiple ticks, but only the
// current world can publish it. Resolve the cohort at commit, as a retry may replace it.
import { getLoadSession } from '../core/loadSession.js';
import { openingPlanIsCurrent } from './openingSubmissionPlan.js';
import { openingSubjectIdentity } from './openingAdmission.js';

export function createOpeningCapture(owner, deps) {
  const { state, cam, scene, buildOpeningSubmissionPlanSteps, stampProducerReceipt,
    rendererGenerationIsActive, openingSubjectIdentity: identify = openingSubjectIdentity } = deps;
  return function* captureOpeningSubmissionPlanSteps() {
    // The census legs span browser yields — a world flip inside the window
    // would otherwise commit rows minted under two epochs into the new
    // world's plan + cohort (entity:${id} identities collide across worlds).
    const captureStale = deps.captureLiveSectorCookStale();
    const captureWorld = state.world;
    const captureRender = state.render;
    const expected = {
      enterSerial: captureWorld?.enterSerial ?? null,
      sectorId: captureWorld?.currentSectorId ?? null,
      cookGeneration: owner._liveSectorCookGeneration ?? null,
    };
    captureRender.openingPlanCaptureFailure = null;
    const selectedRoots = new Map();
    // Each attempt uses one submission camera. Share the diagnostic snapshot across all roots.
    let selectionCamera;
    const captureCandidate = (root, metadata, camera) => {
      if (metadata?.role !== 'opening-entity-root' && metadata?.role !== 'tableStationShell') return;
      const entityId = metadata.entityId ?? null;
      const data = root.userData || {};
      const key = data.openingSubmissionId != null ? String(data.openingSubmissionId)
        : data.entityId != null ? `entity:${data.entityId}`
          : data.sfEntityId != null ? `entity:${data.sfEntityId}`
            : root.uuid ? `uuid:${root.uuid}` : root.id != null ? `id:${root.id}` : null;
      if (key) selectedRoots.set(key, { root, entityId, camera, cameraAtSelection: selectionCamera ??= cameraState(cam),
        includeOffscreen: metadata.includeOffscreen === true });
    };
    let plan;
    let retriedProgramCensus = false;
    // Re-select from the index if a new actor, pool or fitting arrived
    // across a yield. Rebuilding the plan retains every unchanged owner.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (captureStale()) break;
      selectedRoots.clear();
      selectionCamera = null;
      plan = yield* buildOpeningSubmissionPlanSteps.call(owner, captureCandidate);
      if (captureStale()) break;
      if (plan && !openingPlanIsCurrent(plan)) {
        plan = null;
        yield;
        continue;
      }
      const changedSelectedRoot = Array.isArray(plan?.roots) && plan.roots.some((root) => (
        root?.blocking === true && root.drawLeafCount === 0 && selectedRoots.has(root.id)
      ));
      const programCensusDrift = plan?.firstPlayablePipelineSet?.complete === true
        && plan.uncoveredProgramLeaf?.reason === 'missing-opening-program-key';
      if (attempt === 2 || (programCensusDrift ? retriedProgramCensus : !changedSelectedRoot)) break;
      if (programCensusDrift) retriedProgramCensus = true;
      yield;
    }
    if (captureStale()) {
      captureRender.openingPlanCaptureFailure = {
        reason: 'stale-capture', expected,
        actual: {
          enterSerial: state.world?.enterSerial ?? null,
          sectorId: state.world?.currentSectorId ?? null,
          cookGeneration: owner._liveSectorCookGeneration ?? null,
          sameWorld: state.world === captureWorld,
          sameRender: state.render === captureRender,
          sameState: owner.state === state,
          rendererActive: rendererGenerationIsActive(),
        },
      };
      return null;
    }
    if (!plan || plan.complete !== true || plan.firstPlayablePipelineSet?.complete !== true) {
      captureRender.openingPlanCaptureFailure = describeFailure(plan, selectedRoots, owner, state, scene, cam);
    }
    if (!plan || plan.uncoveredProgramLeaf) return plan;
    stampProducerReceipt(plan);
    getLoadSession(state).picture.plan = plan;
    const identities = (plan.compileSubjects || []).map((subject) => identify(subject))
      .filter(Boolean);
    const openingCohort = deps.openingCohort;
    openingCohort.capture(identities);
    getLoadSession(state).picture.admissionCohort = openingCohort.snapshot();
    return plan;
  };
}

function cameraState(cam) {
  const camera = cam?.obj;
  const matrix = (value) => value?.elements ? Array.prototype.slice.call(value.elements, 0, 16) : null;
  return { projection: matrix(camera?.projectionMatrix), worldInverse: matrix(camera?.matrixWorldInverse),
    layerMask: camera?.layers?.mask ?? null };
}

// Detailed tree walks and resource diffs belong only on the failure path.
function describeFailure(plan, selectedRoots, owner, state, scene, cam) {
  const emptyRoots = (Array.isArray(plan?.roots) ? plan.roots : [])
    .filter((root) => root?.blocking === true && root.drawLeafCount === 0);
  const describeEmptyRoot = (descriptor) => {
    const selection = selectedRoots.get(descriptor.id);
    const root = selection?.root;
    const entityId = selection?.entityId ?? null;
    const entity = entityId != null ? state.entities?.get?.(entityId) : null;
    const current = entityId != null ? owner._meshes?.get?.(entityId) : null;
    const camera = selection?.camera;
    const descendants = [];
    const pending = root ? [{ object: root, hiddenAncestor: false }] : [];
    let visited = 0;
    while (pending.length && visited < 256 && descendants.length < 12) {
      const { object, hiddenAncestor } = pending.pop(); visited += 1;
      const hidden = hiddenAncestor || object.visible === false;
      const drawable = object.isMesh || object.isSkinnedMesh || object.isPoints || object.isLine || object.isSprite;
      if (drawable || object === root || object.isLOD || object.isBatchedMesh) {
        let inFrustum = null;
        try { if (camera?.frustum?.intersectsObject) inFrustum = camera.frustum.intersectsObject(object); } catch (_) {}
        const materials = Array.isArray(object.material) ? object.material : [object.material].filter(Boolean);
        const range = object.geometry?.drawRange;
        const layerMatch = camera?.layers?.test && object.layers ? camera.layers.test(object.layers) : null;
        const exclusions = [];
        if (hidden) exclusions.push('hidden');
        if (!drawable) exclusions.push('not-drawable');
        if ((object.isInstancedMesh || object.isPoints || object.isLine || object.isSprite)
            && Number.isFinite(Number(object.count)) && Number(object.count) <= 0) exclusions.push('empty-instance-count');
        if (range && Number.isFinite(Number(range.count)) && Number(range.count) <= 0) exclusions.push('empty-draw-range');
        if (object.userData?.authoredResolvingMarker === true) exclusions.push('resolving-marker');
        if (layerMatch === false) exclusions.push('camera-layer');
        if (!selection?.includeOffscreen && object.frustumCulled !== false && inFrustum === false) exclusions.push('outside-frustum');
        descendants.push({
          uuid: String(object.uuid || '').slice(0, 100) || null,
          name: String(object.name || '').slice(0, 120) || null,
          type: String(object.type || '').slice(0, 80) || null,
          visible: object.visible !== false, hiddenAncestor,
          parentUuid: object.parent?.uuid || null,
          layerMask: object.layers?.mask ?? null, cameraLayerMask: camera?.layers?.mask ?? null,
          layerMatch, exclusions,
          inFrustum, frustumCulled: object.frustumCulled !== false,
          resolvingMarker: object.userData?.authoredResolvingMarker === true,
          instanceCount: Number.isFinite(object.count) ? object.count : null,
          drawRangeCount: Number.isFinite(range?.count) ? range.count : null,
          geometryUuid: object.geometry?.uuid || null,
          materials: materials.slice(0, 4).map((material) => ({
            name: String(material?.name || '').slice(0, 100) || null,
            type: String(material?.type || '').slice(0, 80) || null,
            visible: material?.visible !== false,
          })),
          batched: object.isBatchedMesh === true,
          lod: String(object.userData?.lod?.level ?? '').slice(0, 80) || null,
        });
      }
      for (let i = (object.children?.length || 0) - 1; i >= 0; i--) {
        pending.push({ object: object.children[i], hiddenAncestor: hidden });
      }
    }
    return {
      rootId: String(descriptor.id || '').slice(0, 160) || null,
      name: String(descriptor.name || '').slice(0, 160) || null,
      role: String(descriptor.role || '').slice(0, 120) || null,
      entityId, entityType: entity?.type || null, entityAlive: entity?.alive ?? null,
      defId: entity?.data?.defId || entity?.defId || null,
      selectedRootFound: !!root, selectedStillCurrent: root ? current === root : null,
      currentRootUuid: current?.uuid || null, rootParentIsScene: root ? root.parent === scene : null,
      cameraAtSelection: selection?.cameraAtSelection || null, cameraAtFailure: cameraState(cam),
      censusFrustum: camera?.frustum?.planes?.map((plane) => [plane.normal.x, plane.normal.y, plane.normal.z, plane.constant]) || null,
      includeOffscreen: selection?.includeOffscreen === true,
      authoredState: root?.userData?.authoredAssetState || null,
      descendants, visited, truncated: pending.length > 0,
    };
  };
  const failureReasons = (Array.isArray(plan?.blockingReasons) ? plan.blockingReasons : [])
    .filter((row) => ['productionBoundary', 'producerResourceIdentityCensus', 'firstPlayablePipelineSet'].includes(row?.role));
  const unverifiedRoots = (Array.isArray(plan?.roots) ? plan.roots : []).filter((root) => (
    root?.blocking === true && (!root.productionBoundary?.contentHash
      || root.productionBoundary.contentHashVerified !== true)
  ));
  const resourceDifferences = {};
  for (const key of ['geometryBufferIds', 'blockingTextureIds', 'shadowResourceIds']) {
    const producer = new Set(plan?.producerResourceIdentitySets?.[key] || []);
    const captured = new Set(plan?.resourceIdentitySets?.[key] || []);
    const producerOnly = [...producer].filter((id) => !captured.has(id));
    const capturedOnly = [...captured].filter((id) => !producer.has(id));
    resourceDifferences[key] = {
      producerCount: producer.size, capturedCount: captured.size,
      producerOnlyCount: producerOnly.length, capturedOnlyCount: capturedOnly.length,
      producerOnly: producerOnly.slice(0, 12).map((id) => String(id).slice(0, 160)),
      capturedOnly: capturedOnly.slice(0, 12).map((id) => String(id).slice(0, 160)),
    };
  }
  return {
    reason: 'incomplete-plan',
    complete: plan?.complete === true,
    drawLeafCount: Array.isArray(plan?.drawLeaves) ? plan.drawLeaves.length : null,
    uncoveredProgramLeaf: plan?.uncoveredProgramLeaf ?? null,
    emptyBlockingRootCount: emptyRoots.length,
    emptyBlockingRoots: emptyRoots.slice(0, 12).map(describeEmptyRoot),
    unverifiedBlockingRootCount: unverifiedRoots.length,
    unverifiedBlockingRoots: unverifiedRoots.slice(0, 12).map((root) => ({
      rootId: String(root.id || '').slice(0, 160) || null,
      name: String(root.name || '').slice(0, 160) || null,
      role: String(root.role || '').slice(0, 120) || null,
    })),
    failureReasons: failureReasons.slice(0, 12).map((row) => ({
      role: String(row.role || '').slice(0, 120) || null,
      reason: String(row.reason || '').slice(0, 160) || null,
    })),
    failureReasonCount: failureReasons.length,
    resourceIdentityCensusMatches: plan?.resourceIdentityCensusMatches ?? null,
    producerResourceCensusPresent: !!plan?.producerResourceIdentitySets,
    resourceDifferences,
    firstPlayableComplete: plan?.firstPlayablePipelineSet?.complete === true,
    firstPlayableReason: String(plan?.firstPlayablePipelineSet?.reason || '').slice(0, 160) || null,
    blockingReasons: (Array.isArray(plan?.blockingReasons) ? plan.blockingReasons : []).slice(0, 12)
      .map((row) => ({ rootId: String(row?.rootId || '').slice(0, 160) || null,
        role: String(row?.role || '').slice(0, 120) || null,
        reason: String(row?.reason || '').slice(0, 160) || null })),
    blockingReasonCount: Array.isArray(plan?.blockingReasons) ? plan.blockingReasons.length : 0,
    requiredHashCount: Array.isArray(plan?.firstPlayablePipelineSet?.requiredContentHashes)
      ? plan.firstPlayablePipelineSet.requiredContentHashes.length : 0,
  };
}
