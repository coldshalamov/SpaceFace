// New ordinary-NPC propulsion belongs to a currently presented hull. This is not an
// authored-asset gate: visible procedural hulls use the same ownership contract.
export const NPC_PROPULSION_ANCESTOR_LIMIT = 64;

export function npcPropulsionVisible(state, entity, scene) {
  // Player propulsion and unrelated effect types retain their existing admission policies.
  if (!entity || (entity.type !== 'ship' && entity.type !== 'drone') || entity.id === state?.playerId) return true;
  if (!entity.alive || state?.entities?.get?.(entity.id) !== entity) return false;
  if (!scene || scene !== state?.render?.scene) return false;
  let node = entity.mesh;
  for (let depth = 0; node && depth < NPC_PROPULSION_ANCESTOR_LIMIT; depth++) {
    if (node.visible === false) return false;
    if (node === scene) return true;
    node = node.parent;
  }
  // Missing/detached/wrong-scene roots and malformed or excessively deep chains
  // cannot prove ownership. Never traverse siblings or inspect asset readiness.
  return false;
}

// Who fires this hull's manoeuvring jets. A presented, undocked NPC ship whose flight frame carries
// applied thrust gets them from the thruster allocator (vfx._updateEnemyAllocatedThrusters) in its
// engine family's own jets, so any other picture of the same nozzle is a second writer. A row copied
// from the sim worker has no flight frame: the allocator is silent there and the observed-motion puff
// stays its only side jet. `excluded` is for hulls the allocation pass leaves alone.
export function npcControlJetsAllocated(state, entity, scene, excluded = false) {
  const frame = entity?._flightFrame;
  if (!frame || !(Number.isFinite(frame.actuators?.reverse) || frame.acceleration)) return false;
  return !excluded && entity.type === 'ship' && entity.id !== state?.playerId
    && !entity.flags?.docked && npcPropulsionVisible(state, entity, scene);
}
