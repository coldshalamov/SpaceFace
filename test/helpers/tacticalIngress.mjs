export const DT = 1 / 60;

export function makeShipSpec({ team, x, z, role }) {
  return {
    type: 'ship',
    alive: true,
    collides: true,
    radius: 12,
    mass: 32,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    rot: 0,
    team,
    factionId: team === 0 ? 'faction_free' : 'faction_vael',
    hull: 150,
    hullMax: 150,
    armorHp: 40,
    armorMax: 40,
    armorFlat: 2,
    shield: 60,
    shieldMax: 60,
    cap: 100,
    capMax: 100,
    capRegen: 8,
    data: { role, combatProfileId: 'combat_profile_standard_ship' },
  };
}

export function step(h, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    h.core.preStep(DT, h.state);
    h.aiEncounter.update(DT, h.state);
  }
}

export function eventsOf(h, name) {
  return h.busEvents.filter((e) => e.event === name);
}
