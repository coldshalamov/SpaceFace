// Three finds with a place of their own, on empty ground in the belt, played with the real Rope, solver and save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CERES, roadFlight } from './helpers/roadFlight.mjs';
import { pl231MarshsLine } from '../src/systems/plants/pl231MarshsLine.js';
import { pl245TheBellsHush } from '../src/systems/plants/pl245TheBellsHush.js';
import { pl50LostDrone } from '../src/systems/plants/pl50LostDrone.js';

const dist = (a, b) => Math.hypot((a.pos || a).x - (b.pos || b).x, (a.pos || a).z - (b.pos || b).z);
const speed = (e) => Math.hypot(e.vel.x, e.vel.z);
const sit = (h, seconds, each) => h.run(seconds, (i) => { if (i % 6 === 0) h.stand({ ...h.pilot().pos }); return each?.(i); });

test('the lost drone goes round its post, then does what you do, and a dock takes it in for good', async (t) => {
  const h = await roadFlight(t, pl50LostDrone, { sector: CERES });
  const drone = h.visit(pl50LostDrone, 'pl50', 'drone', 700), post = h.part('pl50', 'post');
  let far = 0, moved = 0, was = { ...drone.pos };
  h.run(6, () => { far = Math.max(far, dist(drone, post)); moved += dist(drone, was); was = { ...drone.pos }; });
  assert.ok(far < 110 && moved > 250, `round and round (${far.toFixed(0)}, ${moved.toFixed(0)})`);
  h.stand({ x: drone.pos.x + 260, z: drone.pos.z }, { x: 0, z: 0 });
  h.run(2);
  h.carry(120, 40, 5);
  assert.ok(dist(drone, h.pilot()) < 170, 'it comes with you');
  assert.ok(Math.abs(speed(drone) - speed(h.pilot())) < 45, 'at your speed');
  h.carry(0, 0, 4);
  assert.ok(speed(drone) < 25, 'you stop, it stops');
  const dock = h.state.entityList.filter((e) => e.type === 'station' && !e.data?.isGate).sort((a, b) => dist(a, drone) - dist(b, drone))[0];
  const near = { x: dock.pos.x + 640 + dock.radius, z: dock.pos.z };
  h.put(drone, { x: near.x + 80, z: near.z });
  h.stand(near);
  const seen = [];
  h.bus.on('plants:pl50:returnedHome', (p) => seen.push(p.droneId));
  h.until(() => h.mark('pl50'), 25);
  assert.equal(h.mark('pl50').ending, 'home');
  assert.deepEqual([h.said, h.paid, seen], [['That is ours. Where was it?'], [240], [drone.id]]);
  assert.ok(dist(h.mark('pl50'), dock) < dock.radius + 200);
  const mark = h.mark('pl50'), again = await h.reloaded();
  again.stand({ x: mark.x + 500, z: mark.z }); again.run(4);
  assert.ok(dist(again.part('pl50', 'drone'), again.pilot()) < 170, 'and it knows you');
});

test('shoot at the lost drone and it keeps the post between you; fly off and it goes back to going round', async (t) => {
  const h = await roadFlight(t, pl50LostDrone, { sector: CERES });
  const drone = h.visit(pl50LostDrone, 'pl50', 'drone', 380), post = h.part('pl50', 'post');
  h.run(2);
  h.stand({ x: post.pos.x + 1500, z: post.pos.z }); h.run(8);
  assert.ok(dist(drone, post) < 200, 'it lost you');
  h.stand({ x: post.pos.x + 380, z: post.pos.z }); h.run(1);
  h.shoot(drone, 1); h.run(1);
  assert.equal(h.mark('pl50')?.ending, 'shy');
  for (const a of [0, 1.6, 3.1]) {
    h.stand({ x: post.pos.x + Math.cos(a) * 300, z: post.pos.z + Math.sin(a) * 300 }); sit(h, 5);
    assert.ok(dist(drone, h.pilot()) > dist(post, h.pilot()) + 20, 'behind it');
  }
});

test('the bell is butted, the blow rocks everybody, and one who keeps still is let in', async (t) => {
  const h = await roadFlight(t, pl245TheBellsHush, { sector: CERES });
  const rings = [];
  h.bus.on('plants:pl245:ring', (p) => rings.push(p.t));
  const bell = h.visit(pl245TheBellsHush, 'pl245', 'bell', 430, 0.2);
  assert.equal(bell.data.plantsPl245Bell, true, 'the twin bell and the radio know it by this');
  let rocked = 0, you = 0;
  sit(h, 0.1);
  h.until(() => rings.length, 20);
  h.run(3, () => { rocked = Math.max(rocked, speed(h.part('pl245', 'listener 1'))); you = Math.max(you, speed(h.pilot())); });
  assert.ok(rocked > 9 && you > 7, `him ${rocked.toFixed(0)}, you ${you.toFixed(0)}`);
  h.run(4);
  for (let i = 1; i < 4; i += 1) assert.ok(speed(h.part('pl245', `listener ${i}`)) < 3, 'nobody moves');
  h.until(() => h.mark('pl245'), 20, (i) => { if (i % 6 === 0) h.stand({ ...h.pilot().pos }); });
  assert.equal(h.mark('pl245').ending, 'kept');
  assert.deepEqual([h.said, h.paid], [[], []]);
  h.until(() => rings.length > 1, 40);
});

test('fire in the hush and they go and leave the bell; ring it yourself and it rings', async (t) => {
  const h = await roadFlight(t, pl245TheBellsHush, { sector: CERES });
  const rings = [];
  h.bus.on('plants:pl245:ring', (p) => rings.push(p.t));
  const bell = h.visit(pl245TheBellsHush, 'pl245', 'bell', 430, 0.2);
  h.shoot(bell); h.run(0.2);
  assert.equal(rings.length, 1, 'a shot will do it');
  h.run(3);
  h.bus.emit('combat:fire', { shooterId: h.state.playerId });
  h.run(0.5);
  assert.equal(h.mark('pl245')?.ending, 'alone');
  h.comeBack(h.mark('pl245'));
  assert.deepEqual(h.parts('pl245').map((e) => e.data.plants.pl245.role), ['bell']);
});

test('tow the bell and they come along behind it', async (t) => {
  const h = await roadFlight(t, pl245TheBellsHush, { sector: CERES });
  const bell = h.visit(pl245TheBellsHush, 'pl245', 'bell', 430, 0.2), from = { ...bell.pos };
  h.catch(bell);
  h.carry(0, -75, 25, () => dist(bell, from) < 950);
  h.setDown(bell);
  h.run(1);
  assert.equal(h.mark('pl245')?.ending, 'moved');
  h.run(12);
  for (const role of ['listener 1', 'listener 2', 'listener 3', 'ringer']) assert.ok(dist(h.part('pl245', role), bell) < 520, role);
});

test('Marsh puts straight what creeps, and what you moved', async (t) => {
  const h = await roadFlight(t, pl231MarshsLine, { sector: CERES });
  const marsh = h.visit(pl231MarshsLine, 'pl231', 'marsh'), piece = h.part('pl231', 'piece 2');
  let went = 0, was = { ...marsh.pos };
  h.run(20, () => { went += dist(marsh, was); was = { ...marsh.pos }; });
  assert.ok(went > 200, `she does not sit about (${went.toFixed(0)})`);
  const slot = { ...piece.pos };
  h.catch(piece);
  h.carry(80, 0, 4);
  sit(h, 3);
  assert.ok(dist(marsh, piece) < 240, 'she comes along');
  assert.deepEqual(h.said, ['That is not salvage yet.']);
  h.setDown(piece);
  h.stand({ x: slot.x + 100, z: slot.z + 700 });
  h.until(() => dist(piece, slot) < 45, 40);
  assert.equal(h.mark('pl231'), null);
  h.catch(piece);
  h.carry(0, -120, 14, () => dist(piece, slot) < 900);
  h.run(0.5);
  assert.equal(h.mark('pl231')?.ending, 'a hole in the row');
  h.setDown(piece);
  h.comeBack(h.mark('pl231'));
  assert.equal(h.parts('pl231').filter((e) => e.type !== 'ship' && dist(e, h.mark('pl231')) < 300).length, 5);
});

test('bring Marsh something she has not got and it gets a place; shoot and she shuts the yard', async (t) => {
  const h = await roadFlight(t, pl231MarshsLine, { sector: CERES });
  h.visit(pl231MarshsLine, 'pl231', 'marsh');
  const { x, z } = h.part('pl231', 'marsh').pos;
  const wreck = h.runtime.spawn({ type: 'wreck', pos: { x: x + 420, z }, vel: { x: 0, z: 0 }, radius: 9, mass: 20, hull: 80, hullMax: 80, collides: true, physicsBody: { mass: 20 }, data: { masslineTetherable: true } });
  h.step(2);
  h.catch(wreck);
  h.carry(-70, 0, 9, () => wreck.pos.x > x + 150);
  assert.equal(h.mark('pl231'), null, 'not while you still have it');
  h.setDown(wreck);
  h.run(1);
  assert.equal(h.mark('pl231')?.ending, 'a place in the row');
  assert.deepEqual(h.said, ['Now that is salvage.']);
  h.comeBack(h.mark('pl231'));
  assert.ok(h.part('pl231', 'new piece'));
  await h.close();

  const twin = await roadFlight(t, pl231MarshsLine, { sector: CERES });
  twin.visit(pl231MarshsLine, 'pl231', 'marsh');
  twin.shoot(twin.part('pl231', 'piece 4'));
  twin.run(12);
  assert.equal(twin.mark('pl231')?.ending, 'shut');
  const marsh = twin.part('pl231', 'marsh');
  for (let i = 1; i < 7; i += 1) assert.ok(dist(twin.part('pl231', `piece ${i}`), marsh) < 130, 'close about her');
});

test('nobody brings Marsh back: with her gone the yard is left to itself', async (t) => {
  const h = await roadFlight(t, pl231MarshsLine, { sector: CERES });
  const marsh = h.visit(pl231MarshsLine, 'pl231', 'marsh');
  marsh.alive = false; marsh.hull = 0;
  h.bus.emit('entity:killed', { id: marsh.id, killerId: h.state.playerId, type: 'ship' });
  h.run(1);
  assert.equal(h.mark('pl231')?.ending, 'untended');
  h.comeBack(h.mark('pl231'));
  assert.equal(h.part('pl231', 'marsh') ?? null, null);
  assert.equal(h.parts('pl231').length, 6);
});
