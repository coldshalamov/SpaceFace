// One bind per (entity, life, body, appearance, world).
//
// _bindPresentationMesh is the full "this body now draws that entity" step: identity stamps, the
// submit lane, residency holds, the hit-flash warm (a walk of the whole hull) and a cull-radius
// measure. The mesh reconcile pass used to run it for every live body on every pass, and a fight
// keeps that pass running (every spawn batch re-arms it), so a settled hull was re-bound many
// times a second for no change.
//
// This module remembers what a completed bind was made from. The reconcile pass asks
// presentationBindIsCurrent() first and skips the bind when every input is still the same. The
// presentation world's own tables stay the truth for "is it bound at all" (an unbind, a retire,
// a doomed row or a transfer to another owner all read as not current there), so the memo only
// has to carry the inputs the world does not track. Every one of those is listed in STAMP_FIELDS
// below and has its own case in test/presentation-bind-memo.test.mjs:
//
//   entity object, occupant life         a new occupant of a reused id, a packet row replacing a mirror
//   slot generation                      the row was retired and re-allocated
//   world enter serial, sector           a sector change or re-entry
//   admission run, context restore       Again / a new run, a lost-and-restored GPU context
//   packet epoch                         the combat packet rotated
//   player id, forceRender, neverCull    the protected-root answer
//   authored state, composition, root    load completion and any authored commit that swaps the body's
//                                        content in place (partsLibrary re-stamps these). A LOD level
//                                        flip does not go through bind at all: partsLibrary clears
//                                        _appliedLodLevel itself and the view sync re-applies it.
//   hull object, recipe key, revision    a rebuilt ship, a changed fit
//   root material, child count           the submit lane, parts attached or removed in place
//
// A body that is not parented yet is never current: its bind still owes the residency hold.
// Kinds whose bind reads state that changes without any stamp above (the player's living hull, a
// nemesis hull, machinery, cargo restore keys, field rocks) are never remembered at all: the
// caller passes memoable = false for them and they bind as before.

const memos = new WeakMap();

const scratch = {
  entity: null, life: null, slotGeneration: 0, enterSerial: null, sector: null, admission: null,
  context: null, epoch: null, playerId: null, forceRender: false, neverCull: false,
  assetState: null, composition: null, visualRoot: null, hull: null, recipeKey: null,
  shipRecipeKey: null, revision: null, material: null, children: 0,
};
const STAMP_FIELDS = Object.freeze(Object.keys(scratch));

function fillStamp(out, state, world, slot, entity, mesh) {
  const data = mesh.userData || null;
  const render = state && state.render;
  const actors = render && render.combatActors;
  const flags = entity.flags;
  out.entity = entity;
  out.life = entity.occupantGeneration ?? null;
  out.slotGeneration = world.slotGenerations ? world.slotGenerations[slot] : 0;
  out.enterSerial = state && state.world ? state.world.enterSerial ?? null : null;
  out.sector = state && state.world ? state.world.currentSectorId ?? null : null;
  out.admission = render ? render.admissionRunGeneration ?? null : null;
  out.context = state ? state.contextRestoreSeq ?? null : null;
  out.epoch = actors && actors.active === true ? actors.epoch ?? null : null;
  out.playerId = state ? state.playerId ?? null : null;
  out.forceRender = !!(flags && flags.forceRender === true);
  out.neverCull = !!(flags && flags.neverCull === true);
  out.assetState = data ? data.authoredAssetState ?? null : null;
  out.composition = data ? data.authoredCompositionId ?? null : null;
  out.visualRoot = data ? data.authoredVisualRoot ?? null : null;
  out.hull = data ? data.hull ?? null : null;
  out.shipRecipeKey = data ? data.presentationShipRecipeKey ?? null : null;
  out.recipeKey = entity.visualRecipe ? entity.visualRecipe.key ?? null : null;
  out.revision = entity.appearanceRevision ?? null;
  out.material = mesh.material ?? null;
  out.children = mesh.children ? mesh.children.length : 0;
  return out;
}

function boundSlot(world, entity, mesh, handleScratch) {
  if (!world || typeof world.handleForEntityId !== 'function') return -1;
  const handle = world.handleForEntityId(entity.id, handleScratch);
  if (!handle || handle.slot == null) return -1;
  const slot = handle.slot;
  // A world without the liveness and ownership tables cannot prove a bind: never remembered.
  if (!world.alive || !world.meshRefs || world.alive[slot] !== 1) return -1;
  if (world.doomed && world.doomed[slot] === 1) return -1;
  if (world.meshRefs[slot] !== mesh) return -1;
  if (!world.boundEntityRefs || world.boundEntityRefs[slot] !== entity) return -1;
  return slot;
}

/** Record a completed bind. memoable = false (or a bind that is not in the world) forgets it. */
export function notePresentationBind(owner, entity, mesh, memoable = true) {
  if (!mesh) return false;
  if (memoable !== true || !owner || !entity) { memos.delete(mesh); return false; }
  const slot = boundSlot(owner._presentationWorld, entity, mesh, owner._presentationHandleScratch);
  if (slot < 0) { memos.delete(mesh); return false; }
  let memo = memos.get(mesh);
  if (!memo) { memo = { ...scratch }; memos.set(mesh, memo); }
  fillStamp(memo, owner.state, owner._presentationWorld, slot, entity, mesh);
  return true;
}

/** True when this body is bound to this entity and nothing its bind was made from has changed. */
export function presentationBindIsCurrent(owner, entity, mesh) {
  if (!owner || !entity || !mesh) return false;
  const memo = memos.get(mesh);
  if (!memo || memo.entity !== entity) return false;
  if (!mesh.parent) return false;
  if (entity.mesh !== mesh) return false;
  const data = mesh.userData;
  if (!data || data.presentationEntityId !== entity.id) return false;
  const world = owner._presentationWorld;
  const slot = boundSlot(world, entity, mesh, owner._presentationHandleScratch);
  if (slot < 0) return false;
  const now = fillStamp(scratch, owner.state, world, slot, entity, mesh);
  let same = true;
  for (let i = 0; i < STAMP_FIELDS.length; i++) {
    const field = STAMP_FIELDS[i];
    if (memo[field] !== now[field]) { same = false; break; }
  }
  // The scratch must not keep a dead entity, hull or material alive between calls.
  scratch.entity = null; scratch.hull = null; scratch.material = null;
  return same;
}

/** Drop what is remembered for a body (tests, and any caller that edits a bound body in place). */
export function forgetPresentationBind(mesh) {
  return mesh ? memos.delete(mesh) : false;
}

export const PRESENTATION_BIND_STAMP_FIELDS = STAMP_FIELDS;
