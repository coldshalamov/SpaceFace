// Three meetings on the road, played with the real Rope, flight, solver and save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openWater, roadFlight } from './helpers/roadFlight.mjs';
import { brokenTollPlant } from '../src/systems/plants/brokenTollPlant.js';
import { chasedThiefPlant } from '../src/systems/plants/chasedThiefPlant.js';
import { tankerWakePlant } from '../src/systems/plants/tankerWakePlant.js';

const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

test('the toll raider plants himself in your way wherever you turn, and asks once', async (t) => {
  const h = await roadFlight(t, brokenTollPlant);
  const raider = h.meet('pl131', 'raider');
  assert.ok(dist(raider, h.pilot()) > 800, 'he comes in from beyond your view');
  h.until(() => dist(raider, h.pilot()) < 260, 25);
  // Turn right round: he is in front again.
  const from = { ...h.pilot().pos };
  h.run(9, () => { h.stand({ x: h.pilot().pos.x, z: h.pilot().pos.z }, { x: 0, z: -60 }); });
  assert.ok(raider.pos.z < h.pilot().pos.z - 60, 'he got in front again');
  assert.ok(from.z > h.pilot().pos.z + 200);
  h.run(30);
  assert.deepEqual(h.said, ['Toll. Please. It is painted.']);
  assert.deepEqual(h.paid, []);
});

test('a crate left for him pays the toll, and he stands aside for good, after a save too', async (t) => {
  const h = await roadFlight(t, brokenTollPlant);
  const raider = h.meet('pl131', 'raider');
  h.until(() => dist(raider, h.pilot()) < 260, 25);
  const pod = h.crate({ x: h.pilot().pos.x + 40, z: h.pilot().pos.z + 30 });
  h.until(() => h.mark('pl131'), 20);
  assert.equal(h.mark('pl131').ending, 'paid');
  assert.notEqual(h.state.entities.get(pod.id), pod, 'he took it');
  assert.ok(h.part('pl131', 'raider') && h.part('pl131', 'sign'));
  // Gone when you are gone, back when you are back.
  const mark = h.mark('pl131');
  h.stand({ x: mark.x + 4000, z: mark.z }); h.run(3);
  assert.deepEqual(h.parts('pl131'), []);
  h.stand({ x: mark.x + 600, z: mark.z }); h.run(3);
  assert.equal(h.parts('pl131').length, 2);
  const again = await h.reloaded();
  again.stand({ x: mark.x + 600, z: mark.z }); again.run(3);
  assert.equal(again.parts('pl131').length, 2, 'he is still there');
  again.run(20);
  assert.deepEqual(again.said, []);
});

test('take his sign on the Rope and he trails after it; the sign stays where you let it go', async (t) => {
  const h = await roadFlight(t, brokenTollPlant);
  const raider = h.meet('pl131', 'raider');
  h.until(() => dist(raider, h.pilot()) < 260, 25);
  const sign = h.part('pl131', 'sign');
  h.catch(sign);
  h.run(8, () => h.stand({ x: h.pilot().pos.x, z: h.pilot().pos.z }, { x: 0, z: 100 }));
  assert.ok(dist(raider, sign) < 420, 'he follows it');
  h.run(16);
  assert.equal(h.mark('pl131')?.ending, 'sign gone');
  assert.equal(h.part('pl131', 'sign'), sign);
  h.run(15);
  assert.equal(h.part('pl131', 'raider'), null, 'he went home');
});

test('rope the raider himself and he hangs on it like anything else, then runs', async (t) => {
  const h = await roadFlight(t, brokenTollPlant);
  const raider = h.meet('pl131', 'raider');
  h.until(() => dist(raider, h.pilot()) < 260, 25);
  h.catch(raider);
  h.stand({ x: raider.pos.x + 60, z: raider.pos.z }, { x: 0, z: 0 });
  h.run(4);
  assert.ok(dist(raider, h.pilot()) < 130 && h.state.player.tether.active, 'his engine does not fight you');
  h.rope(raider);
  h.run(2);
  assert.equal(h.mark('pl131').ending, 'run off');
  h.run(12);
  assert.equal(h.part('pl131', 'raider'), null);
  assert.ok(h.part('pl131', 'sign'), 'the sign is still there');
});

test('fly on past the toll and it costs nothing, and he will try again another day', async (t) => {
  const h = await roadFlight(t, brokenTollPlant);
  h.meet('pl131', 'raider');
  const at = openWater(h.state);
  h.stand({ x: at.x - 6000, z: at.z });
  h.run(3);
  assert.equal(h.mark('pl131'), null);
  assert.equal(h.parts('pl131').length, 0);
  assert.deepEqual(h.paid, []);
});

test('the thief keeps you between himself and the haulers', async (t) => {
  const h = await roadFlight(t, chasedThiefPlant);
  const thief = h.meet('pl158', 'thief'), hauler = h.part('pl158', 'hauler a');
  let between = 0;
  h.run(12);
  h.run(15, () => {
    const you = h.pilot().pos;
    between += (thief.pos.x - you.x) * (hauler.pos.x - you.x) + (thief.pos.z - you.z) * (hauler.pos.z - you.z) < 0;
  });
  assert.ok(between > 15 * 60 * 0.6, 'you are in the middle of it');
  assert.ok(Math.hypot(h.pilot().vel.x, h.pilot().vel.z) < 5, 'and nobody runs into you');
  h.run(60);
  assert.equal(h.mark('pl158'), null, 'leave them to it and nothing is settled');
  assert.deepEqual([h.said, h.paid], [[], []]);
});

test('rope the thief: the haulers take back what is theirs, pay once, and the empty skiff stays', async (t) => {
  const h = await roadFlight(t, chasedThiefPlant);
  let lined = 0;
  h.bus.on('plants:chasedThief', (p) => { lined += p.kind === 'lined'; });
  const thief = h.meet('pl158', 'thief');
  h.until(() => dist(thief, h.pilot()) < 330, 20);
  h.catch(thief);
  h.until(() => h.mark('pl158'), 30);
  assert.equal(h.mark('pl158').ending, 'caught');
  h.run(25);
  assert.deepEqual([h.paid, lined], [[300], 1]);
  assert.deepEqual(h.parts('pl158'), [thief], 'the haulers have gone, the skiff has not');
  const mark = h.mark('pl158');
  const again = await h.reloaded();
  again.stand({ x: mark.x + 500, z: mark.z }); again.run(40);
  assert.equal(again.parts('pl158').length, 1);
  assert.deepEqual(again.paid, [], 'and nobody pays twice');
});

test('get in a hauler’s face and they give it up: a crate for you, and he lies low there from then on', async (t) => {
  const h = await roadFlight(t, chasedThiefPlant);
  const thief = h.meet('pl158', 'thief'), hauler = h.part('pl158', 'hauler a');
  h.until(() => dist(thief, h.pilot()) < 330, 20);
  const crates = () => h.state.entityList.filter((e) => e.alive !== false && e.data?.jettisonedCargo).length;
  const before = crates();
  h.run(4, (i) => { if (i % 6 === 0) h.stand({ x: hauler.pos.x + 70, z: hauler.pos.z + 40 }, hauler.vel); });
  assert.equal(h.mark('pl158')?.ending, 'got away');
  assert.equal(crates(), before + 1);
  assert.deepEqual(h.said, ['Obliged.']);
  const mark = h.mark('pl158');
  h.stand({ x: mark.x + 5000, z: mark.z }); h.run(3);
  h.stand({ x: mark.x + 400, z: mark.z }); h.run(3);
  assert.equal(h.parts('pl158').length, 1);
});

test('the great tanker turns for nobody and carries whoever hangs on', async (t) => {
  const h = await roadFlight(t, tankerWakePlant);
  const tanker = h.meet('pl159', 'tanker');
  h.run(4);
  const course = Math.atan2(tanker.vel.z, tanker.vel.x);
  h.stand({ x: tanker.pos.x + Math.cos(course) * 250, z: tanker.pos.z + Math.sin(course) * 250 }); h.run(1);
  assert.deepEqual(h.said, ['Cannot stop. Never could.']);
  h.stand({ x: tanker.pos.x + 90, z: tanker.pos.z }, tanker.vel);
  h.step();
  assert.ok(h.rope(tanker));
  const from = { ...h.pilot().pos };
  h.run(10);
  assert.equal(h.mark('pl159')?.ending, 'rode');
  assert.ok(Math.hypot(h.pilot().pos.x - from.x, h.pilot().pos.z - from.z) > 250, 'it took you along');
  assert.ok(Math.abs(Math.atan2(tanker.vel.z, tanker.vel.x) - course) < 0.2, 'and did not turn');
  h.rope(tanker);
  h.stand({ x: h.pilot().pos.x + 5000, z: h.pilot().pos.z }); h.run(3);
  const mark = h.mark('pl159');
  h.stand({ x: mark.x + 500, z: mark.z }); h.run(3);
  assert.equal(h.parts('pl159').length, 5, 'what fell off lies along its road');
});

test('pull a crate out of its wake and it is yours', async (t) => {
  const h = await roadFlight(t, tankerWakePlant);
  const tanker = h.meet('pl159', 'tanker');
  h.run(6);
  const crate = h.part('pl159', 'tail 2');
  assert.ok(dist(crate, tanker) < 420, 'it drags them along');
  h.catch(crate);
  h.run(9, () => h.stand({ x: h.pilot().pos.x, z: h.pilot().pos.z }, { x: 90, z: 0 }));
  assert.equal(h.mark('pl159')?.ending, 'gleaned');
  assert.equal(crate.alive !== false, true);
  assert.deepEqual(h.said, []);
});
