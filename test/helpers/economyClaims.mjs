import { createBus } from '../../src/core/eventBus.js';
import { economy } from '../../src/systems/economy.js';
import { claims as claimsBase } from '../../src/systems/claims.js';

export function makeEconHost() {
  const econ = Object.create(economy);
  econ.state = {
    meta: { seed: 47 },
    simTime: 1000,
    player: {},
    entities: new Map(),
    economy: {
      markets: {},
      cycles: {},
      econEvents: [],
      econClock: { accumulator: 0, lastTickT: 0, ticksElapsed: 0 },
      marketIntel: {},
      rngSeed: 123,
    },
  };
  econ.bus = createBus();
  econ._nextEventId = 1;
  econ._eventAccumulator = 0;
  econ._installRngFunction();
  return econ;
}

export function makeClaimsHost() {
  const sys = { ...claimsBase };
  sys.state = {
    meta: { seed: 5 },
    simTime: 100,
    player: { credits: 1000000 },
    entities: new Map(),
    entityList: [],
    world: { currentSectorId: 'sector_a' },
    claims: {
      bodies: [{
        id: 'b1',
        owned: true,
        modules: [],
        spec: {
          id: 'spec_bastion',
          status: 'active',
          upkeepDebt: 0,
          store: { input: {}, output: {} },
          receipts: [],
          totals: {},
          defense: null,
        },
      }],
      meta: { rngSeed: 3, upkeepAccum: 0, raidAccum: 0, nextRaidId: 1 },
    },
  };
  sys.bus = createBus();
  sys._resumeDefenseIds = new Set();
  return sys;
}
