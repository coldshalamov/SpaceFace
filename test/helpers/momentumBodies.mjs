
export function rockEntity(id, mass) {
  const rock = bodyEntity(id, 1, mass, { x: 0, z: 0 });
  rock.type = 'asteroid';
  rock.pos = { x: 0, z: 0 };
  rock.maxSpeed = 0;
  rock.combatSpeed = 0;
  return rock;
}

export function bodyEntity(id, team, mass, vel) {
  return {
    id,
    type: 'ship',
    alive: true,
    team,
    collides: true,
    pos: { x: id * 20, z: 0 },
    vel: { x: vel.x, z: vel.z },
    rot: 0.35,
    angVel: 0.12,
    radius: 10,
    mass,
    maxSpeed: 180,
    hull: 200,
    hullMax: 200,
    shield: 0,
    shieldMax: 0,
    armorHp: 0,
    armorMax: 0,
    armorFlat: 0,
    cap: 100,
    capMax: 100,
    capRegen: 5,
    lastDamageT: -1e9,
    flags: {},
    physicsBody: {
      schemaVersion: 1,
      radius: 10,
      mass,
      inertiaY: mass * 4,
      dynamic: true,
      ccd: true,
      material: 'ship',
      revision: 0,
    },
    data: {
      derived: { damageReductionMult: 1 },
      combatProfileId: 'combat_profile_standard_ship',
    },
  };
}
