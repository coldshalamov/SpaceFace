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

/** Pure picks for powers that can take ships and wrecks. The page has only the drawn pair. */
export function grabbableRow(state, id) {
  const rows = lightGrabOf(state);
  if (rows) return rows.record(id);
  const drawn = rowBody(state, id);
  return drawn && !drawn.brood ? drawn : null;
}

export function grabbableRowsNear(state, pos, radius, out, options) {
  const rows = lightGrabOf(state);
  if (rows) rows.near(pos, radius, out, options);
  else state.render?.rowsNear?.(pos, radius, out, options);
  return out;
}

// Instanced ships and wrecks have no individual mesh to raycast. A row covering
// the hand beats a mesh near miss. Keep the wider pickup only on empty ground.
const POINT_SLACK_WU = 16;
const POINT_QUERY = Object.freeze({ limit: Infinity, drawn: true });
export function lightAtPointer(point, picked, near, scratch) {
  if (!Number.isFinite(point?.x) || !Number.isFinite(point?.z)) return picked;
  if (picked?.pos && Math.hypot(picked.pos.x - point.x, picked.pos.z - point.z) <= (picked.radius || 0)) return picked;
  scratch.length = 0;
  near(point, POINT_SLACK_WU, scratch, POINT_QUERY);
  let best = picked, edge = picked ? 0 : POINT_SLACK_WU, offset = Infinity;
  for (const row of scratch) {
    const d = Math.hypot(row.pos.x - point.x, row.pos.z - point.z);
    const miss = Math.max(0, d - row.radius);
    if (miss < edge || (miss === edge && d < offset)) {
      best = row; edge = miss; offset = d;
    }
  }
  return best;
}
