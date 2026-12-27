import test from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_LEVEL_PLAN as plan } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { foundryOverChannel } from '../src/render/arenaSets/foundryUnderfloor.js';
import { buildPressJawGeometry } from '../src/render/arenaSets/foundryPressMachinery.js';
import { FOUNDRY_LIVE_PRESS_IDS, STENCIL_CELL, stencilCellUv } from '../src/render/arenaSets/foundryStencils.js';
import { foundryWearRows, WEAR } from '../src/render/arenaSets/foundryWear.js';

test('one tally, the wheel race and the rejects sit on steel, never on open grates', () => {
  const rows = foundryWearRows(plan);
  assert.equal(rows.filter(m => m.cell === WEAR.tally).length, 1);
  assert.equal(rows.filter(m => m.cell === WEAR.pan).length, 5);
  assert.ok(rows.some(m => m.cell === WEAR.race));
  for (const row of rows) {
    const rx = Math.abs(row.uz), rz = Math.abs(row.ux);
    const w = row.size / 2, h = (row.height ?? row.size) / 2;
    assert.ok(foundryOverChannel(row.x, row.z, rx*w + rz*h, rz*w + rx*h) < 1e-8);
    if (!row.crop) continue;
    const [x, y, width, height] = row.crop;
    assert.ok(x >= -1e-8 && y >= -1e-8 && x + width <= 1.000001 && y + height <= 1.000001);
  }
  const smile = stencilCellUv(STENCIL_CELL.smiley);
  const reversed = stencilCellUv(STENCIL_CELL.smileyFlip);
  assert.deepEqual(reversed, { ...smile, u0: smile.u1, u1: smile.u0 });
});

test('the existing jaw and stencil batches together stay below the previous jaw triangle count', () => {
  const jaw = buildPressJawGeometry();
  const presses = FOUNDRY_LIVE_PRESS_IDS.size;
  const triangles = jaw.index.count / 3 * presses + foundryWearRows(plan).length * 2;
  assert.ok(triangles <= (12 * 8 + 2 * 10) * presses);
  jaw.dispose();
});
