import assert from 'node:assert/strict';
import test from 'node:test';
import { AICoreBrain } from '../src/ai/core/brain.js';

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
  let queries = 0;
  const state = { spatialHash: { queryRadius(x, z, _range, out) {
    assert.deepEqual([x, z], [entity.pos.x, entity.pos.z]);
    queries++;
    out.push(...candidates);
  } } };
  brain._refreshHazards(state, rec, tick);
  assert.equal(queries, 1);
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
