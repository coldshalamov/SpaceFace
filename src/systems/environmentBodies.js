import { distSqXZ } from '../core/math.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { gatherStepRadius, orderStepBodies } from '../core/spatialQuery.js';

// The live query returns bodies in deterministic ID order. A map-only host
// has no published step roster, so use its current positions directly.
export function dynamicBodiesNear(state, center, radius) {
  const bodies = [];
  if (Array.isArray(state.entityList)) gatherStepRadius(state, center, radius, bodies);
  else {
    const limit = radius * radius;
    state.entities?.forEach(entity => {
      if (entity?.alive !== false && entity?.pos && distSqXZ(entity.pos, center) <= limit) bodies.push(entity);
    });
  }
  let count = 0;
  for (const entity of bodies) {
    if (entity.physicsBody?.dynamic === false || entity.docked === true || entity.data?.docked === true) continue;
    bodies[count++] = entity;
  }
  bodies.length = count;
  return orderStepBodies(state, bodies);
}

export function shove(entity, x, z, source) {
  queuePhysicsImpulse(entity, { x, z }, { source });
}
