// Three more meetings on the road, played with the real Rope, flight, solver and save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { roadFlight } from './helpers/roadFlight.mjs';
import { carriedWordPlant } from '../src/systems/plants/carriedWord.js';
import { outriderPlant } from '../src/systems/plants/outriderPlant.js';
import { stillEvenPlant } from '../src/systems/plants/stillEvenPlant.js';

const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const away = (h, mark, wu = 500) => {
  h.stand({ x: mark.x + 6000, z: mark.z }); h.run(5);
  h.stand({ x: mark.x + wu, z: mark.z }); h.run(3);
};
const haul = (h, to, speed) => (i) => {
  if (i % 6) return;
  const you = h.pilot().pos, d = Math.hypot(to.pos.x - you.x, to.pos.z - you.z) || 1;
  h.stand({ x: you.x, z: you.z }, { x: (to.pos.x - you.x) / d * speed, z: (to.pos.z - you.z) / d * speed });
};

test('the letter is thrown wide of her; bring it and the two of them are together there afterwards', async (t) => {
  const h = await roadFlight(t, carriedWordPlant);
  const her = h.meet('pl302', 'small one');
  h.until(() => h.part('pl302', 'canister'), 20);
  const letter = h.part('pl302', 'canister');
  h.run(6);
  const gap = dist(letter, her);
  h.run(10);
  assert.ok(dist(letter, her) > gap, 'she cannot catch it');
  h.catch(letter);
  h.until(() => h.mark('pl302'), 40, haul(h, her, 70));
  assert.equal(h.mark('pl302').ending, 'delivered');
  assert.deepEqual([h.said, h.paid], [['For her. I cannot stop.'], [140]]);
  const mark = h.mark('pl302');
  away(h, mark);
  assert.ok(dist(h.part('pl302', 'small one'), h.part('pl302', 'hauler')) < 130);
  const again = await h.reloaded();
  again.stand({ x: mark.x + 400, z: mark.z }); again.run(12);
  assert.equal(again.parts('pl302').length, 2);
  assert.deepEqual([again.said, again.paid], [[], []]);
});

test('let the letter go and she waits there alone', async (t) => {
  const h = await roadFlight(t, carriedWordPlant);
  h.meet('pl302', 'small one');
  h.until(() => h.mark('pl302'), 110);
  assert.equal(h.mark('pl302').ending, 'lost');
  assert.deepEqual(h.paid, []);
  away(h, h.mark('pl302'));
  assert.deepEqual(h.parts('pl302').map((e) => e.data.plants.pl302.role), ['small one']);
});

test('sit still for the outrider and they open a gap for you to ride in', async (t) => {
  const h = await roadFlight(t, outriderPlant);
  const rider = h.meet('pl184', 'outrider'), one = h.part('pl184', 'hauler 1'), two = h.part('pl184', 'hauler 2');
  h.run(3);
  const closed = dist(one, two);
  let nearest = Infinity;
  h.run(18, () => { nearest = Math.min(nearest, dist(rider, h.pilot())); });
  assert.ok(nearest > 60 && nearest < 220, `it looks you over (${nearest.toFixed(0)})`);
  h.run(8);
  assert.ok(dist(one, two) > closed + 120, 'the gap opens');
  h.until(() => h.mark('pl184'), 10, (i) => { if (i % 6 === 0) h.stand({ x: (one.pos.x + two.pos.x) / 2, z: (one.pos.z + two.pos.z) / 2 }, one.vel); });
  assert.equal(h.mark('pl184').ending, 'rode along');
  assert.deepEqual(h.said, ['Ride with us a while.']);
  away(h, h.mark('pl184'));
  assert.ok(h.part('pl184', 'outrider').data.lampFlashUntil > h.state.simTime - 1, 'it knows you');
});

test('cut a hauler out of the line and it drops its load; the outrider watches you ever after', async (t) => {
  const h = await roadFlight(t, outriderPlant);
  h.meet('pl184', 'outrider');
  const two = h.part('pl184', 'hauler 2');
  h.run(3);
  let scooped = 0;
  h.bus.on('pickup:collected', () => { scooped += 1; });
  h.catch(two);
  h.run(5);
  assert.equal(h.mark('pl184')?.ending, 'cut out');
  assert.deepEqual([h.said, h.paid], [['Take the load. Let go.'], []]);
  assert.equal(h.state.entityList.filter((e) => e.alive !== false && e.data?.jettisonedCargo && dist(e, two) < 260).length + scooped, 2);
  h.rope(two);
  away(h, h.mark('pl184'), 300);
  h.run(6);
  const rider = h.part('pl184', 'outrider');
  const face = Math.atan2(h.pilot().pos.z - rider.pos.z, h.pilot().pos.x - rider.pos.x);
  assert.ok(Math.abs(Math.sin(rider.rot - face)) < 0.3 && dist(rider, h.pilot()) > 180, 'nose on you, at a distance');
});

test('hold your line for three and Juno settles up; then she runs at you whenever you pass', async (t) => {
  const h = await roadFlight(t, stillEvenPlant);
  const her = h.meet('pl110', 'juno');
  let nearest = Infinity;
  h.until(() => h.mark('pl110'), 60, () => { nearest = Math.min(nearest, dist(her, h.pilot())); });
  assert.ok(nearest > 45 && nearest < 190, `close (${nearest.toFixed(0)}) and never into you`);
  assert.equal(h.mark('pl110').ending, 'even');
  assert.deepEqual(h.said, ['Still even.']);
  away(h, h.mark('pl110'), 700);
  const again = h.part('pl110', 'juno');
  let closest = Infinity;
  h.run(8, () => { closest = Math.min(closest, dist(again, h.pilot())); });
  assert.ok(closest < 200, 'one more for the road');
});

test('swerve every time and there is nothing in it', async (t) => {
  const h = await roadFlight(t, stillEvenPlant);
  const her = h.meet('pl110', 'juno');
  h.run(75, (i) => {
    if (i % 6 || dist(her, h.pilot()) > 500) return;
    const you = h.pilot().pos, d = dist(her, h.pilot()) || 1;
    h.stand({ x: you.x, z: you.z }, { x: -(her.pos.z - you.z) / d * 120, z: (her.pos.x - you.x) / d * 120 });
  });
  assert.equal(h.mark('pl110'), null);
  assert.deepEqual([h.said, h.paid], [[], []]);
});

test('catch Juno on the Rope as she goes by and that settles it; run into her and she loses a door', async (t) => {
  const h = await roadFlight(t, stillEvenPlant);
  const her = h.meet('pl110', 'juno');
  h.until(() => dist(her, h.pilot()) < 200, 20);
  h.catch(her);
  h.run(2);
  h.rope(her);
  h.until(() => h.mark('pl110'), 20);
  assert.equal(h.mark('pl110').ending, 'even');
  await h.close();
  const b = await roadFlight(t, stillEvenPlant);
  const juno = b.meet('pl110', 'juno');
  b.until(() => dist(juno, b.pilot()) < 260, 20);
  b.bus.emit('physics:impact', { aId: juno.id, bId: b.state.playerId, impulse: juno.mass * 30, tick: b.state.tick });
  b.run(1);
  assert.equal(b.mark('pl110')?.ending, 'dented');
  assert.deepEqual(b.said, ['That was my good door.']);
  b.run(12);
  assert.ok(b.part('pl110', 'door') && !b.part('pl110', 'juno'));
});

test('shoot at the passing hauler and it throws the letter there and then, and runs', async (t) => {
  const h = await roadFlight(t, carriedWordPlant);
  h.meet('pl302', 'small one');
  const hauler = h.part('pl302', 'hauler');
  h.run(1);
  assert.equal(h.part('pl302', 'canister'), null);
  h.shoot(hauler);
  h.run(1);
  assert.ok(h.part('pl302', 'canister'), 'thrown early');
  h.run(3);
  assert.ok(Math.hypot(hauler.vel.x, hauler.vel.z) > 140, 'and gone');
});
