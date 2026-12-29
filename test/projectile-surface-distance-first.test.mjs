import test from 'node:test';
import assert from 'node:assert/strict';
import { bindStuntEvidence, bodyLife, journalFor } from '../src/combat/stuntEvidence.js';
import { ensureEntityIndex } from '../src/core/entityIndex.js';
import { releaseProjectileStore } from '../src/core/projectileFlight.js';
import { observeProjectileEmission, restoreProjectileEvidence, sampleProjectileEvidence, serializeProjectileEvidence } from '../src/combat/stuntProjectileEvidence.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';

function harness() {
  const entities = new Map();
  const entityList = [];
  const add = (e) => { entities.set(e.id, e); entityList.push(e); return e; };
  const player = add({
    id: 1, type: 'ship', alive: true, collides: true, rot: 0,
    pos: { x: 0, z: 0 }, vel: { x: 10, z: 0 },
    surfaceMaterial: 'ship', data: {}, name: 'player',
    mass: 10, radius: 8, hull: 100, hullMax: 100,
  });
  add({
    id: 2, type: 'structure', alive: true, collides: true, rot: 0.1,
    pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 },
    surfaceMaterial: 'plate', data: { surfaceMaterial: 'plate' },
    name: 'near-plate', mass: 50, radius: 20, hull: 200, hullMax: 200,
  });
  add({
    id: 3, type: 'structure', alive: true, collides: true, rot: 0,
    pos: { x: 900, z: 0 }, vel: { x: 0, z: 0 },
    surfaceMaterial: 'mirror', data: { surfaceMaterial: 'mirror' },
    name: 'far-mirror', mass: 50, radius: 20, hull: 200, hullMax: 200,
  });
  add({
    id: 4, type: 'asteroid', alive: true, collides: true, rot: 0,
    pos: { x: 50, z: 50 }, vel: { x: 0, z: 0 },
    surfaceMaterial: 'rock', data: { surfaceMaterial: 'rock' },
    name: 'rock', mass: 30, radius: 15, hull: 80, hullMax: 80,
  });
  for (let i = 10; i < 200; i++) {
    add({
      id: i, type: 'ship', alive: true, collides: true, rot: 0,
      pos: { x: 300 + (i % 40) * 20, z: 300 + (i % 30) * 20 },
      vel: { x: 0, z: 0 }, surfaceMaterial: 'ship', data: {},
      name: `ship-${i}`, mass: 5, radius: 8, hull: 40, hullMax: 40,
    });
  }
  const state = { tick: 500, mode: 'flight', playerId: 1, entities, entityList };
  bindStuntEvidence(state);
  bodyLife(player, state);
  return state;
}

test('sampleProjectileEvidence records near reflective surfaces only', () => {
  const state = harness();
  sampleProjectileEvidence(state, null);
  const j = journalFor(state);
  const hist = j.projectiles.surfaceHistory;
  const ids = Object.values(hist).map((row) => row.id).sort((a, b) => a - b);
  assert.deepEqual(ids, [2], 'only the near plate is tracked');
  const plateLife = bodyLife(state.entities.get(2), state);
  assert.ok(hist[plateLife.id]);
  assert.equal(hist[plateLife.id].frames.length, 1);
  assert.equal(hist[plateLife.id].frames[0].tick, 500);
});

test('distance-first still advances surface frames on later ticks', () => {
  const state = harness();
  sampleProjectileEvidence(state, null);
  state.tick = 501;
  sampleProjectileEvidence(state, null);
  const j = journalFor(state);
  const plateLife = bodyLife(state.entities.get(2), state);
  assert.equal(j.projectiles.surfaceHistory[plateLife.id].frames.length, 2);
});

test('the spatial path orders only live reflectors and preserves its eight-surface history cap', () => {
  const state = harness();
  const first = state.entities.get(2);
  first.occupantGeneration = 2;
  const opaque = state.entityList.filter(entity => entity.id >= 10);
  let opaqueGenerationReads = 0;
  for (const [index, entity] of opaque.entries()) {
    entity.pos = { x: (index % 20) * 40 - 380, z: Math.floor(index / 20) * 45 - 200 };
    Object.defineProperty(entity, 'occupantGeneration', { get() {
      opaqueGenerationReads++;
      return 300 + index;
    } });
  }
  const surfaces = Array.from({ length: 10 }, (_, index) => ({
    ...first, id: 400 + index, occupantGeneration: 120 - index,
    pos: { x: index * 80 - 360, z: index % 2 ? -120 : 120 },
  }));
  for (const entity of surfaces) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
  }
  primeCoreRows(state); // publish the step grid sampleProjectileEvidence's queryNearbyEntities reads
  const history = () => journalFor(state).projectiles.surfaceHistory;

  sampleProjectileEvidence(state, null);
  assert.equal(opaqueGenerationReads, 0, 'opaque candidates do not participate in ordering');
  assert.deepEqual(Object.values(history()).map(row => row.id), [2, 409, 408, 407, 406, 405, 404, 403]);

  const firstLife = bodyLife(first, state).id;
  const replacement = { ...first, occupantGeneration: 80 };
  first.alive = false;
  state.entities.set(first.id, replacement);
  state.entityList[state.entityList.indexOf(first)] = replacement;
  surfaces[9].surfaceMaterial = 'rock';
  state.tick++;
  primeCoreRows(state); // new tick/roster: publication is tick-keyed, republish before sampling
  sampleProjectileEvidence(state, null);
  const replacementLife = bodyLife(replacement, state).id;
  assert.notEqual(replacementLife, firstLife);
  assert.deepEqual(history()[firstLife].frames.map(frame => frame.tick), [500]);
  assert.deepEqual(history()[replacementLife].frames.map(frame => frame.tick), [501]);
  assert.deepEqual(Object.values(history()).filter(row => row.frames.at(-1).tick === 501).map(row => row.id),
    [408, 407, 406, 405, 404, 403, 2, 402]);
});

test('reflector cap admits the oldest eight and keeps equal generations in encounter order', () => {
  const state = harness();
  const plate = state.entities.get(2);
  plate.occupantGeneration = 15;
  for (const [i, generation] of [17, 9, 8, 7, 6, 5, 4, 4, 3, 2, 8].entries()) {
    const e = { ...plate, id: 10000 + i, occupantGeneration: generation };
    state.entities.set(e.id, e);
    state.entityList.push(e);
  }
  const before = state.entityList.slice();
  sampleProjectileEvidence(state, null);
  const history = Object.values(journalFor(state).projectiles.surfaceHistory);
  assert.deepEqual(history.map(row => row.id), [10009, 10008, 10006, 10007, 10005, 10004, 10003, 10002]);
  assert.deepEqual(state.entityList, before);
});

test('the eight oldest reflectors break spatial ties by id across physical sectors', () => {
  const state = harness();
  const plate = state.entities.get(2);
  for (let id = 220; id > 210; id--) {
    const surface = { ...plate, id, pos: { x: 60 * (215 - id), z: -240 } };
    state.entities.set(id, surface);
    state.entityList.push(surface);
  }
  ensureEntityIndex(state);
  try {
    primeCoreRows(state);
    sampleProjectileEvidence(state, null);
    const history = Object.values(journalFor(state).projectiles.surfaceHistory);
    assert.deepEqual(history.map(row => row.id), [2, 211, 212, 213, 214, 215, 216, 217]);
    state.entities.get(211).surfaceMaterial = 'rock';
    state.entities.get(212).collides = false;
    state.entities.get(213).pos.x = 601;
    state.tick++;
    primeCoreRows(state);
    sampleProjectileEvidence(state, null);
    const latest = Object.values(journalFor(state).projectiles.surfaceHistory)
      .filter(row => row.frames.at(-1).tick === state.tick);
    assert.deepEqual(latest.map(row => row.id), [2, 214, 215, 216, 217, 218, 219, 220]);
  } finally { releaseProjectileStore(state); }
});

test('volley shots keep separate manoeuvre evidence and follow a same-tick heading change', () => {
  const state = harness(), player = state.entities.get(state.playerId);
  const fire = id => observeProjectileEmission(state, {
    id, type: 'projectile', alive: true, pos: { ...player.pos }, vel: { x: 100, z: 0 },
  }, player);
  try {
    sampleProjectileEvidence(state, null);
    player.pos.x += 32;
    player.vel = { x: 0, z: 10 };
    const a = fire(300), b = fire(301);
    assert.equal(a.flight.playerDisplacement, 32);
    assert.deepEqual(a.flight, b.flight);
    assert.notEqual(a.flight, b.flight);
    player.vel = { x: 10, z: 0 };
    // Without his own flying this shot can never become a stunt, so no record is kept.
    assert.equal(fire(302), null);
  } finally { releaseProjectileStore(state); }
});

test('projectile history keeps order and capacity across retirement and restored arrivals', () => {
  const state = harness(), player = state.entities.get(state.playerId);
  const fire = id => {
    const shot = { id, alive: true, type: 'projectile', pos: { ...player.pos }, vel: { x: 100, z: 0 } };
    state.entities.set(id, shot);
    return observeProjectileEmission(state, shot, player);
  };
  try {
    sampleProjectileEvidence(state, null);
    player.pos.x += 32;
    player.vel = { x: 0, z: 10 };
    state.tick++;
    for (let i = 0; i < 64; i++) assert.ok(fire(300 + i));
    const snapshot = serializeProjectileEvidence(state);
    const retired = state.entities.get(307);
    state.entities.delete(307);
    sampleProjectileEvidence(state, null);
    const ids = () => Object.values(journalFor(state).projectiles.shots).map(shot => shot.id);
    assert.deepEqual(ids(), Array.from({ length: 64 }, (_, i) => i + 300).filter(id => id !== 307));
    state.entities.set(307, retired);
    restoreProjectileEvidence(state, snapshot, null, { append: true });
    assert.equal(fire(400), null);
    assert.equal(ids().at(-1), 307);
    state.entities.delete(307);
    state.tick++;
    sampleProjectileEvidence(state, null);
    assert.ok(fire(401));
    assert.equal(ids().at(-1), 401);
    assert.equal(ids().length, 64);
  } finally { releaseProjectileStore(state); }
});
