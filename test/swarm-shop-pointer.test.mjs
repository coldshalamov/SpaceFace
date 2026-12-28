import assert from 'node:assert/strict';
import test from 'node:test';
import { createFloatingText } from '../src/ui/floatingText.js';
import { createThreatHalo } from '../src/ui/threatHalo.js';
import { drawThreatHaloRecords } from '../src/ui/markerCanvas.js';
import { floorRoom } from './helpers/swarm-floor.mjs';
import { installDom } from './helpers/mini-dom.mjs';

test('one affordable rack bearing per round, only in an open fight', t => {
  const { state, bus, pilot, pad, step, fund } = floorRoom(t);
  const dom = installDom();
  t.after(() => dom.restore());
  const projection = { x: 1800, y: 360, onScreen: false, behind: false };
  const helpers = { worldToScreen: () => projection };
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
  projection.behind = true;
  assert.equal(pointer(20.5), null);
  projection.behind = false;
  assert.equal(pointer(21)?.id, pad('foundry-repair-rack').id);
  assert.equal(pointer(28)?.price, 200);
  assert.equal(pointer(29), null);
  assert.equal(pointer(50), null);
  bus.emit('run:waveStarted', { wave: 4 });
  assert.equal(pointer(69), null);
  bus.emit('swarm:bossHp', { alive: true, frac: 1 });
  assert.equal(pointer(72), null);
});

test('the Scrap price points outwards and clears the XP rail and screen edges', t => {
  const { state, bus, pilot } = floorRoom(t);
  const dom = installDom();
  t.after(() => dom.restore());
  const halo = createThreatHalo(document.createElement('div'), bus);
  t.after(() => halo.destroy());
  const project = () => ({ onScreen: true, x: 640, y: 360 });
  for (const [edge, x, y, tip] of [
    ['top', 350, -30, [0, -18]], ['left', -200, 350, [-37, 0]],
    ['right', 1400, 350, [37, 0]], ['bottom', 710, 900, [0, 18]],
  ]) {
    halo.update(pilot, state, project, null, true, null, null, { width: 1280, height: 720, project }, { x, y, price: 200 });
    const rec = halo.records;
    assert.equal(rec.price, 200, edge);
    assert.equal(rec.priceEdge, edge);
    const calls = [];
    const ctx = new Proxy({}, { get: (_, method) => (...args) => calls.push([method, ...args]) });
    const words = [];
    const layer = { colors: { lampHot: '#ffd98c' }, inkText: (_, text, x, y, style) => words.push([text, style.fill]) };
    drawThreatHaloRecords(ctx, layer, rec, 0, true);
    assert.deepEqual(words, [['200', '#ffd98c']]);
    const [, dx, dy] = calls.find(([name]) => name === 'moveTo');
    assert.deepEqual([dx, dy], tip);
    assert.ok(rec.priceY + Math.min(dy, -11) >= 24 && rec.priceY + Math.max(dy, 11) <= 714);
    assert.ok(rec.priceX + Math.min(dx, -30) >= 6 && rec.priceX + Math.max(dx, 30) <= 1274);
  }
});
