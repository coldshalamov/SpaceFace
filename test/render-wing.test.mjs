import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWasp, movingWing, packHistory, packWing, sampleWing, SHIPS } from '../scripts/engine/render-port/wing.mjs';
import { RENDER_FLAG, RENDER_ROW as R, RENDER_ROW_STRIDE as STRIDE } from '../src/core/renderTable.js';

test('planar endpoints match production sampling across row movement, large origins and discontinuities', () => {
  const wing = movingWing(), { reader, pair } = wing;
  const packed = packWing(wing, new Float32Array(SHIPS * 8));
  const current = new Float32Array(SHIPS * 5);
  assert.notEqual(reader.rowOf(pair.slotA, 6), reader.rowOf(pair.slotB, 6));
  assert.equal(reader.rowOf(pair.slotB, 5), -1);
  assert.equal(packed[6], 0.5, 'shortest arc crosses pi');
  assert.equal(packed[4], 2.125, 'sub-unit precision survives origin shift');
  for (const id of [2, 3, 4, 21]) {
    const offset = 8 * reader.rowOf(pair.slotB, id);
    assert.deepEqual([...packed.subarray(offset + 4, offset + 7)], [0, 0, 0], 'snap ' + id);
  }
  for (const alpha of [0, 0.25, 0.5, 0.8, 1]) {
    sampleWing(wing, alpha, current);
    for (let i = 0; i < SHIPS; i++) {
      const o = i * 8, rot = packed[o+2] + alpha * packed[o+6];
      const result = [packed[o] + alpha * packed[o+4], packed[o+1] + alpha * packed[o+5],
        Math.cos(rot) * packed[o+3], Math.sin(rot) * packed[o+3], packed[o+7]];
      for (let c = 0; c < 5; c++) {
        assert.ok(Math.abs(current[i * 5 + c] - result[c]) < 0.00001, 'mismatch ' + [i, alpha, c]);
      }
    }
  }
});

test('a two-slot GPU history can reuse the prior publication and remap surviving occupants', () => {
  const wing = movingWing();
  const { reader, pair, nextPair } = wing;
  assert.equal(pair.slotB, nextPair.slotA);
  const dst = new Float32Array(SHIPS * 6);
  const links = () => dst.filter((_, i) => i % 6 === 5);
  packHistory(wing, dst, true);
  assert.ok(links().every(x => x === -1));
  packHistory(wing, dst);
  for (const id of [2, 4, 21]) assert.equal(links()[reader.rowOf(pair.slotB, id)], -1);
  assert.equal(links()[reader.rowOf(pair.slotB, 6)], reader.rowOf(pair.slotA, 6));
  packHistory({ ...wing, pair: nextPair }, dst);
  assert.ok(links().every((x, i) => x === i));
  nextPair.slotB.lifecycleGeneration++;
  packHistory({ ...wing, pair: nextPair }, dst);
  assert.ok(links().every(x => x === -1));
});

test('a reset snaps every pose and unsupported bodies fail closed', () => {
  const wing = movingWing(), { slotA, slotB } = wing.pair;
  const packed = new Float32Array(SHIPS * 8);
  slotA.lifecycleGeneration++;
  packWing(wing, packed);
  for (let i = 0; i < SHIPS; i++) assert.deepEqual([...packed.subarray(i*8 + 4, i*8 + 7)], [0, 0, 0]);
  const first = packed[0];
  slotB.rows[R.X] += 3;
  assert.equal(packed[0], first, 'no borrowed mutable table after packing');
  slotB.rows[STRIDE + R.FLAGS] |= RENDER_FLAG.FREE_ATTITUDE;
  assert.throws(() => packWing(wing, packed), /Unsupported/);
  assert.throws(() => packWing(wing, packed.subarray(0, 8)), /storage/);
});

test('one fused Wasp span covers exactly the same rigid LOD0 indices with no collision hull', async () => {
  const { parts, vertices, indices } = await loadWasp();
  assert.equal(parts.length, 7);
  assert.ok(vertices.every(Number.isFinite));
  assert.ok(indices.every(index => index < vertices.length / 6));
  let start = 0;
  for (const p of parts) {
    assert.match(p.name, /^LOD0_MOTION_HULL_CORE_/);
    assert.equal(p.first, start);
    assert.ok(p.count > 0 && p.count % 3 === 0);
    start += p.count;
  }
  assert.equal(start, indices.length);
  assert.equal(indices.length / 3, 23850);
});
