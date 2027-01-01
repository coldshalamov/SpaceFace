import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';
import { CARRY, YOU } from '../src/features/tare/cabinet.js';
import { shots } from '../src/render/opening/cabinet/shots.js';
import { lamps } from '../src/render/opening/cabinet/lamps.js';

const seen = (camera, x, y, z) => new Vector3(x, y, z).project(camera);
const inside = v => Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1;

test('the pointer is under the hand, and every shot of the rack has in it what it is about', () => {
  for (const [w, h] of [[1280, 720], [1024, 768], [2560, 1080]]) {
    const site = enterTare(), c = site.cabinet, camera = new PerspectiveCamera(50, w / h, 2, 780);
    const shoot = shots(camera, site), batch = lamps(), pos = batch.dots.geometry.getAttribute('position');
    const input = { ...site.state.input, pointer: { x: w * 0.6, y: h * 0.6 }, aimWorld: { x: 100, z: -1130 } };
    const you = () => seen(camera, site.pilot.pos.x, 0, site.pilot.pos.z);
    let drawer = 0, gate = 0;
    for (let i = 0; i < 3000 && c.phase !== 'file'; i++) {
      if (c.roll?.waited && !c.roll.answered) input.pointer = { x: w * 0.6, y: h * 0.6 + 18 };
      tickTare(site, input);
      const now = site.state.simTime;
      shoot(1 / 60, now);
      if (c.phase === 'roll' && !c.roll.nods.has(CARRY)) assert.ok(inside(you()), `612 is out of its own shot at ${now}`);
      if (c.phase === 'after' && now - c.at > 1.5) { drawer++; assert.ok(inside(seen(camera, 121, 0, -1125)), 'the empty drawer is out of its shot'); }
      if (c.phase === 'lid' && now - c.at > 3 && now - c.at < 7) { gate++; assert.ok(inside(seen(camera, 0, 0, -1250)), 'the gate is out of its shot'); }
    }
    assert.ok(drawer && gate);
    batch.draw(site, camera, input.pointer.x, input.pointer.y, site.state.simTime, w, h);
    const mine = [...c.people.keys()].filter(id => id !== CARRY).indexOf(YOU);
    assert.ok(Math.hypot((pos.getX(mine) + 1) * w / 2 - input.pointer.x, (1 - pos.getY(mine)) * h / 2 - input.pointer.y) < 0.01);
    batch.dots.geometry.dispose();
    batch.dots.material.dispose();
  }
});

test('flying, it is behind you and forward is the way out', () => {
  const site = enterTare(), c = site.cabinet, camera = new PerspectiveCamera(50, 16 / 9, 2, 780), shoot = shots(camera, site);
  const input = { ...site.state.input, pointer: { x: 0, y: 0 }, aimWorld: { x: 100, z: -1130 } };
  for (let i = 0; i < 400 && ['dark', 'lamps'].includes(c.phase); i++) { tickTare(site, input); shoot(1 / 60, site.state.simTime); }
  input.moveZ = 1;
  for (let i = 0; i < 150; i++) { tickTare(site, input); shoot(1 / 60, site.state.simTime); }
  const you = seen(camera, site.pilot.pos.x, 0, site.pilot.pos.z);
  assert.ok(inside(you) && Math.abs(you.x) < 0.4, 'you are not in your own picture');
  assert.ok(camera.position.z < site.pilot.pos.z);
  assert.ok(new Vector3(0, 0, -1).applyQuaternion(camera.quaternion).z > 0.7);
});
