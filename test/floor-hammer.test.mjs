import assert from 'node:assert/strict';
import test from 'node:test';
import { floorRoom } from './helpers/swarm-floor.mjs';

for (const busy of [false, true]) {
  test(`Forge during ${busy ? 'an existing warning' : 'calm'} arms a full press warning and a dangerous return`, t => {
    const { bus, pad, pilot, arena, step, fund, buy, sales } = floorRoom(t);
    const ram = arena._toys.find(toy => toy.id === 'foundry_start_press_ram');
    const forge = pad('foundry-forge');
    const clocks = [];
    bus.on('foundry:machineClock', row => clocks.push(row));
    const time = busy ? ram.firstWarningDelayS + 0.1 : ram.trap.armS + 0.1;
    step(time);
    fund(forge.data.swarmFloorPad.price);
    buy(forge);
    assert.equal(sales.at(-1).kind, 'forge');
    step(time + 0.05);
    if (busy) {
      assert.equal(clocks.length, 0);
      step(time + ram.cycle.warningS + ram.cycle.surgeS);
    }
    assert.equal(clocks.length, 1);
    const clock = clocks[0];
    assert.equal(clock.trapTellS, ram.cycle.warningS);
    Object.assign(pilot.pos, ram.anvil);
    step(clock.startedAt + ram.cycle.warningS - 0.05);
    assert.equal(pilot.data.crusherCrushAt, undefined);
    step(clock.startedAt + ram.cycle.warningS + 0.05);
    assert.ok(Number.isFinite(pilot.data.crusherCrushAt));
  });
}
