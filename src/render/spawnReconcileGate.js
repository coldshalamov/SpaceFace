// Does a spawn batch owe the renderer a mesh reconcile?
//
// The reconcile pass walks every live body and every presentation entity to release dead bodies
// and queue missing ones. Every 'entity:spawnedBatch' used to arm it, and in a fight almost every
// batch is bolts: an energy-card projectile is drawn by the shot cards and never gets a body, so
// arming the pass for it re-ran the whole walk with nothing to find (bind-on-change, doc 23 T3).
//
// A batch arms the pass only when at least one spawned entity could need a body from it. The
// answer is spawn-static (the same rule enqueueMeshBuildCandidate applies before it queues a
// build) and anything this module cannot read is treated as needing one:
//   - no receipt list, an empty or malformed receipt, an id that resolves to nothing  -> arm
//   - an entity already dead, flagged _noMesh, or a projectile the shot cards draw   -> no body owed
// Deaths never came through here (entity:destroyed releases its own body) and the residency
// poll still re-reads the world at its own fixed rate, so a skipped batch loses no healing.
import { projectileSkipsVisualFactoryMesh } from './weapons/recipes.js';

/** True when this spawned entity can never be given a body by the reconcile pass. */
export function spawnedEntityOwesNoMesh(entity, skipsMesh = projectileSkipsVisualFactoryMesh) {
  if (!entity || typeof entity !== 'object') return false;
  if (entity.alive === false || entity._noMesh === true) return true;
  // A projectile that does not name its weapon cannot be classified: it reads as needing a body.
  return entity.type === 'projectile' && !!entity.data && entity.data.weaponId != null && skipsMesh(entity) === true;
}

/** True when the batch must arm the mesh reconcile pass. */
export function spawnBatchNeedsMeshReconcile(state, payload, skipsMesh = projectileSkipsVisualFactoryMesh, admit = null) {
  const receipts = payload && payload.receipts;
  if (!Array.isArray(receipts) || receipts.length === 0) return true;
  const entities = state && state.entities;
  let reconcile = false;
  for (let i = 0; i < receipts.length; i++) {
    const receipt = receipts[i];
    if (!receipt) { reconcile = true; continue; }
    // The live entity table is the truth (a worker receipt carries a copy); the receipt's own
    // entity is only read when there is no table row.
    const entity = (receipt.id != null && entities && typeof entities.get === 'function' ? entities.get(receipt.id) : null)
      || receipt.entity;
    if (!entity) { reconcile = true; continue; }
    if (spawnedEntityOwesNoMesh(entity, skipsMesh)) continue;
    if (!admit) return true;
    // Never short circuit a mixed batch. A missing receipt at the front must
    // not defer a heavy hull at the back until the residency poll.
    if (admit(entity) !== true) reconcile = true;
  }
  return reconcile;
}
