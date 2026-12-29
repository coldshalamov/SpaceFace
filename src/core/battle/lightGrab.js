// Where the Rope, telekinesis and the kill owner find the light rows they can take hold of. The battle system
// binds its own answerer per run state; this file imports nothing, so anyone may ask without a cycle.
const BOUND = new WeakMap();

export function bindLightGrab(state, bodies) { if (state) BOUND.set(state, bodies); }
export function unbindLightGrab(state, bodies) {
  if (state && BOUND.get(state) === bodies) BOUND.delete(state);
}

/** null until the battle system has started on this state (menus, the page side of the worker, unit fixtures). */
export function lightGrabOf(state) { return (state && BOUND.get(state)) || null; }

// ---- a swarm body as something to aim at ---------------------------------------------------------------------
// Rows are not in state.entities, so everything that locks, marks or seeks by id asks here. In the simulation
// the battle table answers; on the drawing page (which has no table) render.rowBody reads the drawn picture.
export const isRowId = (id) => typeof id === 'string' && id.startsWith('light:');
export const rowBody = (state, id) => (isRowId(id)
  ? lightGrabOf(state)?.aim(id) || state.render?.rowBody?.(id) || null : null);
export const bodyOf = (state, id) => state?.entities?.get?.(id) || rowBody(state, id);
