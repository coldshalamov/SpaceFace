import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { circleHitRadius } from '../src/combat/telegraphFootprint.js';
import {
  BROOD_CHARGER_WINDUP_S, BROOD_SPITTER_SPLASH_RADIUS, SWARM_BROOD_FAMILIES,
} from '../src/data/swarmBrood.js';
import {
  BROOD_ATTACK_ARRIVAL_S, BROOD_PHASE_DASH, BROOD_PHASE_LATCHED, createBroodEngine,
} from '../src/systems/swarmBrood.js';

function encounter(wave, family, x) {
  const seed = 4242;
  const state = createGameState(seed);
  const pilot = {
    id: state.nextEntityId++, alive: true, type: 'ship', team: 0, radius: 6, mass: 400,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 },
  };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.entityList.push(pilot);
  state.entityIndex = { __spacefaceEntityIndexV1: true, ready: true, shipLike: [pilot], asteroids: [] };
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  state.run.phase = 'active';
  state.run.wave = wave;
  state.mode = 'flight';
  const hits = [];
  const engine = createBroodEngine({
    bus: createBus(), getState: () => state, fieldList: () => null,
    routeDamage(request) { hits.push(request); return { ok: true }; },
  });
  engine.prepareWave(state.run, wave);
  engine.spawnWave(state);
  state.simTime += BROOD_ATTACK_ARRIVAL_S;
  const body = engine.census().body;
  const index = SWARM_BROOD_FAMILIES.findIndex(f => f.id === family);
  const i = body.family.findIndex((f, j) => body.alive[j] && f === index);
  assert.ok(i >= 0, family);
  for (let j = 0; j < body.alive.length; j++) {
    if (body.alive[j] && j !== i) engine._killDirectForTest(j, 'terrain');
  }
  body.px[i] = x;
  body.pz[i] = 0;
  function advance(ticks = 1) {
    for (let n = 0; n < ticks; n++) {
      state.simTime += 1 / 60;
      state.tick++;
      engine.step(state);
    }
  }
  return { state, pilot, engine, body, i, advance, hits };
}

test('a charger commits the same pass but only slams a hull in reach', () => {
  for (const y of [45, 0]) {
    const { pilot, body, i, advance, hits } = encounter(7, 'charger', 40);
    pilot.pos.y = y;
    advance(Math.round(BROOD_CHARGER_WINDUP_S * 60) + 2);
    assert.equal(body.phase[i], BROOD_PHASE_DASH);
    advance(30);
    assert.equal(hits.filter(h => h.origin.id === 'brood_charger').length, y === 0 ? 1 : 0);
  }
});

test('a leecher must reach the hot lure to latch, then rides it up', () => {
  const { state, pilot, engine, body, i, advance } = encounter(11, 'leecher', 8);
  const lure = {
    id: state.nextEntityId++, alive: true, type: 'asteroid', radius: 6,
    pos: { x: 0, y: -45, z: 0 }, vel: { x: 0, z: 0 }, data: { lureSignature: 1 },
  };
  state.entities.set(lure.id, lure);
  state.player.tether = { active: true, targetId: lure.id };
  advance();
  assert.notEqual(body.phase[i], BROOD_PHASE_LATCHED);
  pilot.pos.y = 45;
  lure.pos.y = 0;
  advance();
  assert.equal(body.phase[i], BROOD_PHASE_LATCHED);
  lure.pos.y = 30;
  advance();
  assert.equal(body.phase[i], BROOD_PHASE_LATCHED);
  assert.equal(engine.view.victimY, 30);
});

test('a spitter splash reaches above its puddle, which only burns hulls touching the deck', () => {
  for (const offset of [1, -1]) {
    const { state, pilot, engine, advance, hits } = encounter(3, 'spitter', 120);
    pilot.pos.y = circleHitRadius(BROOD_SPITTER_SPLASH_RADIUS, pilot.radius) + offset;
    const ally = { ...pilot, id: state.nextEntityId++, radius: 3, pos: { x: 0, y: 4, z: 0 }, data: {} };
    state.entities.set(ally.id, ally);
    state.entityIndex.shipLike.push(ally);
    const pools = engine.census().poolLanes;
    for (let n = 0; n < 180 && !pools.ttl.some(t => t > 0); n++) advance();
    assert.ok(pools.ttl.some(t => t > 0), 'the lob landed');
    assert.equal(hits.filter(h => h.origin.id === 'brood_acid').length, offset < 0 ? 1 : 0);
    const burns = () => hits.filter(h => h.origin.id === 'brood_acid_pool').map(h => h.targetId);
    pilot.pos.y = pilot.radius + 1;
    advance(32);
    assert.deepEqual(burns(), []);
    pilot.pos.y = 0;
    ally.pos.y = -ally.radius;
    advance(31);
    assert.ok(burns().includes(pilot.id));
    assert.ok(burns().includes(ally.id));
  }
});
