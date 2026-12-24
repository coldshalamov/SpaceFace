import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { makeBudgetApi } from '../../src/systems/spawnBudget.js';
import { runSession } from '../../src/systems/runSession.js';
import { survivalRun } from '../../src/systems/survivalRun.js';
import { survivalWave } from '../../src/systems/survivalWave.js';
import { CIRCUIT_SURVIVE_TICKS, circuitChoiceId, circuitFor, circuitRoundFor } from '../../src/systems/survivalCircuit.js';

const DT = 1 / 60;
export const SEED = 4242;
export const ARENA = 'helios_core';
const START_ID = circuitChoiceId('start', { wave: 0, revision: 1 });

export function makeHarness() {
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
  const helpers = {
    spawnBudget: budget,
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
      return entity;
    },
  };
  const player = {
    id: state.nextEntityId++, alive: true, pos: { x: 400, z: 0 }, type: 'ship',
    hull: 100, hullMax: 100,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  raw.on('entity:destroyed', (payload) => budget.releaseEntity(payload && payload.id));
  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  survivalWave.init(ctx);
  survivalRun.init(ctx);
  return { state, bus, emitted, player };
}

export function named(h, event) {
  return h.emitted.filter((entry) => entry.event === event);
}

function step(h, n = 1) {
  for (let i = 0; i < n; i += 1) {
    h.state.tick += 1;
    h.state.simTime += DT;
    survivalWave.update(DT);
    survivalRun.update(DT);
  }
}

export function tickUntil(h, predicate, max = 5000) {
  for (let i = 0; i < max; i += 1) {
    step(h, 1);
    if (predicate()) return true;
  }
  return false;
}

function cleared(h) {
  return named(h, 'run:waveCleared').length;
}

function killIds(h, ids) {
  for (const id of ids) {
    const entity = h.state.entities.get(id);
    if (entity) entity.alive = false;
    h.state.entities.delete(id);
    h.bus.emit('entity:destroyed', { id });
  }
}

function killHostiles(h) {
  const ids = [];
  for (const entity of h.state.entities.values()) {
    if (entity.id === h.player.id) continue;
    if (entity.data && (entity.data.circuitBeacon || entity.data.circuitEscort || entity.data.circuitMark)) continue;
    if (entity.alive === false) continue;
    ids.push(entity.id);
  }
  killIds(h, ids);
}

function clearCohort(h) {
  const before = cleared(h);
  for (let i = 0; i < 160; i += 1) {
    killHostiles(h);
    step(h, 10);
    if (cleared(h) > before) return;
  }
  assert.fail('the cohort never resolved');
}

function finishSpecial(h, kind) {
  if (kind === 'survive') {
    const before = cleared(h);
    step(h, CIRCUIT_SURVIVE_TICKS);
    assert.equal(cleared(h), before + 1, 'survive clock');
    return;
  }
  if (kind === 'defend') {
    assert.ok(tickUntil(h, () => [...h.state.entities.values()].some((entity) => entity.data
      && entity.data.circuitBeacon), 30));
    const beacon = [...h.state.entities.values()].find((entity) => entity.data && entity.data.circuitBeacon);
    killIds(h, [beacon.id]);
    step(h, 2);
    return;
  }
  clearCohort(h);
}

function openNext(h, wave) {
  assert.ok(tickUntil(h, () => h.state.run.phase === 'draft', 400), `draft after ${wave}`);
  h.bus.emit('run:draftResolved', {});
  assert.ok(tickUntil(h, () => h.state.run.phase === 'wave_intro' || h.state.run.phase === 'refit', 800),
    `wave ${wave + 1} plans`);
  if (h.state.run.phase === 'refit') {
    h.bus.emit('run:refitClosed', {});
    assert.ok(tickUntil(h, () => h.state.run.phase === 'wave_intro'), 'bench closes');
  }
  h.bus.emit('run:waveIntroComplete', {});
  assert.ok(tickUntil(h, () => h.state.run.phase === 'active'), 'the round starts');
}

export function reachFirstRoute(h) {
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA });
  h.bus.emit('run:transitionRequested', { expectedPhase: 'loadout', nextPhase: 'draft', reason: 't', tick: 0 });
  h.bus.emit('run:circuitChoiceRequested', { offerId: START_ID });
  h.bus.emit('run:draftResolved', {});
  assert.ok(tickUntil(h, () => h.state.run.phase === 'wave_intro'));
  h.bus.emit('run:waveIntroComplete', {});
  assert.ok(tickUntil(h, () => h.state.run.phase === 'active'));
  for (let wave = 1; wave <= 4; wave += 1) {
    const kind = circuitRoundFor(h.state.run, wave).kind;
    const before = cleared(h);
    finishSpecial(h, kind);
    assert.ok(cleared(h) > before, `wave ${wave} (${kind}) clears`);
    if (wave < 4) openNext(h, wave);
  }
  assert.ok(tickUntil(h, () => h.state.run.phase === 'draft', 400), 'the first route opens');
  assert.equal(circuitFor(h.state.run).status, 'route');
  assert.equal(circuitFor(h.state.run).clearedStages, 1);
}
