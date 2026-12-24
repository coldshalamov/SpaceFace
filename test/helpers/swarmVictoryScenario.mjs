import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { makeBudgetApi } from '../../src/systems/spawnBudget.js';
import { runSession } from '../../src/systems/runSession.js';
import { survivalResults } from '../../src/systems/survivalResults.js';
import { survivalRun } from '../../src/systems/survivalRun.js';
import { survivalWave } from '../../src/systems/survivalWave.js';
import { survivalDraft } from '../../src/systems/survivalDraft.js';
import { ships } from '../../src/systems/ships.js';
import { economy } from '../../src/systems/economy.js';
import { createProductionCapitalBossEncounters } from '../../src/systems/capitalBossRuntime.js';
import { resetCrucibleMetaForTests, useCrucibleMetaClock, useCrucibleMetaStorage } from '../../src/systems/survivalRecords.js';
import { TECH_NODES } from '../../src/data/tech.js';
import { SWARM_WAVE_MAX } from '../../src/data/swarmMode.js';
import { SURVIVAL_COHORT_TAG } from '../../src/systems/waveMaterialization.js';

const DT = 1 / 60;
export const SEED = 4242;
export const ARENA = 'helios_core';
export const FINAL = SWARM_WAVE_MAX;

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

// The same owner stack the real route runs: runSession writes the phase, survivalRun walks
// it, survivalWave owns the round and calls it cleared, survivalResults settles the record.
export function boot({ storage = memoryStorage() } = {}) {
  resetCrucibleMetaForTests();
  useCrucibleMetaClock(() => '2026-11-11T00:00:00.000Z');
  useCrucibleMetaStorage(storage);
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = {
    spawnBudget: budget,
    routeCombatDamage(packet) { return packet; },
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = {
        ...spec,
        id,
        alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
      };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const registry = {
    get(name) {
      if (name === 'ships') return ships;
      if (name === 'economy') return economy;
      if (name === 'survivalDraft') return survivalDraft;
      return null;
    },
  };
  const ctx = { state, bus, helpers, registry };
  economy.init(ctx);
  ships.init(ctx);
  runSession.init(ctx);
  survivalResults.init(ctx);
  survivalRun.init(ctx);
  survivalWave.init(ctx);
  survivalDraft.init(ctx);
  const capSys = createProductionCapitalBossEncounters();
  capSys.init(ctx);
  if (economy.newGame) economy.newGame();
  if (ships.newGame) ships.newGame();
  state.player.researchPoints += TECH_NODES.reduce((s, n) => s + ((n.cost && n.cost.rp) || 0), 0) + 1000;
  const cost = TECH_NODES.reduce((s, n) => s + ((n.cost && n.cost.credits) || 0), 0);
  if (cost > 0) economy.grantCredits(cost, 'test:tech');
  for (let pass = 0; pass < TECH_NODES.length + 1; pass++) {
    let progressed = false;
    for (const node of TECH_NODES) {
      if (!state.player.researchedNodes.includes(node.id) && ships.unlockTech(node.id)) progressed = true;
    }
    if (!progressed) break;
  }
  ships.buyShip({ defId: 'ship_hornet', setActive: true, grant: true });
  const player = helpers.spawnEntity({ type: 'ship', alive: true,
    pos: { x: 200, z: 0 }, hull: 260, hullMax: 260, radius: 16, team: 0 });
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));
  return { state, bus, emitted, spawned, capSys, storage };
}

export function step(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.tick += 1;
    h.state.simTime += DT;
    survivalRun.update(DT);
    survivalWave.update(DT);
    h.capSys.update(DT);
  }
}

export function named(h, event) {
  return h.emitted.filter((entry) => entry.event === event);
}

export function transition(h, expectedPhase, nextPhase) {
  h.bus.emit('run:transitionRequested', {
    expectedPhase, nextPhase, reason: 't', tick: 0,
  });
}

export function liveCohort(h) {
  return h.state.entityList.filter(
    (e) => e.alive && e.data && e.data.runCohort === SURVIVAL_COHORT_TAG,
  );
}

export function clearedWave(h, wave) {
  return named(h, 'run:waveCleared').some((e) => e.payload && e.payload.wave === wave);
}
