// fh2-feel-verbs-wreck-split-chunks: the lethal seam split names itself once on the event
// stream for medium and larger hulls. Small hulls keep the one-rupture death and emit
// nothing. The shared chunk cap stays one law (PHYSICAL_BREAKUP_LAW.livePieceCap = 32).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { createGameState } from '../src/core/gameState.js';
import {
  PHYSICAL_BREAKUP_LAW,
  resetPendingSlams,
  spawnFracturePieces,
} from '../src/systems/hullFracture.js';

function harness(seed = 231) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.simTime = 10;
  state.world.currentSectorId = 'test';
  const spawned = [];
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      entity.alive = true;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const bus = createBus();
  const splits = [];
  bus.on('wreck:split', (payload) => splits.push(payload));
  return { state, helpers, bus, spawned, splits };
}

function source(h, { type = 'ship', mass = 50, radius = 14, pos = { x: 80, z: -40 } } = {}) {
  return h.helpers.spawnEntity({
    type,
    pos: { x: pos.x, z: pos.z },
    vel: { x: 0, z: 0 },
    radius,
    mass,
    hull: 100,
    hullMax: 100,
    collides: true,
    physicsBody: { shape: 'capsule', dynamic: true, mass, radius },
    data: {},
  });
}

function note(entity) {
  return {
    victimId: entity.id,
    pos: entity.pos,
    vel: entity.vel,
    radius: entity.radius,
    mass: entity.mass,
    normal: { x: 1, z: 0 },
    closingSpeed: 50,
    count: 2,
    tick: 600,
  };
}

test('a medium hull splits once and names the split with its class and position', () => {
  resetPendingSlams();
  const h = harness();
  const victim = source(h, { mass: 50 });
  const result = spawnFracturePieces(h, note(victim));

  assert.equal(result.pieces.length, 2, 'the split itself is unchanged');
  assert.equal(h.splits.length, 1, 'exactly one wreck:split for the kill');
  assert.deepEqual(h.splits[0], {
    pos: { x: 80, z: -40 },
    massClass: 'medium',
    pieces: 2,
  }, 'the event carries the lethal split site, class and piece count only');
});

test('a heavy hull names itself heavy', () => {
  resetPendingSlams();
  const h = harness();
  const victim = source(h, { mass: 120, radius: 18 });
  assert.equal(spawnFracturePieces(h, note(victim)).pieces.length, 2);
  assert.equal(h.splits.length, 1);
  assert.equal(h.splits[0].massClass, 'heavy');
});

test('a small hull keeps the one-rupture death and emits nothing', () => {
  resetPendingSlams();
  const h = harness();
  const victim = source(h, { mass: 12, radius: 6 });
  const result = spawnFracturePieces(h, note(victim));
  // The existing split behaviour is untouched; only the event is gated.
  assert.ok(result === null || result.pieces.length === 2);
  assert.equal(h.splits.length, 0, 'light hulls never emit wreck:split');
});

test('a split refused at the shared chunk cap emits nothing', () => {
  resetPendingSlams();
  const h = harness();
  for (let i = 0; i < 31; i++) {
    h.helpers.spawnEntity({
      type: 'wreck', pos: { x: i * 10, z: 200 }, vel: { x: 0, z: 0 },
      radius: 3, mass: 2, data: { fracturePiece: 'seam' },
    });
  }
  const victim = source(h, { mass: 50 });
  assert.equal(spawnFracturePieces(h, note(victim)), null, 'two pieces cannot fit in one slot');
  assert.equal(h.splits.length, 0, 'a refused spawn is not a split');
});

test('the shared chunk cap stays one law at 32', () => {
  assert.equal(PHYSICAL_BREAKUP_LAW.livePieceCap, 32);
});

test('a second call for the same victim cannot emit a second split', () => {
  resetPendingSlams();
  const h = harness();
  const victim = source(h, { mass: 50 });
  assert.equal(spawnFracturePieces(h, note(victim)).pieces.length, 2);
  assert.equal(spawnFracturePieces(h, note(victim)), null, 'the one-breakup guard still holds');
  assert.equal(h.splits.length, 1);
});
