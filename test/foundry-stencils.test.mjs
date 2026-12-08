import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { FOUNDRY_LEVEL_PLAN } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import {
  FOUNDRY_STENCIL_TEXTURE_PATH, MAX_SMILEY_TAGS, STENCIL_CELL, buildFoundryStencilGeometry, foundryStencilRows,
} from '../src/render/arenaSets/foundryStencils.js';

test('Foundry stencils: deterministic, sparse, and the smiley is rationed to three tags', () => {
  const rows = foundryStencilRows(FOUNDRY_LEVEL_PLAN);
  assert.deepEqual(rows, foundryStencilRows(FOUNDRY_LEVEL_PLAN));
  assert.ok(rows.length > 40 && rows.length < 400);
  const tags = rows.filter(r => r.cell === STENCIL_CELL.smiley || r.cell === STENCIL_CELL.smileyFlip);
  assert.ok(tags.length >= 1 && tags.length <= MAX_SMILEY_TAGS);
  assert.ok(existsSync(new URL(`../${FOUNDRY_STENCIL_TEXTURE_PATH}`, import.meta.url)));
});

test('Foundry stencils: every quad is flat and faces up', () => {
  const rows = foundryStencilRows(FOUNDRY_LEVEL_PLAN);
  const g = buildFoundryStencilGeometry(rows);
  const p = g.getAttribute('position');
  const idx = g.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    const e1 = [p.getX(b) - p.getX(a), p.getZ(b) - p.getZ(a)];
    const e2 = [p.getX(c) - p.getX(a), p.getZ(c) - p.getZ(a)];
    assert.ok(e1[1] * e2[0] - e1[0] * e2[1] > 0, 'triangle faces +y');
  }
  const ys = new Set(); for (let i = 0; i < p.count; i++) ys.add(p.getY(i));
  assert.equal(ys.size, 1);
});

test('Foundry stencils: every BAY label is whole, reads toward -x, and spells its bay number', () => {
  const rows = foundryStencilRows(FOUNDRY_LEVEL_PLAN);
  const bays = rows.filter(r => r.cell === STENCIL_CELL.bay);
  assert.ok(bays.length > 20);
  for (const bay of bays) {
    const digits = rows.filter(r => r.cell < 10 && r.z === bay.z && r.x < bay.x && r.x > bay.x - 110).sort((a, b) => b.x - a.x);
    assert.equal(digits.length, 2, `BAY at ${bay.x},${bay.z} carries two digits`);
    const n = digits[0].cell * 10 + digits[1].cell;
    assert.ok(n >= 1 && n <= 42);
  }
  assert.equal(rows.filter(r => r.cell < 10).length, bays.length * 2, 'no lone digits');
});
