import test from 'node:test';
import assert from 'node:assert/strict';
import { DisplayClock, SIM_DT } from '../src/core/clock.js';
import {
  createRenderTable, createRenderTableReader, createRenderTableWriter, sampleRenderPose,
} from '../src/core/renderTable.js';

const interval = SIM_DT * 1000;
const origin = 70000;

for (const hz of [20, 30, 60, 144]) {
  test(`frame-clock: ${hz} Hz samples committed 60 Hz poses without drift or extrapolation`, () => {
    const clock = new DisplayClock();
    for (let i = 0; i <= hz; i++) {
      const time = 1 + i / hz;
      const tick = Math.floor(time * 60 + 1e-9);
      const snap = { valid: true, simTime: tick * SIM_DT, wallStampMs: origin + tick * interval };
      const sample = clock.timeOf(snap, origin + time * 1000);
      assert.ok(Math.abs(sample - (time - SIM_DT)) < 1e-9);
      assert.ok(sample <= snap.simTime);
    }
  });
}

test('a delayed frame holds at the newest pose, a rate change never rewinds and a new life resets', () => {
  const clock = new DisplayClock();
  const snap = { valid: true, simTime: 6, wallStampMs: origin, lifecycleGeneration: 1 };
  const half = clock.timeOf(snap, origin + interval, 0.5);
  assert.ok(Math.abs(half - (6 - SIM_DT / 2)) < 1e-9);
  assert.equal(clock.timeOf(snap, origin + interval * 2, 0.03), half);
  assert.equal(clock.timeOf(snap, origin + 5000, 0.03), 6);
  assert.equal(clock.timeOf({ ...snap, lifecycleGeneration: 2, simTime: 1 }, origin, 0), 1);
  assert.ok(Number.isNaN(clock.timeOf({ valid: false }, origin)));
});

for (const transfer of [false, true]) {
  test(`${transfer ? 'transfer' : 'shared'}: slow display gets adjacent ticks even after a full ring lap`, () => {
    const table = createRenderTable({ capacity: 1, transfer, shared: !transfer });
    const reader = createRenderTableReader(transfer ? null : table, { transfer });
    const writer = createRenderTableWriter(table);
    const clock = new DisplayClock();
    const ship = { id: 7, alive: true, occupantGeneration: 3, pos: { x: 0, y: 0, z: 0 } };
    const state = { entities: new Map([[7, ship]]) };
    let recycled;
    function step(tick, send) {
      ship.pos.x = tick * tick / 10;
      writer.writeTick(state, tick, tick * SIM_DT, origin + tick * interval, null, { stepCount: tick });
      writer.completeSteps(tick);
      if (transfer && send) {
        recycled = writer.takeTransfer(recycled);
        assert.equal(reader.acceptTransfer(recycled), true);
      }
    }
    function sample(tick) {
      const now = origin + (tick + 0.5) * interval;
      reader.latest(); // an intervening journal read must not consume display progress
      const { snapshot, advanced } = reader.read(now);
      assert.ok(advanced);
      assert.equal(reader.completedSteps(), tick);
      const pair = reader.bracket(clock.timeOf(snapshot, now), {}, snapshot);
      assert.equal(pair.slotA.tick, tick - 1);
      assert.equal(pair.slotB.tick, tick);
      assert.ok(Math.abs(pair.alpha - 0.5) < 1e-9);
      const pose = sampleRenderPose(reader, pair, 7, 3, {});
      assert.ok(Math.abs(pose.x - ((tick - 1) ** 2 + tick ** 2) / 20) < 1e-8);
      return pair;
    }
    step(1, true);
    step(2, true);
    const held = sample(2);
    for (let i = 3; i <= 16; i++) step(i, i === 16);
    reader.latest();
    assert.equal(held.slotA.tick, 1);
    assert.equal(held.slotB.tick, 2);
    sample(16);
    step(17, true);
    step(18, true);
    sample(18);
    writer.reset();
    step(19, true);
    const { snapshot } = reader.read(1000);
    assert.equal(reader.bracket(0, {}, snapshot).slotA, snapshot, 'no cross-epoch interpolation');
  });
}
