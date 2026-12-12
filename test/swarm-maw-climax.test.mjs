import test from 'node:test';
import assert from 'node:assert/strict';
import { createDomainDiffer, applyDomainPathUpdate } from '../src/sim/runtime/simReadModel.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { stampAssistChain } from '../src/combat/impulseKernel.js';
import { readIronMawMouth } from '../src/combat/capitalBossGeometry.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { kilnMomentLine } from '../src/data/swarmJuice.js';
import { registerTimeBeats, HERO_TIME_BEAT_SOURCE } from '../src/render/timeBeats.js';

function stateAndBus() {
  const state = createGameState(42);
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 42 });
  state.run.phase = 'active'; state.run.wave = 5; state.run.arenaId = 'helios_core';
  state.playerId = 1; state.simTime = 12;
  state.entities.set(1, { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 } });
  return { state, bus: createBus() };
}

test('a real thrown body entering the open Maw pays triple and stamps the feed', () => {
  const { state, bus } = stateAndBus();
  const boss = { id: 900, alive: true, type: 'ship', pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 }, rot: 0, radius: 28, mass: 420, hull: 680, hullMax: 680, data: {} };
  state.entities.set(boss.id, boss);
  const system = createProductionCapitalBossEncounters();
  const damage = [];
  system.init({ state, bus, helpers: {
    routeCombatDamage(request) { damage.push(request); return { hullDamage: request.packet.channels.kinetic }; },
    removeEntity(id) { state.entities.get(id).alive = false; state.entities.delete(id); return true; },
  } });
  try {
    state.capitalBossEncounters.fights.maw = { fightId: 'maw', mode: 'swarm', wave: 5, encounterId: 'capital_boss_hulk', bossId: boss.id, phase: 'recovery', clock: 10, recovery: { beatId: 'port_battery', startedAt: 10, durationTicks: 300 }, nextAt: 310, wings: {} };
    const mouth = readIronMawMouth(state);
    assert.ok(mouth);
    const body = { id: 2, alive: true, type: 'asteroid', mass: 20, radius: 8, pos: { x: mouth.x - 2, z: mouth.z }, prevPos: { x: mouth.x + 2, z: mouth.z }, data: {} };
    stampAssistChain(body, { rootActorId: state.playerId, rootVerb: 'tether_throw', startedAt: state.simTime, startedTick: state.tick, hops: 0 });
    state.entities.set(body.id, body);
    system.scanSwarmMawIntake(1 / 60);
    assert.equal(damage[0].packet.channels.kinetic, boss.hullMax * 0.14 * 3);
    assert.equal(state.swarm.mawFedAt, 12);
    const mirror = new Map();
    for (const update of createDomainDiffer().diff(state, state.tick).updates) applyDomainPathUpdate(mirror, update, new WeakSet());
    assert.equal(mirror.get('swarm')?.mawFedAt, 12, 'the worker publishes the feed stamp to presentation');
    assert.equal(body.alive, false);
  } finally { system.destroy(); }
});

test('a body still held on the Line does not earn the throw bonus', () => {
  const { state, bus } = stateAndBus();
  const boss = { id: 900, alive: true, type: 'ship', pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 }, rot: 0, radius: 28, mass: 420, hull: 680, hullMax: 680, data: {} };
  state.entities.set(boss.id, boss);
  const system = createProductionCapitalBossEncounters();
  const damage = [];
  system.init({ state, bus, helpers: {
    routeCombatDamage(request) { damage.push(request); return { hullDamage: request.packet.channels.kinetic }; },
    removeEntity(id) { state.entities.delete(id); return true; },
  } });
  try {
    state.capitalBossEncounters.fights.maw = { fightId: 'maw', mode: 'swarm', wave: 5, encounterId: 'capital_boss_hulk', bossId: boss.id, phase: 'recovery', clock: 10, recovery: { beatId: 'port_battery', startedAt: 10, durationTicks: 300 }, nextAt: 310, wings: {} };
    const mouth = readIronMawMouth(state);
    const body = { id: 2, alive: true, type: 'asteroid', mass: 20, radius: 8, pos: { x: mouth.x - 2, z: mouth.z }, prevPos: { x: mouth.x + 2, z: mouth.z }, data: {} };
    state.entities.set(body.id, body);
    state.player.tether = { active: true, targetId: body.id };
    system.scanSwarmMawIntake(1 / 60);
    assert.equal(damage[0].packet.channels.kinetic, boss.hullMax * 0.14);
    assert.equal(state.swarm?.mawFedAt, undefined);
  } finally { system.destroy(); }
});

test('phone boss intro carries Kiln’s round-five line on the boss bar', () => {
  const oldDocument = globalThis.document;
  globalThis.document = { documentElement: { getAttribute: () => '1' } };
  try {
    swarmJuiceHud.state = { simTime: 12 };
    swarmJuiceHud._onBossIntro({ name: 'IRON MAW', line: 'A hungry machine.', wave: 5 });
    assert.equal(swarmJuiceHud._bossMove, 'Feed the Maw its own room.');
  } finally {
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
  }
});

test('round five planning sends the Maw card and the existing 60ms hero time beat', () => {
  const { state, bus } = stateAndBus();
  const timeEffects = createTimeEffects(state);
  const stop = registerTimeBeats({ state, bus, timeEffects });
  const intros = [];
  bus.on('swarm:bossIntro', p => intros.push(p));
  swarmJuice.init({ state, bus, helpers: {} });
  try {
    const plan = planWave({ seed: 42, arenaId: 'helios_core', wave: 5, ruleset: 'swarm' });
    bus.emit('run:wavePlanned', { wave: 5, plan });
    assert.match(intros[0].name, /iron maw/i);
    assert.equal(kilnMomentLine('boss', { wave: 5 }), 'Feed the Maw its own room.');
    assert.ok(kilnMomentLine('boss', { wave: 5 }).split(/\s+/).length <= 8);
    assert.ok(timeEffects.describeRequests()[HERO_TIME_BEAT_SOURCE]);
  } finally { swarmJuice.destroy(); stop(); }
});
