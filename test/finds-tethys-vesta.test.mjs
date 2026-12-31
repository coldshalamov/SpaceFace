// Three finds in Tethys, one in Vesta and one on the road, played with the real Rope, solver and save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { roadFlight } from './helpers/roadFlight.mjs';
import { BAR_RUMOURS } from '../src/data/barRumours.js';
import { firstLightPlant } from '../src/systems/plants/firstLight.js';
import { pl124ParkedLight } from '../src/systems/plants/pl124ParkedLight.js';
import { pl126KeepingIt } from '../src/systems/plants/pl126KeepingIt.js';
import { pl89Hitchhiker } from '../src/systems/plants/pl89Hitchhiker.js';
import { windowWarmerPlant } from '../src/systems/plants/windowWarmer.js';

const TETHYS = { sector: 'sector_tethys_junction' }, VESTA = { sector: 'sector_vesta_forge' };
const dist = (a, b) => Math.hypot((a.pos || a).x - (b.pos || b).x, (a.pos || a).z - (b.pos || b).z);
const speed = (e) => Math.hypot(e.vel.x, e.vel.z);
const still = (h) => (i) => { if (i % 6 === 0) h.stand({ ...h.pilot().pos }); };

test('the hitchhiker leans after a hauler that does not stop, and a lift to a dock buys a place to look at', async (t) => {
  const h = await roadFlight(t, pl89Hitchhiker, TETHYS);
  const pod = h.visit(pl89Hitchhiker, 'pl89', 'pod', 420, 0), at = { ...pod.pos };
  let leant = 0, passed = false;
  h.run(40, (i) => { still(h)(i); const hauler = h.part('pl89', 'hauler'); if (hauler && dist(hauler, pod) < 420) { passed = true; leant = Math.max(leant, dist(pod, at)); } });
  assert.ok(passed && leant > 15 && leant < 90, `it hops out after them (${leant.toFixed(0)})`);
  assert.equal(h.mark('pl89'), null, 'nobody stops');
  const dock = h.state.entityList.filter((e) => e.type === 'station' && !e.data?.isGate && dist(e, at) > 1500).sort((a, b) => dist(a, at) - dist(b, at))[0];
  h.catch(pod);
  h.run(1, still(h));
  const near = { x: dock.pos.x - dock.radius - 600, z: dock.pos.z };
  h.put(pod, { x: near.x + 60, z: near.z });
  h.stand(near);
  h.until(() => h.mark('pl89'), 5, still(h));
  assert.equal(h.mark('pl89').ending, 'a lift');
  assert.deepEqual(h.paid, [180]);
  assert.ok(BAR_RUMOURS.some((row) => row.sectorId === TETHYS.sector && row.line === h.said[0]), h.said[0]);
});

test('stand in the hauler’s road and the hitchhiker is off with it; its lamp stays, also after a load', async (t) => {
  const h = await roadFlight(t, pl89Hitchhiker, TETHYS);
  const pod = h.visit(pl89Hitchhiker, 'pl89', 'pod', 420, 0);
  h.until(() => { const hauler = h.part('pl89', 'hauler'); return hauler && dist(hauler, pod) < 380; }, 60, still(h));
  const hauler = h.part('pl89', 'hauler'), v = speed(hauler) || 1;
  h.stand({ x: hauler.pos.x + hauler.vel.x / v * 130, z: hauler.pos.z + hauler.vel.z / v * 130 });
  h.until(() => h.mark('pl89'), 20, still(h));
  assert.equal(h.mark('pl89').ending, 'off with them');
  h.stand({ x: pod.pos.x + 200, z: pod.pos.z + 200 });
  h.run(4);
  assert.ok(dist(pod, hauler) < 120 && speed(hauler) > 40, 'they go together');
  const mark = h.mark('pl89'), again = await h.reloaded();
  again.comeBack(mark, 400);
  assert.deepEqual(again.parts('pl89').map((e) => e.data.plants.pl89.role), ['lamp']);
});

test('shoot at the hitchhiker and it has done with you', async (t) => {
  const h = await roadFlight(t, pl89Hitchhiker, TETHYS);
  const pod = h.visit(pl89Hitchhiker, 'pl89', 'pod', 300, 0);
  h.shoot(pod); h.run(6, still(h));
  assert.equal(h.mark('pl89')?.ending, 'given up');
  const a = Math.atan2(h.pilot().pos.z - pod.pos.z, h.pilot().pos.x - pod.pos.x);
  assert.ok(Math.cos(pod.rot - a) < -0.7, 'its back to you');
  assert.deepEqual([h.said, h.paid], [[], []]);
});

test('the parked light races whoever stops beside it, and parks for good when it has been beaten twice', async (t) => {
  const h = await roadFlight(t, pl124ParkedLight, TETHYS);
  const light = h.visit(pl124ParkedLight, 'pl124', 'light', 700, 0.75 + Math.PI / 2);
  const posts = ['near post', 'far post'].map((role) => h.part('pl124', role));
  let ends = new Set();
  h.run(45, () => posts.forEach((p, i) => { if (dist(light, p) < 110) ends.add(i); }));
  assert.equal(ends.size, 2, 'from one to the other');
  const race = (win) => {
    h.until(() => posts.some((p) => dist(light, p) < 100) && speed(light) < 20, 30);
    const from = posts.findIndex((p) => dist(light, p) < 100), to = posts[1 - from];
    h.stand({ x: light.pos.x + 60, z: light.pos.z + 90 });
    h.until(() => speed(light) > 90, 12, still(h));
    if (win) h.stand({ x: to.pos.x + 70, z: to.pos.z });
    h.until(() => dist(light, to) < 130, 20, still(h));
  };
  race(false);
  h.run(2);
  assert.equal(h.mark('pl124'), null);
  race(true);
  h.run(1, still(h));
  assert.equal(h.mark('pl124'), null, 'once may be luck');
  race(true);
  h.until(() => h.mark('pl124'), 15, still(h));
  assert.equal(h.mark('pl124').ending, 'parked');
  assert.deepEqual([h.said, h.paid], [[], []], 'never a word');
  h.comeBack(h.mark('pl124'), 700);
  assert.equal(h.parts('pl124').length, 6);
  const at = { ...h.part('pl124', 'light').pos };
  h.run(8);
  assert.ok(dist(h.part('pl124', 'light'), at) < 20, 'nothing more to prove');
});

test('carry off a racing post, or shoot at the light, and it goes; one post stays', async (t) => {
  const h = await roadFlight(t, pl124ParkedLight, TETHYS);
  const light = h.visit(pl124ParkedLight, 'pl124', 'light', 500, 0.75 + Math.PI / 2);
  h.shoot(light); h.run(3);
  assert.equal(h.mark('pl124')?.ending, 'called off');
  assert.ok(speed(light) > 100);
  h.comeBack(h.mark('pl124'));
  assert.equal(h.parts('pl124').length, 1);
});

test('the bus blows its own hat away for ever; hold it still for him and he wears it', async (t) => {
  const h = await roadFlight(t, pl126KeepingIt, TETHYS);
  const bus = h.visit(pl126KeepingIt, 'pl126', 'bus', 700), hat = h.part('pl126', 'hat');
  let blown = 0, was = 0;
  h.run(50, () => { const v = speed(hat); if (v > 60 && was <= 60) blown += 1; was = v; });
  assert.ok(blown >= 3, `on and on (${blown})`);
  assert.equal(h.mark('pl126'), null);
  assert.ok(dist(hat, h.state.entities.get(bus.id)) < 900);
  h.catch(hat);
  h.until(() => h.mark('pl126'), 25, still(h));
  assert.equal(h.mark('pl126').ending, 'on the nose');
  assert.deepEqual([h.said, h.paid], [['There it is. There it is.'], [110]]);
  h.setDown(hat);
  h.stand({ x: bus.pos.x + 400, z: bus.pos.z });
  h.run(8);
  assert.ok(dist(hat, bus) < 60 && speed(bus) > 25, `hat first (${dist(hat, bus).toFixed(0)})`);
});

test('stand behind the hat and it has nowhere to go', async (t) => {
  const h = await roadFlight(t, pl126KeepingIt, TETHYS);
  h.visit(pl126KeepingIt, 'pl126', 'bus', 700);
  const hat = h.part('pl126', 'hat');
  h.until(() => h.mark('pl126'), 30, (i) => { if (i % 6 === 0) h.stand({ x: hat.pos.x + (hat.pos.x - h.part('pl126', 'bus').pos.x) / (dist(hat, h.part('pl126', 'bus')) || 1) * 45, z: hat.pos.z + (hat.pos.z - h.part('pl126', 'bus').pos.z) / (dist(hat, h.part('pl126', 'bus')) || 1) * 45 }); });
  assert.equal(h.mark('pl126').ending, 'on the nose');
});

test('fly off with the hat and he stands there without one', async (t) => {
  const h = await roadFlight(t, pl126KeepingIt, TETHYS);
  h.visit(pl126KeepingIt, 'pl126', 'bus', 700);
  const hat = h.part('pl126', 'hat');
  h.catch(hat);
  h.carry(150, 0, 20, () => !h.mark('pl126'));
  assert.equal(h.mark('pl126')?.ending, 'without a hat');
  assert.deepEqual(h.said, ['Keeping it, then.']);
  assert.equal(h.state.entities.get(hat.id), hat, 'it is yours');
  h.setDown(hat);
  h.comeBack(h.mark('pl126'));
  assert.ok(h.part('pl126', 'bus'));
});

test('left to itself the barge comes too late; the clock stands while nobody is there', async (t) => {
  const h = await roadFlight(t, windowWarmerPlant, VESTA);
  h.visit(windowWarmerPlant, 'pl280', 'window', 1150);
  h.run(60, still(h));
  assert.equal(h.mark('pl280'), null, 'you have not missed it');
  const window = h.part('pl280', 'window'), at = { ...window.pos };
  h.stand({ x: h.part('pl280', 'barge').pos.x + 100, z: h.part('pl280', 'barge').pos.z + 400 });
  h.until(() => h.mark('pl280'), 90, still(h));
  assert.equal(h.mark('pl280').ending, 'too late');
  assert.ok(dist(window, at) > 250, 'a bit at a time');
  assert.deepEqual([h.said, h.paid], [[], []]);
});

test('tow the barge in, or stand in the window’s road, and it is open late from then on', async (t) => {
  const h = await roadFlight(t, windowWarmerPlant, VESTA);
  h.visit(windowWarmerPlant, 'pl280', 'window', 600);
  const window = h.part('pl280', 'window'), barge = h.part('pl280', 'barge');
  h.catch(barge);
  const d = dist(barge, window), v = { x: (window.pos.x - barge.pos.x) / d * 80, z: (window.pos.z - barge.pos.z) / d * 80 };
  h.carry(v.x, v.z, 25, () => !h.mark('pl280'));
  assert.equal(h.mark('pl280')?.ending, 'open late');
  assert.deepEqual([h.said, h.paid], [['Still open? Still open.'], [160]]);
  await h.close();

  const twin = await roadFlight(t, windowWarmerPlant, VESTA);
  twin.visit(windowWarmerPlant, 'pl280', 'window', 600);
  const boat = twin.part('pl280', 'window'), late = twin.part('pl280', 'barge');
  twin.until(() => twin.mark('pl280'), 120, (i) => {
    if (i % 6) return;
    const gap = dist(boat, late), c = (boat.pos.x - late.pos.x) / gap, s = (boat.pos.z - late.pos.z) / gap;
    twin.stand({ x: boat.pos.x + c * 90, z: boat.pos.z + s * 90 });
  });
  assert.equal(twin.mark('pl280').ending, 'open late');
});

test('a shot and the shutter is down', async (t) => {
  const h = await roadFlight(t, windowWarmerPlant, VESTA);
  h.visit(windowWarmerPlant, 'pl280', 'window', 600);
  h.shoot(h.part('pl280', 'barge')); h.run(1);
  assert.equal(h.mark('pl280')?.ending, 'shut');
  h.comeBack(h.mark('pl280'));
  assert.deepEqual(h.parts('pl280').map((e) => e.data.plants.pl280.role).sort(), ['barge', 'shutter']);
});

test('the rookie swings all over the road until somebody steadies his pod; then he tows two, dead straight', async (t) => {
  const h = await roadFlight(t, firstLightPlant);
  const rookie = h.meet('pl294', 'rookie'), pod = h.part('pl294', 'pod');
  let low = Infinity, high = -Infinity;
  h.run(12, () => { const a = Math.atan2(rookie.vel.z, rookie.vel.x); const off = Math.atan2(Math.sin(a - (rookie._a0 ??= a)), Math.cos(a - rookie._a0)); low = Math.min(low, off); high = Math.max(high, off); });
  assert.ok(high - low > 1, `all over it (${(high - low).toFixed(2)})`);
  h.catch(pod);
  h.until(() => h.mark('pl294'), 8, (i) => { if (i % 6 === 0) h.stand({ x: pod.pos.x - rookie.vel.x * 0.6, z: pod.pos.z - rookie.vel.z * 0.6 }, { ...rookie.vel }); });
  assert.equal(h.mark('pl294').ending, 'got it');
  assert.deepEqual([h.said, h.paid], [['Oh. It wants to go straight.'], [90]]);
  h.rope(pod);
  h.comeBack(h.mark('pl294'), 900);
  assert.ok(h.part('pl294', 'second pod'));
  h.run(20);
  assert.ok(dist(h.part('pl294', 'second pod'), h.part('pl294', 'rookie')) < 260, 'both of them behind him');
});

test('show the rookie how, or walk off with his pod', async (t) => {
  const h = await roadFlight(t, firstLightPlant);
  const rookie = h.meet('pl294', 'rookie');
  const way = (() => { let x = 0, z = 0; h.run(10.93, () => { x += rookie.vel.x; z += rookie.vel.z; }); return Math.atan2(z, x); })();
  h.until(() => h.mark('pl294'), 10, (i) => {
    if (i % 6 === 0) h.stand({ x: rookie.pos.x + Math.cos(way) * 160, z: rookie.pos.z + Math.sin(way) * 160 }, { x: Math.cos(way) * 66, z: Math.sin(way) * 66 });
  });
  assert.equal(h.mark('pl294').ending, 'got it');
  await h.close();

  const twin = await roadFlight(t, firstLightPlant);
  twin.meet('pl294', 'rookie');
  const pod = twin.part('pl294', 'pod');
  twin.catch(pod);
  const him = twin.part('pl294', 'rookie');
  twin.until(() => twin.mark('pl294'), 2.9, () => { twin.put(pod, { x: him.pos.x + 470, z: him.pos.z }); twin.stand({ x: him.pos.x + 540, z: him.pos.z }); });
  assert.equal(twin.mark('pl294').ending, 'lost it');
  assert.equal(twin.state.entities.get(pod.id), pod);
});

test('one shot at the rookie and he drops it and runs', async (t) => {
  const h = await roadFlight(t, firstLightPlant);
  h.shoot(h.meet('pl294', 'rookie')); h.run(1);
  assert.equal(h.mark('pl294')?.ending, 'dropped');
  h.comeBack(h.mark('pl294'));
  assert.deepEqual(h.parts('pl294').map((e) => e.data.plants.pl294.role), ['pod']);
});
