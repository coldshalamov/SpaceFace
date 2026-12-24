// Earn the actual wild cards in a Swarm draft and exercise the live combat owners.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { isPilotCardEligible, getPilotCard } from '../src/data/pilotTree.js';
import { swarmRankCapFor, partnersOf } from '../src/data/swarmRanks.js';
import { combat } from '../src/systems/combat.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import {
  resetCrucibleMetaForTests,
  loadCrucibleMeta, swarmResumeFor, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { swarmElites } from '../src/systems/swarmElites.js';
import { weapons } from '../src/systems/weapons.js';
import { createDamageRouter, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';

const SEED = 90210;
const ARENA = 'helios_core';
const SWARM = 'swarm';

function named(h, event) {
  return h.emitted.filter((entry) => entry.event === event);
}

/* ---- the field harness: the live run plus the kill/impact owners ------------- */

function fieldHarness({ wave = 5, seed = SEED } = {}) {
  const state = createGameState(seed);
  state.run = {
    // validateRunState holds the closed-key contract — spread the real shape, never hand-roll it.
    ...createRunState({ kind: 'survival', ruleset: SWARM, seed: SEED }),
    phase: 'active',
    wave,
    arenaId: ARENA,
    telemetry: {},
  };
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const routed = [];
  const ctx = {
    state, bus,
    helpers: {
      routeCombatDamage: (call) => { routed.push(call); },
      spawnBudget: { request: () => 0, bindEntity: () => true, releaseSome: () => {} },
      spawnEntity: () => null,
    },
    registry: { get: () => null },
  };
  swarmElites.init(ctx);
  survivalRewards.init(ctx);
  return { state, bus, emitted, routed, helpers: ctx.helpers };
}

function cohortBody(id, wave, { champion = false, role = 'fodder' } = {}) {
  return {
    id, alive: true, type: 'ship', pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, maxSpeed: 60, combatSpeed: 50, thrust: 40,
    data: { runCohort: 'survival', runWave: wave, runRole: role, ...(champion ? { boss: { kind: 'swarm', wave } } : {}) },
  };
}

/** A real kill receipt: the body is dead before the owners hear about it. */
function killBody(h, body) {
  body.alive = false;
  h.state.entities.set(body.id, body);
  h.bus.emit('entity:killed', { id: body.id, killerId: h.state.playerId });
}

function channelTotal(packet) {
  return Object.values((packet && packet.channels) || {}).reduce((a, b) => a + b, 0);
}

// Earn a pick, enter the normal draft, and choose the actual dealt wild card.
function cardHarness(id) {
  for (let seed = 1; seed <= 500; seed += 1) {
    const h = fieldHarness({ seed });
    runSession.init({ state: h.state, bus: h.bus, helpers: {}, registry: { get: () => null } });
    h.bus.emit('run:awardRequested', { xp: 1000, reason: 'test' });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'active', nextPhase: 'cleanup', reason: 'test', tick: 0 });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'draft', reason: 'test', tick: 0 });
    const cards = h.state.run.pilot.offer?.cards || [];
    const index = cards.indexOf(id);
    if (index >= 0) {
      assert.equal(index, 2, 'single cards use the wild slot');
      h.bus.emit('run:pilotCardRequested', { index });
      assert.ok(h.state.run.pilot.nodes.includes(id), 'the actual pick enters the run');
      assert.equal(swarmRankCapFor(id), 1);
      assert.deepEqual(partnersOf(id), []);
      assert.equal(isPilotCardEligible(getPilotCard(id), h.state.run.pilot, 'swarm'), false);
      return h;
    }
  }
  assert.fail(`${id} was never dealt`);
}

function rapidHarness() {
  const h = fieldHarness({ seed: 7 });
  runSession.init({ state: h.state, bus: h.bus, helpers: {}, registry: { get: () => null } });
  h.state.run.pilot = { points: { gunner: 2 }, nodes: ['gunner_rapid_fire', 'gunner_rapid_fire'], banked: 0, offer: null };
  return h;
}

/* ---- Rapid Fire 2: kills grant a burst of faster fire ------------------- */

test('Rapid Fire 2: a kill refreshes faster player fire for three seconds', () => {
  const h = rapidHarness();
  const player = { id: h.state.playerId, alive: true, type: 'ship', team: 1,
    pos: { x: 0, z: 0 }, rot: 0, data: {} };
  h.state.entities.set(player.id, player);
  const sys = Object.assign(Object.create(weapons), { bus: h.bus, _emitProjectileVolley: () => {} });
  const fire = () => {
    const gun = { _cooldown: 0, _heat: 0, heat: 8, heatMax: 100, energyCost: 0, rof: 2 };
    sys._serviceProjectileWeapon(player, gun, { heatPerShot: 8, heatMax: 100, rof: 2 }, true, 50, 1 / 60, h.state, 0, null);
    return gun;
  };
  const normal = fire();
  h.state.simTime = 10;
  killBody(h, cohortBody(1, 5));
  const boosted = fire();
  assert.ok(Math.abs(boosted._cooldown - normal._cooldown / 1.35) < 1e-9);
  assert.equal(boosted._heat, normal._heat / 2);
  h.state.simTime = 12;
  killBody(h, cohortBody(2, 5));
  h.state.simTime = 14;
  assert.equal(fire()._heat, boosted._heat, 'another kill refreshed the burst');
  h.state.simTime = 15;
  const expired = fire();
  assert.equal(expired._cooldown, normal._cooldown);
  assert.equal(expired._heat, normal._heat);
});

/* ---- chain_reactor: each kill jumps to the nearest hostile hull -------------- */

test('chain_reactor: a real kill chains through nearest hostiles at most four links', () => {
  const h = cardHarness('chain_reactor');
  const player = { id: h.state.playerId, alive: true, type: 'ship', team: 1, pos: { x: -50, z: 0 }, data: {} };
  h.state.entities.set(player.id, player);
  const enemies = Array.from({ length: 6 }, (_, i) => {
    const body = cohortBody(10 + i, 5);
    body.team = 3;
    body.pos = { x: i * 40, z: 0 };
    body.hull = 20;
    body.data.ai = { huntPlayer: true };
    h.state.entities.set(body.id, body);
    return body;
  });
  const friend = { ...cohortBody(99, 5), team: 1, pos: { x: 2, z: 0 } };
  h.state.entities.set(friend.id, friend);
  const owner = Object.assign(Object.create(combat), { state: h.state, bus: h.bus, helpers: {} });
  const router = createDamageRouter({ state: h.state, bus: h.bus, catalog: createCombatCatalog(), helpers: {} }, { schedule: () => {} },
    { onKill: (target, killerId, lethal) => owner.kill(target, killerId, lethal) });
  h.helpers.routeCombatDamage = (call) => { h.routed.push(call); return router(call); };
  router({ attackerId: player.id, targetId: enemies[0].id,
    packet: scalarHitToDamagePacket({ damage: 100, damageType: 'explosive', source: { kind: 'test' } }),
    origin: { kind: 'weapon', id: 'test' } });
  assert.deepEqual(h.routed.map((call) => call.targetId), [11, 12, 13, 14]);
  assert.ok(h.routed.every((call) => call.attackerId === player.id && channelTotal(call.packet) === 40));
  assert.equal(enemies[4].alive, false, 'the fourth link died');
  assert.equal(enemies[5].alive, true, 'the chain stops at four links');
  assert.equal(friend.hull, 100, 'friendly hulls are skipped');
  const cues = named(h, 'charge:detonated').filter((e) => e.payload.trigger === 'chain_reactor');
  assert.deepEqual(cues.map((e) => e.payload.pos.x), [40, 80, 120, 160]);
});

test('chain_reactor: deferred hits retain the four-link limit across ticks', () => {
  const h = cardHarness('chain_reactor');
  const player = { id: h.state.playerId, alive: true, type: 'ship', team: 1, pos: { x: -50, z: 0 }, data: {} };
  h.state.entities.set(player.id, player);
  const enemies = Array.from({ length: 7 }, (_, i) => {
    const body = cohortBody(10 + i, 5);
    Object.assign(body, { team: 3, pos: { x: i * 40, z: 0 }, hull: 20 });
    body.data.ai = { huntPlayer: true };
    h.state.entities.set(body.id, body);
    return body;
  });
  const owner = Object.assign(Object.create(combat), { state: h.state, bus: h.bus, helpers: {} });
  const router = createDamageRouter({ state: h.state, bus: h.bus, catalog: createCombatCatalog(), helpers: {} },
    { schedule: () => {} }, { onKill: (target, killerId, lethal) => owner.kill(target, killerId, lethal) });
  const pending = [];
  h.helpers.routeCombatDamage = (call) => { h.routed.push(call); pending.push(call); };
  router({ attackerId: player.id, targetId: enemies[0].id,
    packet: scalarHitToDamagePacket({ damage: 100, damageType: 'explosive', source: { kind: 'test' } }),
    origin: { kind: 'weapon', id: 'test' } });
  while (pending.length) { h.state.tick += 1; router(pending.shift()); }
  assert.deepEqual(h.routed.map((call) => call.origin.links), [1, 2, 3, 4]);
  assert.deepEqual(enemies.map((e) => e.alive), [false, false, false, false, false, true, true]);
});

test('Rapid Fire 2: a saved active burst is cleared by resume', () => {
  const bag = new Map();
  const storage = { getItem: (key) => bag.get(key) ?? null, setItem: (key, value) => bag.set(key, String(value)),
    removeItem: (key) => bag.delete(key) };
  useCrucibleMetaStorage(storage);
  const h = rapidHarness();
  h.state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  h.state.player.activeShipIndex = 0;
  h.state.simTime = 10;
  killBody(h, cohortBody(101, 5));
  assert.equal(h.state.run.telemetry.overclockUntil, 13);
  survivalRun.init({ state: h.state, bus: h.bus, helpers: {}, registry: { get: () => null } });
  survivalRun._writeSwarmResume(h.state.run);
  const resume = swarmResumeFor(loadCrucibleMeta(storage), storage);
  assert.equal(resume.run.telemetry.overclockUntil, 13, 'the checkpoint captured the active burst');
  h.state.simTime = 0;
  h.state.run = createRunState();
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM, seed: SEED, arenaId: ARENA, resume });
  assert.equal(h.state.run.telemetry.overclockUntil, undefined);
  const player = { id: h.state.playerId, alive: true, type: 'ship', team: 1, pos: { x: 0, z: 0 }, rot: 0, data: {} };
  const sys = Object.assign(Object.create(weapons), { bus: h.bus, _emitProjectileVolley: () => {} });
  const gun = { _cooldown: 0, _heat: 0, heat: 8, heatMax: 100, energyCost: 0, rof: 2 };
  sys._serviceProjectileWeapon(player, gun, { heatPerShot: 8, heatMax: 100, rof: 2 }, true, 50, 1 / 60, h.state, 0, null);
  assert.ok(Math.abs(gun._cooldown - 1 / (2 * 1.24)) < 1e-9, 'resumed fire has no burst');
  survivalRun.destroy();
  useCrucibleMetaStorage(null);
});
