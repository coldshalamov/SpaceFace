export const DT = 1 / 60;

export function involves(receipt, id) {
  return receipt.aId === id || receipt.bId === id;
}

export function makeCraft(id, pose) {
  const radius = 6;
  const mass = 24;
  return {
    id,
    type: 'ship',
    alive: true,
    isPlayer: pose.isPlayer === true,
    radius,
    mass,
    combatSpeed: 100,
    maxSpeed: 100,
    pos: { x: pose.x, z: pose.z },
    vel: { x: pose.vx || 0, z: pose.vz || 0 },
    rot: 0,
    angVel: 0,
    physicsBody: {
      schemaVersion: 1,
      radius,
      mass,
      inertiaY: 48,
      dynamic: true,
      ccd: true,
      revision: 0,
    },
    data: { defId: 'ship_kestrel' },
  };
}

export function makeRock(id, pose) {
  return {
    id,
    type: 'asteroid',
    alive: true,
    radius: 10,
    mass: 1_000_000,
    pos: { x: pose.x, z: pose.z },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    physicsBody: {
      schemaVersion: 1,
      radius: 10,
      mass: 1_000_000,
      inertiaY: 1_000_000,
      dynamic: false,
      ccd: false,
      revision: 0,
    },
    data: {},
  };
}
