import test from 'node:test';
import assert from 'node:assert/strict';
import * as fx from '../src/render/vfx/shipTrickVfx.js';

function fixture() {
  const lines = [], ship = { id: 1, pos: { x: 0, y: 8, z: 0 }, vel: { x: 1, y: 9, z: 0 },
    prevPos: { x: 0, y: -16, z: 0 } };
  const owner = { state: { render: { frameRecord: { fallbackAlpha: .25 } } },
    _spawnProjectileTrailStreak(...line) { lines.push(line); } };
  return { owner, ship, view: { ship, opacity: 1 }, lines };
}

test('plate, keel marks and pilot tricks follow the drawn height and preserve reduced motion', () => {
  const { owner, ship, view, lines } = fixture();
  fx.presentPlate(owner, view, ship, true);
  fx.presentMark(owner, view, ship, false);
  assert.equal(lines.length, 16);
  assert.ok(lines.every(a => a[13] === 9));
  fx.presentBurn(owner, view, ship, 0);
  fx.presentFling(owner, view, ship, 25, 0, 20);
  fx.presentCatch(owner, view, ship, { pos: { x: 56, z: 0 } }, 60);
  assert.equal(lines.length, 55);
  assert.ok(lines.every(a => a[1] === -9.5));
  view.still = true;
  lines.length = 0;
  fx.presentPlate(owner, view, ship, false);
  assert.equal(lines.length, 0);
  fx.presentPlate(owner, view, ship, true);
  assert.equal(lines.length, 8);
  assert.ok(lines.every(a => a[3] === .4 && !a[8] && !a[9] && !a[13]));
});

test('impact and pickup heights take precedence over the pilot, and deck scrapes stay down', () => {
  const { owner, ship, view, lines } = fixture();
  const p = { x: 3, y: 0, z: 9, dx: 1, dz: 0, speed: 13, mass: 9, charge: .6 };
  fx.presentBowl(owner, view, p, 1, 0, 1, false);
  fx.presentBroadside(owner, view, ship, p);
  fx.presentAnchor(owner, view, ship, p);
  assert.ok(lines.every(a => a[1] === .5));
  lines.length = 0;
  fx.presentTrawl(owner, view, { ...p, y: -.5 });
  assert.equal(lines.length, 5);
  assert.ok(lines.every(a => a[1] === 0 && a[14] === 0));
  lines.length = 0;
  fx.presentCurve(owner, view, ship, { pos: { x: 150, y: 10, z: 0 } });
  assert.deepEqual(lines.map(a => a[1]), [-5.5, -1.5, 2.5, 6.5]);
  assert.equal(lines[2][14], 20 / Math.hypot(150, 20));
});
