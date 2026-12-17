// Submit-side visibility for presentation roots.
//
// The query retains a short approach runway for pose sync and preparation. Only
// the live camera's glass (including visual envelopes and the frame skirt)
// owns submission; the wider deterministic sim frame is a fallback for callers
// without a live camera verdict.

export function isAuthoredPendingStatus(status) {
  return status === 'loading'
    || status === 'awaiting-authored-admission'
    || status === 'compiling-pipelines';
}

export function shouldSubmitEntityMesh(options = {}) {
  // Only deliberate concealment or the camera's cull may remove a submitted body.
  if (isProtectedEntityMesh(options)) return true;
  // A new identity cannot draw an old occupant’s pose; a presented body keeps its last pose.
  if (options.snapshotMissing === true && options.alreadyDrawn !== true) return false;
  if (options.hidden === true) return false;
  // Contact horizon (STREAM-BUILD-1): a solid body inside the collision reach can be hit
  // inside one approach window. Leaving it runway-parked or glass-denied there is the
  // "crash into nothing" hole — the player cannot see what the camera cannot show, but it
  // can still hit it. The residency/pending gates above still ran first, so a root that
  // reaches this line holds resident data to draw.
  if (options.contactHorizon === true) return true;
  // The sim glass uses a conservative aspect and can lag camera zoom/glide. Letting its
  // membership override a measured miss submits off-screen roots; letting a stale tier
  // override a measured hit makes a ready body pop out until the next sim publication.
  if (typeof options.onLiveGlass === 'boolean') return options.onLiveGlass;
  const frame = options.activityFrame;
  const entityId = options.entityId;
  if (frame && entityId != null) {
    const glass = frame.renderGlassIds || frame.glassIds;
    const runway = frame.renderRunwayIds || frame.runwayIds;
    const has = (collection) => collection && typeof collection.has === 'function'
      ? collection.has(entityId)
      : Array.isArray(collection) && collection.includes(entityId);
    if (has(glass)) return true;
    // Runway roots remain resident for approach-time warmup but are not submitted
    // until the activity frame promotes them onto the readable glass.
    if (has(runway)) return false;
    // Ledger rows (far, field and dressing tables) are not combat-list members, so a complete
    // frame never names them. isEntityRenderRelevant keeps their mesh under distance policy; hiding
    // them here left accepted props resident on the GPU but never drawn. Their tier still decides.
    if (frame.complete === true && options.ledgerRow !== true) return false;
  }
  const tier = options.presentationTier;
  if (tier === 'R2_METADATA' || tier === 'R3_UNLOADED' || tier === 'R1_RUNWAY') return false;
  return true;
}

export function isProtectedEntityMesh(options = {}) {
  return options.isPlayer === true || options.forceRender === true || options.neverCull === true;
}

// Live-geometry admission due: a latched pending root always drains through the
// lane. An on-glass build is deliberately NOT latched (it stays submitted), but
// its fresh buffers still need the lane's upload — without this arm nothing
// ever enqueues it, its geometries never stamp resident, and the draw guard
// hides its leaves indefinitely (Switchyard rails bound on-glass in the still).
export function liveGeometryAdmissionDue(options = {}) {
  if (options.mode !== 'flight') return false;
  if (options.firstPlayableFinite !== true) return false;
  if (options.geometryPending === true) return true;
  return options.resident !== true && options.unresidentGeometry === true;
}

// The one "is it on screen" predicate (fh2-engine-render-in-flight-build-queue-delete).
//
// `entity.mesh` proves only that a root is bound: pending, held and runway roots
// carry one while drawing nothing. The renderer submit sweeps are the sole
// writer here — they note each row's submitted verdict as they apply it, bind
// notes the bound root's restored visibility, and unbind clears the id so a
// recycled id never inherits its predecessor's drawn verdict. An optional life
// argument keeps a new occupant generation undrawn even while an older same-id
// mark is still present. Readers that meant "drawn" (never "bound") ask
// bodyDrawn(id) instead of testing .mesh.
const drawnBodyLives = new Map();

export function noteBodyDrawn(id, drawn, life) {
  if (id == null) return false;
  if (drawn === true) {
    drawnBodyLives.set(id, life);
    return true;
  }
  drawnBodyLives.delete(id);
  return false;
}

export function bodyDrawn(id, life) {
  return id != null && (life === undefined ? drawnBodyLives.has(id) : drawnBodyLives.get(id) === life);
}

export function applyEntityMeshVisibility(mesh, submit, drawMisses, deliberateHide = false) {
  if (!mesh) return false;
  const next = submit !== false;
  if (mesh.visible === next) return false;
  if (!next && !deliberateHide && drawMisses) drawMisses.hiddenAgain = (drawMisses.hiddenAgain || 0) + 1;
  mesh.visible = next;
  return true;
}

// Preserve the outgoing root's visibility when its replacement is published.
export function applyBoundMeshVisibility(mesh, priorVisible) {
  return applyEntityMeshVisibility(mesh, priorVisible !== false);
}
