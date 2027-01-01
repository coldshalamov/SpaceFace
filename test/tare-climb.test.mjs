import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';

const north = { moveX: 0, moveZ: -1, aimWorld: { x: 0, z: -1850 } };
const up = tick => ({ moveZ: -1, moveX: 0, aimWorld: { x: 0, z: -1850 }, rope: tick === 1300 });

function play() {
  const site = enterTare('climb');
  for (let tick = 0; tick < 6000 && !site.climb.done; tick++) tickTare(site, up(tick));
  return site;
}

test('hold W up the climb, pull the jib at 1300 and count four hundred lamps', () => {
  const site = play(), c = site.climb;
  assert.ok(c.done);
  const start = c.start ?? 0;
  const at = typeof c.done === 'number' ? c.done - start : site.state.simTime - start;
  assert.ok(at >= 86 && at <= 95, at.toFixed(2));
  assert.equal(c.lamps, 400);
  assert.equal(c.cutters.length, 6);
  assert.ok(c.jib.taken);
  assert.ok(c.barges.some(b => b.at !== null));
});

test('the same climb leaves the same wreck on replay', () => {
  function wreck() {
    const site = play(), c = site.climb, w = c.w || c.breakage;
    return {
      simTime: site.state.simTime, done: c.done, lamps: c.lamps,
      cutters: c.cutters.map(b => [b.at, b.x, b.z]),
      jib: [c.jib.taken, c.jib.x, c.jib.z, c.jib.angle],
      barges: c.barges.map(b => [b.at, b.x, b.z]),
      pilot: [site.pilot.pos.x, site.pilot.pos.z],
      wreck: w ? [w.things.map(t => t.at), w.pieces] : null,
    };
  }
  assert.deepEqual(wreck(), wreck());
});

test('holding W from cabinet-out reaches the climb inside 45 seconds', () => {
  const site = enterTare('cabinet-out');
  for (let tick = 0; tick < 2700 && !site.climb; tick++) tickTare(site, north);
  assert.ok(site.climb);
  assert.ok(site.state.simTime <= 45, String(site.state.simTime));
});
