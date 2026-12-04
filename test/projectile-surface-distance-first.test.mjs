import test from 'node:test';
import assert from 'node:assert/strict';
import { bindStuntEvidence, bodyLife, journalFor } from '../src/combat/stuntEvidence.js';
import { sampleProjectileEvidence } from '../src/combat/stuntProjectileEvidence.js';
import { SpatialHash } from '../src/core/spatialHash.js';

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
  const hash = state.spatialHash = new SpatialHash(64);
  const staticBodies = [first, state.entities.get(3), ...surfaces];
  const movers = [state.entities.get(1), state.entities.get(4), ...opaque];
  hash.rebuildLayers(staticBodies, movers, 1);
  const history = () => journalFor(state).projectiles.surfaceHistory;

  sampleProjectileEvidence(state, null);
  assert.equal(opaqueGenerationReads, 0, 'opaque candidates do not participate in ordering');
  assert.deepEqual(Object.values(history()).map(row => row.id), [2, 409, 408, 407, 406, 405, 404, 403]);

  const firstLife = bodyLife(first, state).id;
  const replacement = { ...first, occupantGeneration: 80 };
  first.alive = false;
  state.entities.set(first.id, replacement);
  state.entityList[state.entityList.indexOf(first)] = replacement;
  staticBodies[0] = replacement;
  surfaces[9].surfaceMaterial = 'rock';
  hash.rebuildLayers(staticBodies, movers, 2);
  state.tick++;
  sampleProjectileEvidence(state, null);
  const replacementLife = bodyLife(replacement, state).id;
  assert.notEqual(replacementLife, firstLife);
  assert.deepEqual(history()[firstLife].frames.map(frame => frame.tick), [500]);
  assert.deepEqual(history()[replacementLife].frames.map(frame => frame.tick), [501]);
  assert.deepEqual(Object.values(history()).filter(row => row.frames.at(-1).tick === 501).map(row => row.id),
    [408, 407, 406, 405, 404, 403, 2, 402]);
});
