import assert from 'node:assert/strict';
import test from 'node:test';
import { createCsrGrid } from '../src/core/csrGrid.js';
import { mulberry32 } from '../src/core/rng.js';

test('CSR radius queries match a seeded brute-force scan', () => {
  const rng = mulberry32(1365);
  const count = 256;
  const xs = new Float32Array(count);
  const zs = new Float32Array(count);
  const out = new Int32Array(count);
  const grid = createCsrGrid({ capacity: 8 });
  const coordinate = () => (rng() - 0.5) * 2400;

  for (let fixture = 0; fixture < 4; fixture++) {
    for (let row = 0; row < count; row++) {
      xs[row] = coordinate();
      zs[row] = coordinate();
    }
    grid.build(xs, zs, count);

    for (let query = 0; query < 32; query++) {
      const x = coordinate();
      const z = coordinate();
      const radius = rng() * 640;
      const expected = [];
      for (let row = 0; row < count; row++) {
        if ((xs[row] - x) ** 2 + (zs[row] - z) ** 2 <= radius ** 2) expected.push(row);
      }
      const found = grid.queryRadius(x, z, radius, out);
      assert.deepEqual(out.slice(0, found).sort(), Int32Array.from(expected), `fixture ${fixture}, query ${query}`);
    }
  }
});

test('CSR rebuild restores reused rows after they leave the grid', () => {
  const xs = Float32Array.of(-160, 1e9, 160);
  const zs = Float32Array.of(0, 0, 0);
  const out = new Int32Array(xs.length);
  const grid = createCsrGrid();
  grid.build(xs, zs, xs.length);
  assert.equal(grid.queryRadius(0, 0, 0, out), 0);

  xs[1] = 0;
  grid.build(xs, zs, xs.length);
  const found = grid.queryRadius(0, 0, 160, out);
  assert.deepEqual(out.slice(0, found), Int32Array.of(0, 1, 2));
});

test('CSR segment visits a briefly crossed cell in both directions', () => {
  const grid = createCsrGrid();
  const out = new Int32Array(4);
  grid.build(Float32Array.of(150, 170, 190, 150), Float32Array.of(130, 150, 170, 170), out.length);

  const forward = grid.walkSegment(150, 130, 190, 170, out);
  assert.deepEqual(out.slice(0, forward), Int32Array.of(0, 1, 2));
  const backward = grid.walkSegment(190, 170, 150, 130, out);
  assert.deepEqual(out.slice(0, backward), Int32Array.of(2, 1, 0));
  const across = grid.walkSegment(-1e9, 150, 1e9, 150, out);
  assert.deepEqual(out.slice(0, across), Int32Array.of(0, 1));
});
