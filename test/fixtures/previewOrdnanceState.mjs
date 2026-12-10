// Fixture GameState for the ordnance adapter tests (the 47-A opening: a charge aboard, two
// armed, the Gyre holding a ball, a cloak fitted). Moved here from the retired ORRERY flight
// preview (src/ui/orrery/flightPreview.js), which was bench-only proof code; the live adapter
// (hudAdapter.readOrdnanceModel) reads the same fields the rail reads.
export function previewOrdnanceState() {
  const hull = { id: 1, alive: true, type: 'ship', cap: 80, capMax: 100, pos: { x: 0, z: 0 }, flags: {}, data: { impulseCharges: { throwCdT: 0 } } };
  const armedCharges = [1, 2].map((n) => ({ id: 10 + n, alive: true, type: 'charge', data: { ownerId: 1, armed: true } }));
  return {
    mode: 'flight', playerId: 1, simTime: 100, tick: 6000,
    entities: new Map([[1, hull]]), entityList: [hull, ...armedCharges],
    settings: {}, runtime: { features: { massline2: { enabled: true, cloak: true } } },
    player: {
      cargo: { items: { cmdty_impulse_charge: 3 } }, massSeed: { cooldownUntil: 0 }, tether: { active: true },
      activeShipIndex: 0, ownedShips: [{ fittings: ['wpn_pulse_laser_s', 'mod_cloak_mk1'] }],
    },
    fields: { cooldowns: { well: 100.8 }, coneActive: false },
    gyreSnare: { phase: 'holding', liveBalls: 0 },
    massline2: { cloak: { available: true, active: false, energy: 0.8, radius: 320, baseRadius: 320 } },
    bombs: { selectedId: 'bomb_frag', rack: { cells: [{ id: 'bomb_frag', count: 4 }] } },
  };
}
