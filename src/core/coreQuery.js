import { queryStepRadius } from './spatialQuery.js';

export const CORE_FLAGS = Object.freeze({ SHIP: 1, PROJECTILE: 2, PLAYER: 4, WRECK: 8, PYLON: 16, PART: 32 });

function flagsFor(state, entity) {
  let flags = entity.type === 'ship' || entity.type === 'drone' ? CORE_FLAGS.SHIP
    : entity.type === 'projectile' ? CORE_FLAGS.PROJECTILE
      : entity.type === 'wreck' ? CORE_FLAGS.WRECK : 0;
  if (flags && (entity.isPlayer === true || entity.id === state.playerId)) flags |= CORE_FLAGS.PLAYER;
  return flags;
}

// The step grid returns current poses in ascending entity-id order.
export function queryEntities(state, x, z, radius, out = [], flagMask = 0) {
  queryStepRadius(state, { x, z }, radius, out);
  let write = 0;
  for (let i = 0; i < out.length; i++) {
    const entity = state.entities?.get(out[i].id);
    if (!entity || entity.alive === false) continue;
    let flags = flagsFor(state, entity);
    if ((flagMask & CORE_FLAGS.PYLON) && entity.type === 'fieldEmitter' && entity.data?.shieldPylonEndpoint === true) flags |= CORE_FLAGS.PYLON;
    // Station-part bodies (fh2-u-station-parts): a beam target like a pylon endpoint — the part
    // flag is granted only to queries that ask for it (the beam sweep), never to ship lanes.
    if ((flagMask & CORE_FLAGS.PART) && entity.data?.stationPartId) flags |= CORE_FLAGS.PART;
    if (flags && (!flagMask || (flags & flagMask))) out[write++] = entity;
  }
  out.length = write;
  return out;
}

export function queryRadiusIds(state, x, z, radius, out = []) {
  queryEntities(state, x, z, radius, out);
  for (let i = 0; i < out.length; i++) out[i] = out[i].id;
  return out;
}

export function rowDistance(state, id, x, z) {
  const entity = state.entities?.get(id);
  if (!entity || entity.alive === false || !entity.pos || !flagsFor(state, entity)) return null;
  return Math.hypot(entity.pos.x - x, entity.pos.z - z);
}
