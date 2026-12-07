// Drop an entity's mesh references when the mesh it points at is the one being retired.
// This module imports nothing on purpose: the simulation worker reaches it through the
// representative combat actors, and a source-served module worker has no import map, so any
// path from here to 'three' stops the worker from loading (Swarm then never launches).
export function clearEntityMeshReference(entity, mesh) {
  if (!entity) return;
  if (entity.mesh === mesh) entity.mesh = null;
  if (entity.view && entity.view.root === mesh) entity.view = null;
}
