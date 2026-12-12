import { createSimulation } from '../../src/core/sim.js';
import { save } from '../../src/save/saveSystem.js';
import { cargo } from '../../src/systems/cargo.js';
import { missions } from '../../src/systems/missions.js';
import { SECTORS } from '../../src/data/sectors.js';

export function takeCheckpointTow({ jobs, state }) {
  const sector = SECTORS.find(s => s.id === 'sector_helios_prime');
  const origin = sector.stations.find(s => s.id === 'station_helios');
  const offer = jobs._rollOffer('tow_recovery', { ...origin, sectorId: sector.id },
    () => 0.25, jobs._epoch(), 0, { attachConditions: false });
  Object.assign(offer, { destSectorId: 'sector_ceres_belt', destStationId: 'station_ceres', collateral_cr: 0 });
  state.missions.boards[origin.id] = { refreshEpoch: 0, slots: [offer] };
  if (!jobs.acceptMission(offer.id)) throw Error('Tow rejected');
  const m = state.missions.active.find(row => row.type === offer.type);
  jobs.trackMission(m.id);
  return m;
}

/** Real save/load + isolated slot storage. A second flight can open the first one's slots. */
export function checkpointFlight(t, extra = [], slots = new Map()) {
  const old = globalThis.localStorage;
  globalThis.localStorage = {
    get length() { return slots.size; },
    key: i => [...slots.keys()][i] ?? null,
    getItem: key => slots.get(key) ?? null,
    setItem: (key, value) => slots.set(key, String(value)),
    removeItem: key => slots.delete(key),
  };
  const sim = createSimulation({ seed: 4826, updateOrder: [],
    systems: [cargo, missions, ...extra, save].map(system => Object.create(system)) });
  t.after(() => {
    sim.dispose();
    if (old === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = old;
  });
  const { state } = sim;
  state.mode = 'flight';
  state.simTime = 300;
  state.meta.playtimeS = 300;
  state.world.currentSectorId = 'sector_helios_prime';
  state.player.credits = state.economy.credits = 2000;
  state.playerId = sim.spawn({
    type: 'ship', team: 0, isPlayer: true, factionId: 'faction_free',
    pos: { x: 50, z: 10 }, vel: { x: 0, z: 0 }, radius: 9, mass: 18,
    hull: 100, hullMax: 100, data: { defId: 'ship_kestrel' },
  }).id;
  Object.assign(state.player.cargo, { capMass: 100, capVolume: 100 });
  return { sim, state, slots, save: sim.registry.get('save'), jobs: sim.registry.get('missions'),
    cargo: sim.registry.get('cargo') };
}
