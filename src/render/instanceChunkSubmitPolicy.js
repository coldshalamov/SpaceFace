// Scene-level authored InstancedMesh chunks sit at the origin and carry world
// matrices on each instance. Three therefore cannot frustum-cull them from the
// source geometry, and they used to keep castShadow on for every opaque pool —
// so far traffic paid a full directional depth pass that could not land in the
// local shadow picture. Policy here is the same visual rule as entity roots:
// only nearby submitted instances cast; far / empty chunks drop out of the
// shadow map and get a real world bound so both cameras can skip them.

import { SHADOW_CAST_RADIUS_SQ } from './shadowCasterPolicy.js';

function writeNearestSubmittedInstanceMetrics(chunk, playerX, playerZ, result, bounds = null) {
  if (!chunk || !chunk.visibleIndices || chunk.visibleIndices.size === 0) {
    result.nearestSq = Infinity; result.nearestAxis = Infinity;
    return result;
  }
  const array = chunk.mesh && chunk.mesh.instanceMatrix && chunk.mesh.instanceMatrix.array;
  if (!array) {
    if (bounds) bounds.minX = Infinity;
    result.nearestSq = Infinity; result.nearestAxis = Infinity;
    return result;
  }
  const originX = Number(playerX) || 0;
  const originZ = Number(playerZ) || 0;
  let nearestSq = Infinity;
  let nearestAxis = Infinity;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const logicalIndex of chunk.visibleIndices) {
    // Authored slot IDs survive culling and reuse. The active draw rows do not.
    const index = chunk.slots?.get(logicalIndex)?.drawIndex ?? logicalIndex;
    const offset = (index * 16) + 12;
    const x = array[offset] || 0;
    const z = array[offset + 2] || 0;
    if (bounds) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const dx = x - originX;
    const dz = z - originZ;
    const distSq = (dx * dx) + (dz * dz);
    if (distSq < nearestSq) nearestSq = distSq;
    const axis = Math.max(Math.abs(dx), Math.abs(dz));
    if (axis < nearestAxis) nearestAxis = axis;
  }
  if (bounds) {
    bounds.minX = minX; bounds.maxX = maxX;
    bounds.minZ = minZ; bounds.maxZ = maxZ;
  }
  result.nearestSq = nearestSq; result.nearestAxis = nearestAxis;
  return result;
}


export function nearestSubmittedInstanceMetrics(chunk, playerX = 0, playerZ = 0) {
  return writeNearestSubmittedInstanceMetrics(chunk, playerX, playerZ, {});
}

export function nearestSubmittedInstanceDistanceSq(chunk, playerX = 0, playerZ = 0) {
  return nearestSubmittedInstanceMetrics(chunk, playerX, playerZ).nearestSq;
}

// Signed margin between the nearest submitted instance and the cast threshold, in the
// metric shouldInstanceChunkCastShadow will actually apply: axis distance when a finite
// castRadius is supplied (the verdict path that wins), euclidean otherwise.
function castVerdictSlack(nearest, options) {
  const axisRadius = Number(options && options.castRadius);
  if (Number.isFinite(nearest.nearestAxis) && Number.isFinite(axisRadius) && axisRadius > 0) {
    return axisRadius - nearest.nearestAxis;
  }
  const radiusSq = Number(options && options.castRadiusSq);
  const limitSq = Number.isFinite(radiusSq) && radiusSq > 0 ? radiusSq : SHADOW_CAST_RADIUS_SQ;
  return Math.sqrt(limitSq) - Math.sqrt(nearest.nearestSq);
}

// Between chunk matrix writes the verdict can only flip when the player's world-unit
// displacement since the last evaluation exceeds the recorded slack, so clean chunks
// skip the visibleIndices walk until that margin is spent.
function boundsCastShadow(bounds, playerX, playerZ, options, memo = null) {
  if (!bounds || !Number.isFinite(playerX) || !Number.isFinite(playerZ)
      || !Number.isFinite(bounds.minX) || !Number.isFinite(bounds.maxX)
      || !Number.isFinite(bounds.minZ) || !Number.isFinite(bounds.maxZ)) return null;
  const nearX = Math.max(bounds.minX - playerX, 0, playerX - bounds.maxX);
  const nearZ = Math.max(bounds.minZ - playerZ, 0, playerZ - bounds.maxZ);
  const axisRadius = Number(options.castRadius);
  const radiusSq = Number(options.castRadiusSq);
  const useAxis = Number.isFinite(axisRadius) && axisRadius > 0;
  const limit = Number.isFinite(radiusSq) && radiusSq > 0 ? radiusSq : SHADOW_CAST_RADIUS_SQ;
  const farX = Math.max(Math.abs(bounds.minX - playerX), Math.abs(bounds.maxX - playerX));
  const farZ = Math.max(Math.abs(bounds.minZ - playerZ), Math.abs(bounds.maxZ - playerZ));
  let cast;
  let slack;
  if (useAxis) {
    const near = Math.max(nearX, nearZ);
    const far = Math.max(farX, farZ);
    if (near > axisRadius) { cast = false; slack = axisRadius - near; }
    else if (far <= axisRadius) { cast = true; slack = axisRadius - far; }
    else return null;
  } else {
    const nearSq = nearX * nearX + nearZ * nearZ;
    const farSq = farX * farX + farZ * farZ;
    const radius = Math.sqrt(limit);
    if (nearSq > limit) { cast = false; slack = radius - Math.sqrt(nearSq); }
    else if (farSq <= limit) { cast = true; slack = radius - Math.sqrt(farSq); }
    else return null;
  }
  // The proved bound carries its own motion margin, so the next candidate check can
  // consume the slack instead of rescanning a contained/disjoint chunk every frame.
  if (memo) {
    memo.playerX = playerX;
    memo.playerZ = playerZ;
    memo.slack = slack;
  }
  return cast;
}

function submittedChunkCastShadow(chunk, options, submitted, opaque, retained) {
  const playerX = Number(options && options.playerX) || 0;
  const playerZ = Number(options && options.playerZ) || 0;
  const serial = chunk.matrixSerial || 0;
  const memo = chunk.submitPolicyMemo;
  const versioned = Number.isSafeInteger(chunk.matrixSerial);
  const keysMatch = !!(memo
      && memo.retained === retained
      && (!retained || versioned)
      && memo.serial === serial
      && memo.submitted === submitted
      && memo.opaque === opaque
      && memo.castRadius === (options && options.castRadius)
      && memo.castRadiusSq === (options && options.castRadiusSq)
      && memo.light === (options && options.light));
  if (keysMatch) {
    const dx = playerX - memo.playerX;
    const dz = playerZ - memo.playerZ;
    const moved = Math.sqrt(dx * dx + dz * dz);
    if (moved === 0 || moved < Math.abs(memo.slack)) {
      memo.slack -= Math.sign(memo.slack) * moved;
      memo.playerX = playerX;
      memo.playerZ = playerZ;
      // A bounds proof carries its own motion margin; its cached nearest metrics may
      // predate the last player position and must not be re-evaluated against it.
      if (memo.boundsVerdict !== undefined) return memo.boundsVerdict;
      return castChunkMetrics(memo.nearest, opaque, submitted, options);
    }
  }
  // Submitted-center bounds admit an exact answer when disjoint or contained.
  // An intersecting box says nothing about where its individual centers lie.
  const boundsMatch = retained && versioned && memo?.boundsSerial === serial && memo.boundsCount === submitted;
  if (boundsMatch) {
    const cast = boundsCastShadow(memo.bounds, playerX, playerZ, options, memo);
    if (cast !== null) {
      memo.boundsVerdict = cast;
      return cast;
    }
  } else if (!retained && keysMatch) {
    const budget = options.recomputeBudget;
    if (budget && typeof budget.remaining === 'number') {
      if (budget.remaining <= 0) return castChunkMetrics(memo.nearest, opaque, submitted, options);
      budget.remaining -= 1;
    }
  }
  const nextMemo = memo || { nearest: {} };
  const captureBounds = retained && versioned && !boundsMatch;
  const bounds = captureBounds ? (nextMemo.bounds || (nextMemo.bounds = {})) : null;
  const nearest = writeNearestSubmittedInstanceMetrics(chunk, playerX, playerZ, nextMemo.nearest, bounds);
  if (captureBounds) {
    nextMemo.boundsSerial = serial;
    nextMemo.boundsCount = submitted;
  }
  nextMemo.retained = retained;
  nextMemo.serial = serial;
  nextMemo.submitted = submitted;
  nextMemo.opaque = opaque;
  nextMemo.castRadius = options && options.castRadius;
  nextMemo.castRadiusSq = options && options.castRadiusSq;
  nextMemo.light = options && options.light;
  nextMemo.playerX = playerX;
  nextMemo.playerZ = playerZ;
  nextMemo.slack = castVerdictSlack(nearest, options);
  nextMemo.boundsVerdict = undefined;
  chunk.submitPolicyMemo = nextMemo;
  return castChunkMetrics(nearest, opaque, submitted, options);
}

function castChunkMetrics(nearest, opaque, submitted, options) {
  return castShadowVerdict(opaque, submitted, nearest.nearestSq, nearest.nearestAxis,
    options.castRadiusSq, options.castRadius);
}

export function isOpaqueInstancePoolMaterial(material) {
  if (!material) return false;
  if (material.transparent === true) return false;
  if (material.depthWrite === false) return false;
  if (Number.isFinite(material.opacity) && material.opacity < 1) return false;
  return true;
}

function castShadowVerdict(opaque, submittedCount, nearestDistanceSq, nearestAxisDistance, castRadiusSq, castRadius) {
  if (opaque !== true) return false;
  const submitted = Math.max(0, Math.floor(Number(submittedCount) || 0));
  if (submitted <= 0) return false;
  const axis = Number(nearestAxisDistance);
  const axisRadius = Number(castRadius);
  if (nearestAxisDistance != null && Number.isFinite(axis)
    && Number.isFinite(axisRadius) && axisRadius > 0) {
    return axis <= axisRadius;
  }
  const dist = Number(nearestDistanceSq);
  if (!Number.isFinite(dist)) return false;
  const radiusSq = Number(castRadiusSq);
  const limit = Number.isFinite(radiusSq) && radiusSq > 0 ? radiusSq : SHADOW_CAST_RADIUS_SQ;
  return dist <= limit;
}

export function shouldInstanceChunkCastShadow(options = {}) {
  return castShadowVerdict(options.opaque, options.submittedCount, options.nearestDistanceSq,
    options.nearestAxisDistance, options.castRadiusSq, options.castRadius);
}

/**
 * True while the retained submit-policy memo still proves the chunk's current cast
 * verdict for `options` without reading the material or walking submitted instances.
 * Player motion consumes the stored cast slack exactly as submittedChunkCastShadow
 * does; a spent slack, changed player/light/cast radius, changed submitted set or a
 * matrix write invalidates the candidate and forces applyInstanceChunkSubmitPolicy.
 */
export function instanceChunkSubmitPolicyCurrent(chunk, options = {}) {
  if (!chunk || !chunk.mesh) return false;
  if (globalThis.__sfRfx?.retainedChunkShadow === false) return false;
  const memo = chunk.submitPolicyMemo;
  if (!memo || memo.retained !== true || !Number.isSafeInteger(chunk.matrixSerial)) return false;
  const submitted = chunk.visibleIndices ? chunk.visibleIndices.size : 0;
  if (submitted <= 0 || memo.submitted !== submitted) return false;
  if (memo.serial !== (chunk.matrixSerial || 0)) return false;
  if (memo.castRadius !== (options && options.castRadius)
      || memo.castRadiusSq !== (options && options.castRadiusSq)
      || memo.light !== (options && options.light)) return false;
  const material = (chunk.pool && chunk.pool.material) || chunk.mesh.material;
  if (memo.material !== undefined
      && (memo.material !== material || memo.materialVersion !== material.version)) return false;
  const playerX = Number(options && options.playerX) || 0;
  const playerZ = Number(options && options.playerZ) || 0;
  const dx = playerX - memo.playerX;
  const dz = playerZ - memo.playerZ;
  const moved = Math.sqrt(dx * dx + dz * dz);
  if (moved === 0) return true;
  if (moved < Math.abs(memo.slack)) {
    memo.slack -= Math.sign(memo.slack) * moved;
    memo.playerX = playerX;
    memo.playerZ = playerZ;
    return true;
  }
  return false;
}

// The packed prefix is in scene space. Cull before publishing dirty ranges:
// Three's own frustum test happens too late for the dynamic upload owner.
// Camera motion and lamp colour changes can reuse the exact same sphere.
export function syncPackedChunkView(chunk, options, count = chunk.mesh.count) {
  const mesh = chunk.mesh;
  let visible = count > 0;
  if (visible && chunk.dynamicBufferOwner && options.frustum
      && (!mesh.castShadow || options.light === 'shadow-off')) {
    if (chunk.boundSerial !== chunk.matrixSerial || !mesh.boundingSphere) {
      mesh.computeBoundingSphere();
      chunk.boundSerial = chunk.matrixSerial;
    }
    visible = options.frustum.intersectsSphere(mesh.boundingSphere);
  }
  if (visible === mesh.visible) return false;
  mesh.visible = visible;
  return true;
}

/**
 * Apply submit-side shadow + frustum policy to one authored instance chunk.
 * Returns true when mesh flags or bounds changed.
 */
export function applyInstanceChunkSubmitPolicy(chunk, options = {}) {
  if (!chunk || !chunk.mesh) return false;
  const mesh = chunk.mesh;
  const submitted = chunk.visibleIndices ? chunk.visibleIndices.size : 0;
  const nextCount = Number.isFinite(Number(options.count))
    ? Math.max(0, Number(options.count))
    : Math.max(0, mesh.count || 0);
  let changed = false;

  const material = (chunk.pool && chunk.pool.material) || mesh.material;
  const opaque = isOpaqueInstancePoolMaterial(material);
  const retained = globalThis.__sfRfx?.retainedChunkShadow !== false;
  const nextCast = retained && (!opaque || submitted === 0)
    ? false : submittedChunkCastShadow(chunk, options, submitted, opaque, retained);
  if (chunk.submitPolicyMemo) {
    chunk.submitPolicyMemo.material = material;
    chunk.submitPolicyMemo.materialVersion = material.version;
  }
  if (mesh.castShadow !== nextCast) {
    mesh.castShadow = nextCast;
    changed = true;
  }

  if (syncPackedChunkView(chunk, options, nextCount)) changed = true;

  if (!chunk.dynamicBufferOwner && nextCount > 0 && options.refreshBounds === true && typeof mesh.computeBoundingSphere === 'function') {
    mesh.computeBoundingSphere();
    if (mesh.frustumCulled !== true) {
      mesh.frustumCulled = true;
      changed = true;
    }
  } else if ((chunk.dynamicBufferOwner || nextCount <= 0) && mesh.frustumCulled !== false) {
    mesh.frustumCulled = false;
    changed = true;
  }

  return changed;
}
