import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';
import { frameMorning } from '../src/render/opening/cabinet/morning.js';
import { lamps } from '../src/render/opening/cabinet/lamps.js';

test('the click is lamp 54 on the glass and the next nod is a visible place further right', () => {
  for (const [w, h] of [[1280, 720], [1024, 768], [2560, 1080]]) {
    const site = enterTare(), c = site.cabinet;
    const camera = new PerspectiveCamera(55.5, w / h, 2, 780);
    camera.rotation.x = -Math.PI / 2;
    const batch = lamps(), geometry = batch.dots.geometry;
    const positions = geometry.getAttribute('position');
    const x = i => (positions.getX(i) + 1) * w / 2;
    const y = i => (1 - positions.getY(i)) * h / 2;
    const click = { x: w * 0.85, y: h * 0.89 };
    function draw(pointer, lift = 0) {
      frameMorning(camera, new Vector3(), site.pilot.pos, c, 0, lift, 0);
      batch.draw(site, camera, pointer.x, pointer.y, site.state.simTime, w, h);
      assert.ok(Math.hypot(x(53) - pointer.x, y(53) - pointer.y) < 0.001);
    }
    draw(click);
    assert.equal(geometry.drawRange.count, 54);
    assert.equal(positions.getZ(0), positions.getZ(53));
    assert.ok(Math.abs(x(53) - x(52) - (x(52) - x(51))) < 0.01);
    const pointer = { x: click.x - 37, y: click.y - 18 };
    draw(pointer);
    const input = { ...site.state.input, pointer, aimWorld: { x: 110, z: -1126 } };
    for (let i = 0; i < 1100 && c.phase !== 'after'; i++) {
      if (c.roll?.waited && !c.roll.answered) pointer.y = click.y + 18;
      tickTare(site, input);
    }
    assert.equal(c.phase, 'after');
    draw(pointer);
    assert.equal(geometry.drawRange.count, 55);
    assert.ok(x(54) > click.x && x(54) < w - 10);
    const rest = y(54);
    for (let i = 0; i < 8; i++) tickTare(site, input);
    draw(pointer);
    assert.ok(y(54) - rest > 9 && y(54) < h);
    draw(pointer, 1);
    geometry.dispose();
    batch.dots.material.dispose();
  }
});
