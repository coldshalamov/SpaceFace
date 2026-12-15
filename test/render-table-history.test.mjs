import assert from 'node:assert/strict';
import test from 'node:test';
import { SIM_DT } from '../src/core/clock.js';
import {
  RENDER_TABLE_VERSION, createRenderTable, createRenderTableReader, createRenderTableWriter,
} from '../src/core/renderTable.js';

test('shared and recycled transfers bracket the same four ticks through bursts, wrap and reset', () => {
  assert.equal(RENDER_TABLE_VERSION, 10);
  const shared = createRenderTable({ capacity: 2 });
  const a = createRenderTableReader(shared);
  const b = createRenderTableReader(null, { transfer: true });
  const direct = createRenderTableWriter(shared);
  const wire = createRenderTableWriter(createRenderTable({ capacity: 2, transfer: true }));
  let buffer;
  const ship = { id: 1, pos: { x: 0, z: 0 } };
  const state = { entities: new Map([[1, ship]]) };
  function step(tick, send) {
    ship.pos.x = tick;
    const rate = tick % 2 ? 1 : 0.88;
    for (const writer of [direct, wire]) {
      writer.writeTick(state, tick, tick * SIM_DT, 1000 + tick * 20, null, { rate });
    }
    if (!send) return;
    buffer = wire.takeTransfer(buffer);
    assert.ok(b.acceptTransfer(buffer));
    new Uint8Array(buffer).fill(0); // main already returned the buffer to the worker
    for (const back of [5, 2.5, 1.5, 1, 0.5, 0, -1, NaN]) {
      const time = (tick - back) * SIM_DT;
      const left = a.bracket(time), right = b.bracket(time);
      for (const key of ['slotA', 'slotB']) {
        const expected = left[key], actual = right[key];
        assert.equal(actual.tick, expected.tick);
        assert.equal(actual.rate, expected.rate);
        assert.equal(actual.deadlineMs, expected.deadlineMs);
        assert.deepEqual(actual.rows, expected.rows);
      }
      for (const key of ['alpha', 'spanS', 'extraS', 'epoch']) assert.equal(right[key], left[key]);
    }
  }
  for (let tick = 1; tick <= 6; tick++) step(tick, true);
  const held = b.bracket(3.25 * SIM_DT);
  assert.equal(held.slotA.tick, 3);
  assert.equal(held.slotB.tick, 4);
  for (let tick = 7; tick <= 18; tick++) step(tick, tick === 18);
  assert.equal(b.bracket(0).slotA.tick, 15);
  step(19, false);
  step(20, true);
  assert.equal(b.bracket(0).slotA.tick, 17);
  direct.reset();
  wire.reset();
  step(21, true);
  assert.equal(b.bracket(0).slotA.tick, 21);
});
