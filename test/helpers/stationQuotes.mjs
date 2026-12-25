import { economy } from '../../src/systems/economy.js';

export const SID = 'station_helios';
export const IRON = 'cmdty_ore_iron';

function makeBus() {
  const handlers = new Map();
  return {
    on(e, h) { const l = handlers.get(e) || []; l.push(h); handlers.set(e, l); },
    off(e, h) { handlers.set(e, (handlers.get(e) || []).filter((x) => x !== h)); },
    emit(e, p) { for (const h of [...(handlers.get(e) || [])]) h(p); },
  };
}

export function boot({ capVolume = 100, usedVolume = 20, credits = 100000, items = {} } = {}) {
  const state = {
    mode: 'flight', simTime: 100, meta: { seed: 83 },
    player: {
      credits,
      cargo: { items: { ...items }, capVolume, usedVolume },
      marketMemory: {}, tradeLedger: [], tradeLots: {},
    },
    economy: {},
    conflicts: {},
    sectorSim: { field: { nodes: {} } },
    world: { currentSectorId: 'sector_helios_prime', sectors: { sector_helios_prime: { owner: 'faction_scn' } } },
    ui: {}, nav: {}, entities: new Map(), entityList: [],
  };
  const econ = { ...economy };
  econ.init({ state, bus: makeBus(), helpers: {}, registry: { get: () => null } });
  econ.newGame();
  return { state, econ };
}
