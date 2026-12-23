import assert from 'node:assert/strict';
import test from 'node:test';
import { createFloatingText } from '../src/ui/floatingText.js';
import { floorRoom } from './helpers/swarm-floor.mjs';
import { installDom } from './helpers/mini-dom.mjs';

test('one affordable rack bearing per round, only in an open fight', t => {
  const { state, bus, pilot, pad, step, fund } = floorRoom(t);
  const dom = installDom();
  t.after(() => dom.restore());
  const helpers = { worldToScreen: () => ({ x: 1800, y: 360, onScreen: false }) };
  const labels = createFloatingText({ state, bus, helpers });
  t.after(() => labels.destroy());
  const pointer = time => {
    step(time);
    labels.update(1 / 60);
    return labels.floorPadDots.shop;
  };
  pilot.hull = pilot.hullMax / 4;
  fund(199);
  assert.equal(pointer(20), null);
  fund(1);
  assert.equal(pointer(21)?.id, pad('foundry-repair-rack').id);
  assert.equal(pointer(28)?.price, 200);
  assert.equal(pointer(29), null);
  assert.equal(pointer(50), null);
  bus.emit('run:waveStarted', { wave: 4 });
  assert.equal(pointer(69), null);
  bus.emit('swarm:bossHp', { alive: true, frac: 1 });
  assert.equal(pointer(72), null);
});
