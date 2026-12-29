import { playerFlightFitKey } from '../runtime/adventurePlayerPictureRecipe.js';

// Release the counted hold that this call acquired. A recycled root can
// already carry the next occupant's holds when a previous GL job settles.
export function createAppearanceHolds(pending, changed) {
  const owners = new WeakMap();
  function release(subject, owner) {
    if (!owner || owners.get(subject) !== owner) return;
    const data = owner.data;
    if (--owner.count > 0) {
      data.pipelinesPendingHolds = owner.count;
      return;
    }
    owners.delete(subject);
    pending.delete(subject);
    if (subject.userData !== data) return;
    data.pipelinesPending = false;
    data.pipelinesPendingBy = null;
    data.pipelinesPendingHolds = 0;
    changed(subject);
  }
  return (subject, hold, debugBy, current) => {
    let owner = owners.get(subject);
    if (!hold) return release(subject, owner);
    const data = subject.userData ??= {};
    if (!owner || owner.data !== data || owner.current?.() === false) {
      owner = { data, count: 0, current };
      owners.set(subject, owner);
    }
    const wasPending = data.pipelinesPending;
    data.pipelinesPending = true;
    data.pipelinesPendingHolds = ++owner.count;
    if (debugBy) data.pipelinesPendingBy = debugBy;
    pending.add(subject);
    if (!wasPending) changed(subject);
    return () => release(subject, owner);
  };
}

function fittedRoot(subject) {
  for (let node = subject; node; node = node.parent) {
    if (node.userData?.presentationEntityId != null) return node;
  }
  return subject;
}

// A staged replacement may not be in the mesh map yet. Its caller supplies
// the actor. Mounted descendants take their identity from the bound root.
export function captureFittedLife(state, subject, resolveEntity, actor = null, stockMounted = null) {
  const root = fittedRoot(subject);
  const data = root?.userData;
  const id = actor?.id ?? data?.presentationEntityId;
  const lookup = () => id == null ? null : resolveEntity ? resolveEntity(state, id) : state.entities?.get(id);
  const entity = actor ?? lookup();
  const generation = entity?.occupantGeneration;
  const boundGeneration = data?.presentationOccupantGeneration;
  const boundId = data?.presentationEntityId;
  const render = state.render, run = state.run, world = state.world;
  const admission = render?.admissionRunGeneration, enter = world?.enterSerial;
  const recipe = entity?.visualRecipe, revision = entity?.appearanceRevision;
  const fit = entity?.type === 'ship' ? playerFlightFitKey(entity) : null;
  const fingerprint = data?.loadoutFingerprint;
  const packageFit = data?.playerFlightPackage?.metadata?.fitKey;
  const shipRecipe = data?.presentationShipRecipeKey;
  const parent = subject?.parent;
  // Describe the first failed test from the actual guard. A live actor can
  // outlast the attachment, binding or outfit that started this upload.
  function invalidatedBy(draw = subject) {
    if (draw !== subject) {
      let node = draw;
      while (node && node !== subject) node = node.parent;
      if (!node) return 'draw-detached';
    }
    const live = root?.userData;
    if (state.render !== render || render?.admissionRunGeneration !== admission) return 'renderer';
    // Only an unbound specimen still mounted in the title group can cross runs.
    if (stockMounted && id == null) {
      if (!stockMounted()) return 'stock';
    } else if (state.run !== run || state.world !== world || world?.enterSerial !== enter) return 'run-or-world';
    if (subject?.parent !== parent || fittedRoot(subject) !== root) return 'attachment';
    if (live?.presentationEntityId !== boundId || live?.presentationOccupantGeneration !== boundGeneration) return 'binding';
    if (live?.loadoutFingerprint !== fingerprint || live?.presentationShipRecipeKey !== shipRecipe
      || live?.playerFlightPackage?.metadata?.fitKey !== packageFit) return 'outfit';
    if (lookup() !== entity) return 'entity';
    if (!entity) return null;
    if (entity.alive === false || entity.occupantGeneration !== generation
      || (boundGeneration != null && boundGeneration !== generation)) return 'occupant';
    if (entity.visualRecipe !== recipe || entity.appearanceRevision !== revision
      || (fit != null && playerFlightFitKey(entity) !== fit)) return 'appearance';
    return null;
  }
  return { root, invalidatedBy, current: draw => invalidatedBy(draw) === null };
}

// "The owner of this admission went away" is one event, whichever layer noticed it first:
// the exact-target touch (SF_EXACT_TARGET_OWNER_INACTIVE), the receipt check below
// (SF_APPEARANCE_OWNER_INACTIVE) or the texture upload (GPU_RESIDENCY_OWNER_INACTIVE). All three
// are AbortError-class supersedes, never admission failures, so a caller that tolerates the
// cancellation must recognise every one of them. A gate that knew only one code failed the
// whole Swarm launch when its own deadline lapsed mid-admit on a slow device.
const OWNER_INACTIVE_CODES = new Set([
  'SF_EXACT_TARGET_OWNER_INACTIVE',
  'SF_APPEARANCE_OWNER_INACTIVE',
  'GPU_RESIDENCY_OWNER_INACTIVE',
]);

export function isOwnerInactiveCancellation(error) {
  return !!error && typeof error === 'object' && OWNER_INACTIVE_CODES.has(error.code);
}

export function assertCompleteAppearanceAdmission(receipt, coversEmptyColorDraw = null) {
  const visit = (value) => {
    if (Array.isArray(value)) { for (const entry of value) visit(entry); return; }
    const allowedSkip = value?.reason === 'no drawable geometry'
      || (value?.excluded === true && value.reason === 'no-selected-color-draw' && coversEmptyColorDraw?.() === true);
    if (!value || typeof value !== 'object'
        || value.contextLost === true || value.partial === true || value.cancelled === true
        || value.ok === false || value.gpuReady === false || value.attached === false
        || value.incomplete === true || value.readinessTimedOut === true
        || (value.skipped === true && !allowedSkip)) {
      const reason = value?.reason || 'missing/partial receipt';
      const error = new Error(`Incomplete appearance admission: ${reason}`);
      if (value?.readinessTimedOut === true && value.contextLost !== true
          && value.cancelled !== true) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
      if (value?.skipped === true && value.reason === 'owner-inactive') {
        error.name = 'AbortError';
        error.code = 'SF_APPEARANCE_OWNER_INACTIVE';
      }
      throw error;
    }
    for (const key of ['pipelines', 'gpuResidency', 'geometryResidency', 'results']) {
      if (key in value) visit(value[key]);
    }
  };
  visit(receipt);
  return receipt;
}
