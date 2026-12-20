import assert from 'node:assert/strict';
import test from 'node:test';
import { AICoreBrain } from '../src/ai/core/brain.js';
import { createSimulation } from '../src/core/sim.js';
import { buildStepSpatialQuery, stepSpatialCellSize } from '../src/core/spatialQuery.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { survivalArena } from '../src/systems/survivalArena.js';

import { CONTEXT_SLOTS, writeSweptCircleDanger } from '../src/ai/core/steer.js';

test('incoming scrap can demand braking outside the steering horizon', () => {
  const map = new Float32Array(CONTEXT_SLOTS);
  const sweep = (x, vx) => writeSweptCircleDanger(map, x, 0, x * x, 20, 100, vx, 0);
  assert.ok(Math.abs(sweep(220, 200) - 1) < 1e-6);
  assert.ok(map.every(v => v === 0));
  assert.equal(sweep(70, -20), Infinity);
  assert.equal(map[0], 0.5);
  assert.equal(map[CONTEXT_SLOTS / 2], 0);
  assert.equal(sweep(10, 20), 0);
  assert.equal(map[0], 1);
});

const SLOTS = 8;
const rock = (x, z, radius = 8) => ({ type: 'asteroid', pos: { x, z }, radius });

function referenceGaps(observer, candidates) {
  const slots = new Float32Array(SLOTS * 3);
  let count = 0;
  for (const { type, pos, radius, data } of candidates) {
    if (type === 'projectile' || !pos) continue;
    const box = data?.foundryHallBox;
    const x = box ? Math.max(pos.x - box.hx, Math.min(pos.x + box.hx, observer.pos.x)) : pos.x;
    const z = box ? Math.max(pos.z - box.hz, Math.min(pos.z + box.hz, observer.pos.z)) : pos.z;
    const r = box ? 4 : radius;
    const dx = x - observer.pos.x;
    const dz = z - observer.pos.z;
    let worstGap = Math.sqrt(dx * dx + dz * dz) - r;
    let target = -1;
    if (count < SLOTS) target = count++;
    else for (let k = 0; k < SLOTS; k++) {
      const sx = slots[k * 3] - observer.pos.x;
      const sz = slots[k * 3 + 1] - observer.pos.z;
      const gap = Math.sqrt(sx * sx + sz * sz) - slots[k * 3 + 2];
      if (gap > worstGap) { worstGap = gap; target = k; }
    }
    if (target >= 0) {
      slots[target * 3] = x;
      slots[target * 3 + 1] = z;
      slots[target * 3 + 2] = r;
    }
  }
  return { slots, count };
}

function productionGaps(brain, entity, candidates, tick = 24) {
  const rec = { entity, hz: new Float32Array(SLOTS * 3) };
  const state = { tick, entityList: candidates.map((b, id) => ({ ...b, id, alive: true, collides: true })) };
  const grid = buildStepSpatialQuery(state);
  brain._refreshHazards(state, rec, tick);
  assert.equal(grid.counts.queries, 1);
  assert.equal(rec.hzTick, tick);
  return { slots: rec.hz, count: rec.hzCount };
}

function countSquareRoots(run) {
  const original = Math.sqrt;
  let calls = 0;
  Math.sqrt = value => { calls++; return original(value); };
  try { return { result: run(), calls }; }
  finally { Math.sqrt = original; }
}

test('dense overflow preserves rounded slots, strict equal-gap order and Foundry box contacts', () => {
  const observer = { pos: { x: 0, z: 0 } };
  const high = [rock(90.000001, 0), rock(-90.000001, 0)];
  const prefix = [...high, ...Array.from({ length: 6 }, (_, i) => rock(30 + i, 0))];
  const equal = rock(90, 0);
  const near = rock(29.125, 0);
  const brain = new AICoreBrain();
  const equalResult = productionGaps(brain, observer, [...prefix, equal]);
  assert.deepEqual(equalResult, referenceGaps(observer, [...prefix, equal]));
  assert.equal(equalResult.slots[0], 90);
  const firstReplacement = productionGaps(brain, observer, [...prefix, equal, near]);
  assert.deepEqual(firstReplacement, referenceGaps(observer, [...prefix, equal, near]));
  assert.equal(firstReplacement.slots[0], 29.125);
  assert.equal(firstReplacement.slots[3], -90);

  const box = { ...rock(16, -6), data: { foundryHallBox: { hx: 2, hz: 4 } } };
  const transient = Array.from({ length: 6 }, (_, i) => ({ ...rock(i, 0), type: 'projectile' }));
  const farther = Array.from({ length: 60 }, (_, i) => rock(160 + i, -5));
  const candidates = [...prefix, equal, near, ...transient, box, ...farther];
  const before = countSquareRoots(() => referenceGaps(observer, candidates));
  const after = countSquareRoots(() => productionGaps(brain, observer, candidates));
  assert.deepEqual(after.result, before.result);
  assert.deepEqual(Array.from(after.result.slots.subarray(3, 6)), [14, -2, 4]);
  assert.equal(before.calls, 575);
  assert.ok(after.calls <= 73, 'no distance work until all eight hazard slots are full');
});

test('a moved observer and a separate world get fresh retained gaps', () => {
  const candidates = Array.from({ length: 24 }, (_, i) => rock(30 - i * 2.5, i % 2 ? 81 : -76));
  const otherCandidates = candidates.map(({ pos, radius }) => rock(pos.x - 108, pos.z + 24, radius));
  const brain = new AICoreBrain();
  const other = new AICoreBrain();
  const observer = { pos: { x: -9, z: 20 } };
  const otherObserver = { pos: { x: -123, z: -5 } };
  assert.deepEqual(productionGaps(brain, observer, candidates), referenceGaps(observer, candidates));
  assert.deepEqual(productionGaps(other, otherObserver, otherCandidates), referenceGaps(otherObserver, otherCandidates));
  observer.pos.x = 12;
  observer.pos.z = -9;
  assert.deepEqual(productionGaps(brain, observer, candidates, 27), referenceGaps(observer, candidates));
});

const shortlist = (brain, state, pos) => {
  const rec = { entity: { type: 'ship', pos }, hz: new Float32Array(SLOTS * 3) };
  brain._refreshHazards(state, rec, state.tick);
  return rec;
};

test('two pilots on the step grid each round their own wall face', t => {
  const sim = createSimulation({ seed: 29 });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  const wall = sim.spawn({ type: 'station', pos: { x: 110, z: 110 }, radius: 50, collides: true,
    data: { levelSolidBox: { hx: 30, hz: 30 } } });
  sim.step();
  const brain = new AICoreBrain();
  const west = shortlist(brain, sim.state, { x: 48, z: 90 });
  const south = shortlist(brain, sim.state, { x: 90, z: 48 });
  assert.deepEqual([west.hzCount, west.hz[0], west.hz[1]], [1, 80, 90]);
  assert.deepEqual([south.hzCount, south.hz[0], south.hz[1]], [1, 90, 80]);
  assert.equal(west.hzBodies[0], wall);
  assert.equal(south.hzBodies[0], wall);
});

test('a moving rock wins the last equal gap against older cover across a cell edge', t => {
  const sim = createSimulation({ seed: 9 });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const edge = stepSpatialCellSize(state);
  const spawn = (type, x, z, data) => sim.spawn({ type, pos: { x, z }, radius: 12, collides: true, data });
  // The last face is at 72 with a surface radius of 4, tied with a rock at 80 of radius 12.
  const walls = Array.from({ length: SLOTS }, (_, i) => spawn('station', edge, 24 + 8 * i,
    { levelSolidBox: { hx: 2, hz: 8 } }));
  for (const type of ['ship', 'drone', 'pickup', 'fieldEmitter', 'fx']) spawn(type, edge, 20);
  sim.step();
  const brain = new AICoreBrain();
  const read = x => shortlist(brain, state, { x, z: 0 }).hzBodies.map(b => b.id);
  const ids = walls.map(b => b.id);
  assert.deepEqual(read(edge - 1), ids);
  const incoming = spawn('asteroid', edge - 1, -80);
  incoming.vel.z = 170;
  assert.deepEqual(read(edge - 1), [incoming.id, ...ids.slice(0, -1)]);
  incoming.pos.x += 2;
  sim.step();
  assert.deepEqual(read(edge + 1), [incoming.id, ...ids.slice(0, -1)]);
  incoming.pos.z = 900;
  sim.step();
  assert.deepEqual(read(edge + 1), ids);
});

test('a Foundry breach replaces the panel with both moving pieces on the same step', t => {
  const sim = createSimulation({ seed: 2930 });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const arena = Object.assign(Object.create(survivalArena), {
    state, ctx: sim.registry.ctx, _roomIds: [], _roomSolids: new Map(),
  });
  arena._materializeHall(planFoundryHall());
  const panel = arena._hall.solids.get('foundry_obstacle_44');
  const pilot = sim.spawn({ type: 'ship', pos: { x: panel.pos.x, z: panel.pos.z + 60 },
    radius: 10, mass: 20, collides: true });
  sim.step();
  const brain = new AICoreBrain();
  const read = () => shortlist(brain, state, pilot.pos).hzBodies;
  assert.ok(read().includes(panel));
  assert.equal(arena.breakCover(panel, pilot.id, null), true);
  const after = read();
  assert.ok(!after.includes(panel));
  assert.equal(after.filter(body => body.data.arenaShardOf === panel.id).length, 2);
});
