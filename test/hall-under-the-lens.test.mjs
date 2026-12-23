import test from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_BAYS, FOUNDRY_HALL_START, ROOM_TALLEST_Y } from '../src/data/foundryHall.js';
import { FOUNDRY_LEVEL_PLAN, buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { foundryStencilRows } from '../src/render/arenaSets/foundryStencils.js';

const pillars = FOUNDRY_LEVEL_PLAN.solids.filter(s => s.obstacle === 'pillar');

test('nothing a pilot flies beside in the Foundry stands near the lens', () => {
  const rows = buildFoundryLevelRows();
  for (const kind of ['blocks', 'lamps', 'hot']) {
    const tall = rows[kind].filter(b => Math.abs(b[0]) < 2600 && Math.abs(b[2]) < 2000
      && b[1] + b[4] / 2 > ROOM_TALLEST_Y);
    assert.deepEqual(tall, [], `${kind} over ${ROOM_TALLEST_Y}`);
  }
});

test('each sawn column names its nearest bay, and none crowds the start pocket', () => {
  const digits = foundryStencilRows(FOUNDRY_LEVEL_PLAN).filter(r => r.cell < 10 && r.y !== undefined);
  assert.equal(digits.length, pillars.length * 2);
  for (const { local: { x, z }, top } of pillars) {
    assert.ok(Math.hypot(x - FOUNDRY_HALL_START.x, z - FOUNDRY_HALL_START.z) > 300);
    const [tens, ones] = digits.filter(r => Math.abs(r.x - x) < 20 && r.z === z).sort((a, b) => b.x - a.x);
    const bay = FOUNDRY_BAYS[tens.cell * 10 + ones.cell - 1];
    const d = Math.hypot(bay.x - x, bay.z - z);
    for (const other of FOUNDRY_BAYS) assert.ok(d <= Math.hypot(other.x - x, other.z - z) + 1e-9);
    assert.ok(tens.y > top && tens.y < top + 2);
  }
});
