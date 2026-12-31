// Three more meetings on the road, played with the real Rope, flight, solver and save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { roadFlight } from './helpers/roadFlight.mjs';
import { darkStretchPlant } from '../src/systems/plants/darkStretchPlant.js';
import { deadStickPlant } from '../src/systems/plants/deadStickPlant.js';
import { tickingCratePlant } from '../src/systems/plants/tickingCratePlant.js';

const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const away = (h, mark, wu = 500) => {
  h.stand({ x: mark.x + 6000, z: mark.z }); h.run(5);
  h.stand({ x: mark.x + wu, z: mark.z }); h.run(3);
};

test('the lone hauler dithers alone, crosses beside you, and lamps stand along the stretch from then on', async (t) => {
  const h = await roadFlight(t, darkStretchPlant);
  const hauler = h.meet('pl132', 'hauler');
  const start = { ...hauler.pos };
  h.run(22);
  assert.ok(Math.hypot(hauler.pos.x - start.x, hauler.pos.z - start.z) < 200, 'by himself he gets nowhere');
  const beside = (i) => { if (i % 6 === 0) h.stand({ x: hauler.pos.x + 60, z: hauler.pos.z - 110 }, hauler.vel); };
  h.run(8, beside);
  const got = Math.hypot(hauler.pos.x - start.x, hauler.pos.z - start.z);
  assert.ok(got > 300, `with you he goes (${got.toFixed(0)})`);
  h.stand({ x: hauler.pos.x + 900, z: hauler.pos.z - 700 }); h.run(3);
  assert.ok(Math.hypot(hauler.vel.x, hauler.vel.z) < 45, 'leave him and he stops');
  h.until(() => h.mark('pl132'), 30, beside);
  assert.equal(h.mark('pl132').ending, 'across');
  assert.deepEqual(h.said, ['Did not feel so far.']);
  const mark = h.mark('pl132');
  away(h, mark);
  assert.equal(['lamp 1', 'lamp 2', 'lamp 3'].filter((role) => h.part('pl132', role)).length, 3);
  const again = await h.reloaded();
  again.stand({ x: mark.x + 500, z: mark.z }); again.run(3);
  assert.ok(again.part('pl132', 'lamp 2'), 'the lamps are still there');
});

test('frighten the lone hauler and he goes home, and is at the edge the next time', async (t) => {
  const h = await roadFlight(t, darkStretchPlant);
  const hauler = h.meet('pl132', 'hauler');
  h.shoot(hauler); h.run(1);
  assert.equal(h.mark('pl132')?.ending, 'turned back');
  assert.deepEqual([h.said, h.paid], [[], []]);
  away(h, h.mark('pl132'));
  assert.ok(h.part('pl132', 'hauler'));
  assert.equal(h.part('pl132', 'lamp 1'), null);
});

test('the dead stick misses its friend by itself', async (t) => {
  const h = await roadFlight(t, deadStickPlant);
  const glider = h.meet('pl249', 'glider');
  h.run(3);
  const course = Math.atan2(glider.vel.z, glider.vel.x);
  h.run(15);
  assert.ok(Math.abs(Math.atan2(glider.vel.z, glider.vel.x) - course) < 0.05, 'straight as a ruler');
  h.until(() => h.mark('pl249'), 60);
  assert.equal(h.mark('pl249').ending, 'missed');
  assert.deepEqual([h.said, h.paid], [[], []]);
  h.run(40);
  assert.equal(h.part('pl249', 'glider'), null, 'it has gone');
  assert.ok(h.part('pl249', 'friend'), 'the friend has not');
});

test('a moment on the Rope puts the dead stick into its friend’s hands', async (t) => {
  const h = await roadFlight(t, deadStickPlant);
  const glider = h.meet('pl249', 'glider'), friend = h.part('pl249', 'friend');
  h.run(4);
  h.catch(glider);
  h.until(() => h.mark('pl249'), 60, (i) => {
    if (i % 6) return;
    const you = h.pilot().pos, d = Math.hypot(friend.pos.x - you.x, friend.pos.z - you.z) || 1;
    h.stand({ x: you.x, z: you.z }, { x: (friend.pos.x - you.x) / d * 80, z: (friend.pos.z - you.z) / d * 80 });
  });
  assert.equal(h.mark('pl249').ending, 'home');
  assert.deepEqual(h.said, ['Never needed a hand before.']);
  h.rope(glider);
  const mark = h.mark('pl249');
  away(h, mark);
  assert.ok(dist(h.part('pl249', 'glider'), h.part('pl249', 'friend')) < 120, 'side by side');
});

test('take the ticking crate off his hands, gently, and he pays; it goes on ticking', async (t) => {
  const h = await roadFlight(t, tickingCratePlant);
  const crate = h.meet('pl156', 'crate'), hauler = h.part('pl156', 'hauler');
  const at = dist(crate, hauler);
  h.run(9);
  assert.ok(dist(crate, hauler) > at + 30, 'he backs away from it');
  let turned = 0;
  h.run(4, () => { turned = Math.max(turned, Math.abs(crate.angVel || 0)); });
  assert.ok(turned > 0.5, 'it hops');
  h.catch(crate);
  h.until(() => h.mark('pl156'), 25, () => h.stand({ x: h.pilot().pos.x, z: h.pilot().pos.z }, { x: -70, z: 0 }));
  assert.equal(h.mark('pl156').ending, 'taken away');
  assert.deepEqual([h.said, h.paid], [['It ticks. Take it. Gently.'], [160]]);
  assert.equal(h.state.entities.get(crate.id), crate, 'and it is still yours');
});

test('three hard knocks and it goes off, and everything near it goes flying', async (t) => {
  const h = await roadFlight(t, tickingCratePlant);
  const crate = h.meet('pl156', 'crate'), hauler = h.part('pl156', 'hauler');
  h.stand({ x: crate.pos.x - 400, z: crate.pos.z });
  h.run(1);
  const knock = () => h.bus.emit('physics:impact', { aId: crate.id, bId: -1, impulse: crate.mass * 40, tick: h.state.tick });
  knock(); knock(); knock();
  assert.equal(h.mark('pl156'), null, 'the frames of one knock are one knock');
  h.run(1); knock(); h.run(1);
  assert.equal(h.mark('pl156'), null);
  h.put(hauler, { x: crate.pos.x + 90, z: crate.pos.z });
  knock(); h.step(3);
  assert.equal(h.mark('pl156')?.ending, 'went off');
  assert.ok(Math.hypot(hauler.vel.x, hauler.vel.z) > 30, 'him too');
  assert.notEqual(h.state.entities.get(crate.id), crate);
  assert.deepEqual(h.paid, []);
  away(h, h.mark('pl156'));
  assert.equal(h.parts('pl156').length, 4, 'bits of a clock');
});

test('shoot the clock hauler and the crate is all yours: he runs, and it sits ticking where he left it', async (t) => {
  const h = await roadFlight(t, tickingCratePlant);
  const hauler = h.meet('pl156', 'hauler');
  h.stand({ x: hauler.pos.x + 60, z: hauler.pos.z - 260 });
  h.run(4);
  h.shoot(hauler);
  h.run(3);
  assert.equal(h.mark('pl156')?.ending, 'left');
  assert.ok(Math.hypot(hauler.vel.x, hauler.vel.z) > 100, 'he runs');
  assert.deepEqual(h.paid, [], 'and nobody pays you for it');
  away(h, h.mark('pl156'));
  assert.deepEqual(h.parts('pl156').map((e) => e.data.plants.pl156.role), ['crate']);
});

test('a shot in the dead stick’s old tanks pushes it off its line; shoot the friend and it goes home', async (t) => {
  const h = await roadFlight(t, deadStickPlant);
  const glider = h.meet('pl249', 'glider');
  h.run(6);
  const course = Math.atan2(glider.vel.z, glider.vel.x);
  h.stand({ x: glider.pos.x + Math.sin(course) * 200, z: glider.pos.z - Math.cos(course) * 200 });
  for (let i = 0; i < 3; i += 1) { h.shoot(glider, 1); h.run(0.5); }
  const turned = Math.atan2(glider.vel.z, glider.vel.x) - course;
  assert.ok(Math.atan2(Math.sin(turned), Math.cos(turned)) > 0.2, `away from your guns (${turned.toFixed(2)})`);
  h.run(3);
  const later = Math.atan2(glider.vel.z, glider.vel.x) - course;
  assert.ok(Math.atan2(Math.sin(later), Math.cos(later)) > 0.2, 'and it keeps the new line');
  h.shoot(h.part('pl249', 'friend'));
  h.run(1);
  assert.equal(h.mark('pl249')?.ending, 'missed');
});
