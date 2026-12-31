// Three more meetings on the road, played with the real Rope, flight, solver and save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { roadFlight } from './helpers/roadFlight.mjs';
import { movingHousePlant } from '../src/systems/plants/movingHousePlant.js';
import { ownFaultPlant } from '../src/systems/plants/ownFaultPlant.js';
import { stalledStringPlant } from '../src/systems/plants/stalledStringPlant.js';

const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const CONTAINERS = ['container 1', 'container 2', 'container 3'];

test('small ships queue at the dead string and stream through when you clear it', async (t) => {
  const h = await roadFlight(t, stalledStringPlant);
  h.meet('pl220', 'container 1');
  h.run(14);
  const queue = ['commuter 1', 'commuter 2', 'commuter 3', 'commuter 4'].map((role) => h.part('pl220', role));
  assert.ok(queue.every((ship) => Math.hypot(ship.vel.x, ship.vel.z) < 40), 'they have pulled up');
  const boxes = CONTAINERS.map((role) => h.part('pl220', role));
  // One on the Rope, hauled clear along the lane's side; the others shoved.
  h.stand({ x: boxes[0].pos.x - 75, z: boxes[0].pos.z });
  h.step();
  assert.ok(h.rope(boxes[0]));
  h.run(7, () => h.stand({ x: h.pilot().pos.x, z: h.pilot().pos.z }, { x: -60, z: 0 }));
  assert.ok(boxes[0].pos.x < boxes[1].pos.x - 200, 'it comes with you');
  h.rope(boxes[0]);
  assert.equal(h.mark('pl220'), null, 'the lane is not clear yet');
  const centre = queue[0].pos.x;
  for (const [i, box] of boxes.entries()) h.put(box, { x: centre + [-170, 170, 210][i], z: box.pos.z });
  h.run(1);
  assert.equal(h.mark('pl220')?.ending, 'cleared');
  const before = queue.map((ship) => ship.pos.z);
  h.run(5);
  assert.ok(queue.every((ship, i) => ship.pos.z > before[i] + 250), 'all of them go through');
  assert.deepEqual(h.said, ['Road is open. Thank you.']);
  h.run(15);
  assert.ok(boxes.every((box) => h.state.entities.get(box.id) === box), 'the containers stay where you put them');
  const mark = h.mark('pl220');
  const again = await h.reloaded();
  again.stand({ x: mark.x + 400, z: mark.z }); again.run(3);
  const user = again.part('pl220', 'commuter 1');
  const from = { ...user.pos };
  again.run(6);
  assert.ok(Math.hypot(user.pos.x - from.x, user.pos.z - from.z) > 200, 'and somebody is using the lane');
});

test('leave the string and in the end they turn round, and the lane stays shut', async (t) => {
  const h = await roadFlight(t, stalledStringPlant);
  const box = h.meet('pl220', 'container 1');
  h.stand({ x: box.pos.x - 500, z: box.pos.z });
  h.run(90);
  assert.equal(h.mark('pl220')?.ending, 'turned back');
  assert.deepEqual([h.said, h.paid], [[], []]);
  h.run(15);
  assert.deepEqual(h.parts('pl220').map((e) => e.data.plants.pl220.role), CONTAINERS);
});

test('the chair comes off the end, the tug comes back to look, and you can bring it home', async (t) => {
  const h = await roadFlight(t, movingHousePlant);
  const tug = h.meet('pl108', 'tug'), chair = h.part('pl108', 'chair');
  h.run(19);
  assert.ok(dist(tug, chair) > 200, 'the chair is off the string');
  assert.ok(dist(tug, h.part('pl108', 'bed')) < 220, 'the rest is on it');
  h.catch(chair);
  h.until(() => h.mark('pl108'), 60, (i) => {
    if (i % 6) return;
    const d = dist(tug, h.pilot()) || 1;
    h.stand({ x: h.pilot().pos.x, z: h.pilot().pos.z }, { x: (tug.pos.x - h.pilot().pos.x) / d * 90, z: (tug.pos.z - h.pilot().pos.z) / d * 90 });
  });
  assert.equal(h.mark('pl108').ending, 'returned');
  assert.deepEqual([h.said, h.paid], [['That was my grandmother’s chair.'], [120]]);
  h.rope(chair);
  const mark = h.mark('pl108');
  h.stand({ x: mark.x + 6000, z: mark.z }); h.run(5);
  h.stand({ x: mark.x + 400, z: mark.z }); h.run(3);
  assert.ok(h.part('pl108', 'chair') && h.part('pl108', 'tug') && h.part('pl108', 'stove'), 'they have set up house');
});

test('keep the chair and they give it up; the house has a gap in it', async (t) => {
  const h = await roadFlight(t, movingHousePlant);
  h.meet('pl108', 'tug');
  const chair = h.part('pl108', 'chair');
  h.run(20);
  h.catch(chair);
  h.until(() => h.mark('pl108'), 90);
  assert.equal(h.mark('pl108').ending, 'lost');
  assert.deepEqual([h.said, h.paid], [[], []]);
  const mark = h.mark('pl108');
  h.rope(chair);
  h.stand({ x: mark.x + 6000, z: mark.z }); h.run(5);
  h.stand({ x: mark.x + 400, z: mark.z }); h.run(3);
  assert.ok(h.part('pl108', 'tug') && h.part('pl108', 'bed'));
  assert.equal(h.part('pl108', 'chair'), null);
});

test('take the bed off the string and the tug trails after you', async (t) => {
  const h = await roadFlight(t, movingHousePlant);
  const tug = h.meet('pl108', 'tug'), bed = h.part('pl108', 'bed');
  h.run(10);
  h.catch(bed);
  h.run(14, () => h.stand({ x: h.pilot().pos.x, z: h.pilot().pos.z }, { x: 0, z: -70 }));
  assert.ok(dist(tug, bed) < 420, 'it follows what is its own');
  h.until(() => h.mark('pl108'), 60);
  assert.equal(h.mark('pl108').ending, 'robbed');
  assert.equal(h.mark('pl108').note, 'bed');
});

test('the hotshot shows off round you, loses it, and your Rope takes the spin out of him', async (t) => {
  const h = await roadFlight(t, ownFaultPlant);
  const him = h.meet('pl109', 'hotshot');
  let nearest = Infinity;
  h.until(() => Math.abs(him.angVel || 0) > 4 && Math.hypot(him.vel.x, him.vel.z) < 75, 25, () => { nearest = Math.min(nearest, dist(him, h.pilot())); });
  assert.ok(nearest < 200 && nearest > 30, `close, and not into you: ${nearest}`);
  h.run(1);
  const spilt = h.state.entityList.filter((e) => e.alive !== false && e.data?.jettisonedCargo && dist(e, him) < 200);
  assert.equal(spilt.length, 3, 'his crates are everywhere');
  h.catch(him);
  h.run(4);
  assert.equal(h.mark('pl109')?.ending, 'steadied');
  assert.deepEqual([h.said, h.paid], [['My boost. My fault.'], [80]]);
  assert.ok(Math.abs(him.angVel || 0) < 4);
  h.rope(him);
  const mark = h.mark('pl109');
  h.stand({ x: mark.x + 5000, z: mark.z }); h.run(3);
  h.stand({ x: mark.x + 300, z: mark.z }); h.run(8);
  assert.ok(dist(h.part('pl109', 'hotshot'), h.pilot()) < 260, 'he flies in good order beside you');
});

test('help yourself to the hotshot’s crates and he remembers; leave him be and it comes to nothing', async (t) => {
  const h = await roadFlight(t, ownFaultPlant);
  const him = h.meet('pl109', 'hotshot');
  h.until(() => Math.abs(him.angVel || 0) > 4 && Math.hypot(him.vel.x, him.vel.z) < 75, 25);
  h.run(1);
  const crate = h.state.entityList.find((e) => e.alive !== false && e.data?.jettisonedCargo && dist(e, him) < 200);
  h.stand({ x: crate.pos.x, z: crate.pos.z });
  h.until(() => h.mark('pl109'), 40);
  assert.equal(h.mark('pl109').ending, 'robbed');
  assert.notEqual(h.state.entities.get(crate.id), crate, 'it is in your hold');
  await h.close();
  const calm = await roadFlight(t, ownFaultPlant);
  calm.meet('pl109', 'hotshot');
  calm.run(60);
  assert.equal(calm.mark('pl109'), null);
  assert.deepEqual([calm.said, calm.paid], [[], []]);
});
