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

test('compact transfers align variable recipes and acquisition data before rows and shots', () => {
  const ship = { id: 7, pos: { x: 0, z: 0 } };
  const state = { entities: new Map([[7, ship]]) };
  const recipes = [null, Uint8Array.of(31), Uint8Array.of(81, 82, 83, 84, 85, 86, 87, 88, 89)];
  const writer = createRenderTableWriter(createRenderTable({ transfer: true, capacity: 1 }), {
    actors: {
      begin() {}, writeActor() { return true; }, confirmPublication() {},
      playerRecipe() { return { playerRecipeKey: 1, playerRecipeBytes: recipes[state.tick] }; },
    },
    acquisition({ tick }, views) {
      views.acquisition.fill(tick, 0, 3);
      return { acquisitionLength: 3 };
    },
    groups: { projectiles({ tick }, view) { view.rows[0] = 100 + tick; return { rowCount: 1 }; } },
  });
  for (const tick of [1, 2]) {
    state.tick = ship.pos.x = tick;
    writer.writeTick(state, tick, tick * SIM_DT, 0, null, null, null, { epoch: 1 });
  }
  const reader = createRenderTableReader(null, { transfer: true });
  const buffer = writer.takeTransfer();
  assert.ok(buffer.byteLength < 8192, 'both frames fit inside one former blob reservation');
  assert.equal(reader.acceptTransfer(buffer.slice(0, 128)), false);
  assert.equal(reader.acceptTransfer(buffer), true);
  new Uint8Array(buffer).fill(0);
  const { slotA, slotB } = reader.bracket(1.5 * SIM_DT);
  for (const slot of [slotA, slotB]) {
    assert.deepEqual(slot.combat.playerRecipeBytes, recipes[slot.tick]);
    assert.deepEqual(slot.combat.acquisitionBytes, new Uint8Array(3).fill(slot.tick));
    assert.equal(slot.rows[slot.combat.layout.X], slot.tick);
    assert.equal(slot.projectiles[0], 100 + slot.tick);
  }
});
