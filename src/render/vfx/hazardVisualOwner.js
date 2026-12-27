import { occupantLifeOf } from '../../core/entity.js';

// A mode arrives on edges only. Preserve it through a visual rebuild of the same
// occupant, without serializing a simulation reference into Three's userData.
const owners = new WeakMap();

export function bindHazardOwner(root, entity) {
  owners.set(root, occupantLifeOf(entity) ?? entity);
}

// The caller already matched the entity id. Unstamped bodies require object identity.
export function sameHazardOwner(root, entity) {
  return !!entity && entity.alive !== false && owners.get(root) === (occupantLifeOf(entity) ?? entity);
}
