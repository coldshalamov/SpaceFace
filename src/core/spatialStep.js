// Live grid identity and mid-step additions. Membership changes do not need to build a grid.


const STEP_QUERIES = new WeakMap();
const NO_BODIES = Object.freeze([]);

function addSupplement(query, body, fresh = false) {
  const shot = body.type === 'projectile';
  const current = shot ? query.shots.spawned : query.spawned;
  // Spawn observers also report births already published by core. A new
  // object has no old grid slot, even if it recycled a previous occupant's ID.
  if (!fresh) {
    if (current.has(body)) return;
    const previous = shot ? query.spawned : query.shots.spawned;
    if (!previous.delete(body)) query.mayOverlap = true;
  }
  current.add(body);
}

function currentGrid(state) {
  const query = STEP_QUERIES.get(state);
  return query && query.tick === state.tick && query.source === (state.entityList || NO_BODIES) ? query : null;
}

export function recordStepSpatialSpawn(state, body, fresh = false) {
  const query = currentGrid(state);
  if (query) addSupplement(query, body, fresh);
}

export { STEP_QUERIES, NO_BODIES, addSupplement, currentGrid };
