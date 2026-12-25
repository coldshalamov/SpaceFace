// Shared geometry and instance upload receipts, scoped to the live WebGL context.


/**
 * Context generation of every geometry residency stamp. A WebGL context loss increments it:
 * stamps written against the dead context keep their flag for diagnostics but no longer satisfy
 * `admitGeometry`/`hasUnresidentGeometry`, including geometry parked off-scene that the restore
 * pass never re-uploads. The driver and a real draw stamp the live generation.
 */
let residencyContextGeneration = 0;

export function currentResidencyContextGeneration() {
  return residencyContextGeneration;
}

export function invalidateResidencyContextGeneration() {
  residencyContextGeneration += 1;
  return residencyContextGeneration;
}

/** Whether this geometry's buffers belong to the CURRENT GL context. */
export function geometryGpuResident(geometry) {
  const data = geometry && geometry.userData;
  if (!data || data.spacefaceGpuResident !== true) return false;
  const stamped = data.sfGpuResidentGeneration;
  // Legacy stamps (pre-generation) are only trusted before the first context loss.
  if (!Number.isFinite(stamped)) return residencyContextGeneration === 0;
  return stamped === residencyContextGeneration;
}

/**
 * A GPU receipt for one geometry in the CURRENT residency context generation. After a context
 * loss the generation moves, so a receipt minted before it can never satisfy
 * `gpuReceiptIsCurrent` again (LOAD-16 stale-receipt rejection).
 */
export function gpuReceiptForGeometry(geometry) {
  return {
    contextEpoch: residencyContextGeneration,
    resident: geometryGpuResident(geometry),
  };
}

export function gpuReceiptIsCurrent(receipt) {
  return !!receipt && receipt.contextEpoch === residencyContextGeneration;
}

/** Record a real upload/draw proof on the current context generation. */
export function stampGeometryGpuResident(geometry) {
  if (!geometry) return false;
  const data = geometry.userData || (geometry.userData = {});
  data.spacefaceGpuResident = true;
  data.sfGpuResidentGeneration = residencyContextGeneration;
  return true;
}

function instanceCapacity(object) {
  const matrix = object && object.instanceMatrix;
  return Math.max(0, Number(matrix && matrix.count) || 0);
}

/**
 * Per-instance proof: the instance buffer bytes that reached this context, keyed by its capacity
 * and attribute version. Count growth WITHIN proven capacity needs no upload; a new/replaced
 * instance buffer does. `__sfInstanceResidentCount` stays as the legacy alias for the proven
 * capacity (not the live draw count — comparing live counts held every spawning pool).
 */
export function stampInstanceResidency(object) {
  if (!object || object.isInstancedMesh !== true) return false;
  const capacity = instanceCapacity(object);
  const version = Number(object.instanceMatrix && object.instanceMatrix.version) || 0;
  object.__sfInstanceResidentCount = capacity;
  object.__sfInstanceResidentCapacity = capacity;
  object.__sfInstanceResidentVersion = version;
  // The proof is a fact about one GL buffer: the attribute it covers, in this context.
  object.__sfInstanceResidentAttribute = object.instanceMatrix || null;
  object.__sfInstanceColorAttribute = object.instanceColor || null;
  object.__sfInstanceColorVersion = object.instanceColor?.version || 0;
  object.__sfInstanceResidentGeneration = residencyContextGeneration;
  if (object.__sfInstanceResidentDisposeHook !== true && typeof object.addEventListener === 'function') {
    object.__sfInstanceResidentDisposeHook = true;
    // InstancedMesh.dispose() deletes the instance buffer without replacing the attribute.
    object.addEventListener('dispose', clearInstanceResidency);
  }
  return true;
}

function clearInstanceResidency(event) {
  const object = event && event.target ? event.target : event;
  if (!object) return;
  object.__sfInstanceResidentCount = 0;
  object.__sfInstanceResidentCapacity = 0;
  object.__sfInstanceResidentVersion = 0;
  object.__sfInstanceResidentAttribute = null;
  object.__sfInstanceColorAttribute = null;
  object.__sfInstanceColorVersion = 0;
}

/**
 * Why an instanced drawable's instance buffer would upload inside this draw, or null when the
 * proven capacity covers the draw. Version growth on an already-presented pool is a content
 * update (the owner rewrote matrices), not an admission miss; holding those was the 188-blink
 * failure. Capacity growth is always unready.
 */
export function instanceResidencyReason(object) {
  if (!object || object.isInstancedMesh !== true || !object.instanceMatrix) return null;
  const capacity = instanceCapacity(object);
  const version = Number(object.instanceMatrix.version) || 0;
  let provenCapacity = Number(object.__sfInstanceResidentCapacity);
  const provenVersion = Number(object.__sfInstanceResidentVersion);
  // A replaced attribute or a restored context has no buffer behind the old proof.
  const provenAttribute = object.__sfInstanceResidentAttribute;
  const provenGeneration = object.__sfInstanceResidentGeneration;
  if ((provenAttribute != null && provenAttribute !== object.instanceMatrix)
      || (provenGeneration != null && provenGeneration !== residencyContextGeneration)) provenCapacity = 0;
  if (!Number.isFinite(provenCapacity)) return capacity > 0 ? 'instanced-capacity' : null;
  if (capacity > provenCapacity) return 'instanced-capacity';
  if (Number.isFinite(provenVersion) && version > provenVersion
      && object.__sfPresentedOnce !== true) return 'instanced-version';
  return null;
}

/**
 * Root protection is a subtree latch: the player, forceRender and neverCull roots are exempt from
 * residency hiding. They admit inline/fail-open instead, because a protected body may never be
 * blanked by a measurement lane. Pooled reuse clears the latch at bind/cancel.
 */
/**
 * Why a PRESENTED draw of this instanced drawable must wait, or null. Only a buffer the GPU
 * does not hold at this capacity waits. A matrix rewrite inside proven capacity is a
 * bufferSubData of live content: every pool pays it every frame, and holding it hid whole
 * pools in a hold -> proof -> rewrite -> hold loop until the 600 ms fail-open (42k refusals
 * in one Swarm round). The off-screen census keeps the stricter `instanceResidencyReason`.
 */
export function instanceDrawHoldReason(object) {
  const reason = instanceResidencyReason(object);
  return reason === 'instanced-version' ? null : reason;
}

function subjectRoots(subjects) {
  return Array.isArray(subjects) ? subjects : [subjects];
}

// The cook's ordinary subject list overlaps: [scene, ...rootsAlreadyInScene] (flight cook upload,
// program table and shadow warm, the survival depth sweep's [scene, livingHull]). Every census
// here dedupes its results, so a second walk of a listed root that an earlier walk already
// passed through adds no texture, drawable or caster, only node visits and the frame-paced
// yields they trigger. A root is skipped only after this walk has actually visited it: no
// ancestry is assumed, so a detached, reparented or not-yet-reached root still gets its own walk,
// and the first-visit order of every result is unchanged.
function listedRootCoverage(roots) {
  if (!Array.isArray(roots) || roots.length < 2) return null;
  const listed = new Set();
  for (const root of roots) {
    if (root && root.isTexture !== true && typeof root.traverse === 'function') listed.add(root);
  }
  return listed.size > 1 ? { listed, covered: new Set() } : null;
}

export { subjectRoots, listedRootCoverage };
