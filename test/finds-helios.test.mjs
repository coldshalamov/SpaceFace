// Four finds with a place of their own, on empty ground in Helios, played with the real Rope, solver and save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { roadFlight } from './helpers/roadFlight.mjs';
import { coffeeHatchPlant } from '../src/systems/plants/coffeeHatch.js';
import { pl205TheLitHull } from '../src/systems/plants/pl205TheLitHull.js';
import { pl230VennsWindow } from '../src/systems/plants/pl230VennsWindow.js';
import { someonesCoursePlant } from '../src/systems/plants/someonesCourse.js';

const dist = (a, b) => Math.hypot((a.pos || a).x - (b.pos || b).x, (a.pos || a).z - (b.pos || b).z);
const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('the lit hull comes round with you, and puts a lamp out for one who stays; it is there after a load', async (t) => {
  const h = await roadFlight(t, pl205TheLitHull);
  const hull = h.visit(pl205TheLitHull, 'pl205', 'hull', 300);
  h.run(8);
  const first = hull.rot;
  h.stand({ x: hull.pos.x, z: hull.pos.z + 300 }); h.run(8);
  assert.ok(off(hull.rot, first) > 1, `it turned with you (${off(hull.rot, first).toFixed(2)})`);
  h.stand({ x: hull.pos.x + 120, z: hull.pos.z });
  h.until(() => h.mark('pl205'), 15, (i) => { if (i % 6 === 0) h.stand({ ...h.pilot().pos }); });
  assert.equal(h.mark('pl205').ending, 'company');
  assert.ok(h.part('pl205', 'lamp'));
  assert.deepEqual([h.said, h.paid], [[], []], 'never a word');
  const mark = h.mark('pl205');
  const again = await h.reloaded();
  again.comeBack(mark, 400);
  assert.ok(again.part('pl205', 'hull') && again.part('pl205', 'lamp'));
});

test('the lit hull goes home by itself, unless you took it too far, or shot it twice', async (t) => {
  const h = await roadFlight(t, pl205TheLitHull);
  const hull = h.visit(pl205TheLitHull, 'pl205', 'hull');
  const home = { ...hull.pos };
  h.catch(hull);
  h.carry(-90, 0, 5);
  assert.ok(dist(hull, home) > 200, 'it comes along');
  h.setDown(hull);
  h.stand({ x: home.x, z: home.z + 500 });
  h.until(() => dist(hull, home) < 40, 40);
  assert.equal(h.mark('pl205'), null);
  h.catch(hull);
  h.carry(-110, 0, 14, () => dist(hull, home) < 1000);
  h.setDown(hull);
  h.run(1);
  assert.equal(h.mark('pl205')?.ending, 'dark');
  const there = { ...hull.pos };
  h.run(4);
  assert.ok(dist(hull, there) < 260 && dist(hull, home) > 900, 'and it stays where you left it');

  await h.close();
  const twin = await roadFlight(t, pl205TheLitHull);
  const it = twin.visit(pl205TheLitHull, 'pl205', 'hull');
  twin.shoot(it); twin.run(2);
  assert.equal(twin.mark('pl205'), null, 'once is forgiven');
  twin.shoot(it); twin.run(2);
  assert.equal(twin.mark('pl205')?.ending, 'dark');

  await twin.close();
  const third = await roadFlight(t, pl205TheLitHull);
  const old = third.visit(pl205TheLitHull, 'pl205', 'hull');
  third.run(1.6, (i) => { if (i % 12 === 0) third.shoot(old); });
  assert.equal(third.mark('pl205')?.ending, 'dark', 'and keeping the trigger down is not being forgiven');
});

test('somebody flies the course, and flies it round a post you moved', async (t) => {
  const h = await roadFlight(t, someonesCoursePlant);
  const him = h.visit(someonesCoursePlant, 'pl123', 'builder', 600, 1.1 + Math.PI / 2);
  const posts = h.parts('pl123').filter((e) => e.type === 'beacon');
  assert.equal(posts.length, 5);
  const went = (post, seconds) => { let near = Infinity; h.run(seconds, () => { near = Math.min(near, dist(him, post)); }); return near; };
  assert.ok(went(posts[2], 14) < 90, 'in and out');
  h.catch(posts[2]);
  h.carry(-60, 40, 3);
  h.run(3);
  assert.ok(dist(him, posts[2]) < 260, 'he comes to see what you want with it');
  h.setDown(posts[2]);
  h.stand({ x: posts[2].pos.x + 500, z: posts[2].pos.z });
  assert.equal(h.mark('pl123'), null);
  assert.ok(went(posts[2], 22) < 90, 'round it where it is now');
});

test('fly the course as he does and he puts up a sixth post; straight through does not count', async (t) => {
  const h = await roadFlight(t, someonesCoursePlant);
  h.visit(someonesCoursePlant, 'pl123', 'builder', 600, 1.1 + Math.PI / 2);
  const posts = h.parts('pl123').filter((e) => e.type === 'beacon').sort((a, b) => a.data.plants.pl123.role.localeCompare(b.data.plants.pl123.role));
  const c = Math.cos(1.1), s = Math.sin(1.1);
  const fly = (weave) => {
    const way = posts.map((p, i) => ({ x: p.pos.x - s * (weave && i % 2 ? 75 : -75), z: p.pos.z + c * (weave && i % 2 ? 75 : -75) }));
    way.unshift({ x: way[0].x - c * 90, z: way[0].z - s * 90 });
    way.push({ x: way.at(-1).x + c * 90, z: way.at(-1).z + s * 90 });
    h.stand(way[0]); h.run(0.5);
    for (let i = 1; i < way.length; i += 1) {
      const d = dist(way[i - 1], way[i]);
      const v = { x: (way[i].x - way[i - 1].x) / d * 170, z: (way[i].z - way[i - 1].z) / d * 170 };
      h.stand(way[i - 1], v);
      h.run(d / 170, (k) => { if (k % 6 === 0) h.stand({ x: way[i - 1].x + v.x * k / 60, z: way[i - 1].z + v.z * k / 60 }, v); });
    }
    h.run(0.5);
  };
  fly(false);
  assert.equal(h.mark('pl123'), null, 'straight through is not flying it');
  h.stand({ x: posts[2].pos.x - s * 500, z: posts[2].pos.z + c * 500 }); h.run(1);
  fly(true);
  assert.equal(h.mark('pl123')?.ending, 'clean');
  assert.deepEqual([h.said, h.paid], [['Clean. That earns a harder one.'], [150]]);
  h.comeBack(h.mark('pl123'));
  assert.equal(h.parts('pl123').filter((e) => e.type === 'beacon').length, 6);
  const him = h.part('pl123', 'builder'), at = { ...him.pos };
  h.run(6);
  assert.ok(dist(him, at) > 100, 'and he still flies it');
});

test('break one of his posts and he packs up, and what is left stands there', async (t) => {
  const h = await roadFlight(t, someonesCoursePlant);
  h.visit(someonesCoursePlant, 'pl123', 'builder', 600, 1.1 + Math.PI / 2);
  h.shoot(h.part('pl123', 'post 4'), 500);
  h.run(1);
  assert.equal(h.mark('pl123')?.ending, 'packed up');
  h.comeBack(h.mark('pl123'));
  assert.deepEqual([h.part('pl123', 'builder'), h.parts('pl123').length], [null, 4]);
});

test('the coffee hatch serves round the ring, and keeps a place for one who waits', async (t) => {
  const h = await roadFlight(t, coffeeHatchPlant);
  const hatch = h.visit(coffeeHatchPlant, 'pl274', 'hatch', 620);
  const caught = new Set();
  h.run(20, () => { for (const e of h.parts('pl274')) if (e.data.lampsFlashing && /regular/.test(e.data.plants.pl274.role)) caught.add(e.data.plants.pl274.role); });
  assert.ok(caught.size >= 3, `one after another they get theirs (${[...caught]})`);
  assert.ok(h.parts('pl274').length <= 6, 'and no mugs pile up');
  h.stand({ x: hatch.pos.x + 90, z: hatch.pos.z - 220 });
  h.until(() => h.mark('pl274'), 30, (i) => { if (i % 6 === 0) h.stand({ ...h.pilot().pos }); });
  assert.equal(h.mark('pl274').ending, 'regular');
  assert.deepEqual(h.said, ['That place is yours, then.']);
  assert.ok(h.part('pl274', 'your mug'));
  h.comeBack(h.mark('pl274'), 700);
  assert.equal(h.parts('pl274').filter((e) => e.type === 'ship').length, 5);
});

test('tow the coffee hatch and the ring goes with it; where you let go is where it is', async (t) => {
  const h = await roadFlight(t, coffeeHatchPlant);
  const hatch = h.visit(coffeeHatchPlant, 'pl274', 'hatch');
  h.run(1);
  const from = { ...hatch.pos };
  h.catch(hatch);
  h.carry(80, 0, 14, () => dist(hatch, from) < 800);
  for (let i = 1; i < 5; i += 1) assert.ok(dist(h.part('pl274', `regular ${i}`), hatch) < 480, 'they are not going without');
  h.setDown(hatch);
  h.run(1);
  assert.equal(h.mark('pl274')?.ending, 'moved');
  assert.ok(dist(h.mark('pl274'), from) > 650);
});

test('shoot at the coffee hatch and there is nothing left but empties', async (t) => {
  const h = await roadFlight(t, coffeeHatchPlant);
  h.visit(coffeeHatchPlant, 'pl274', 'hatch');
  h.shoot(h.part('pl274', 'regular 2'));
  h.run(1);
  assert.equal(h.mark('pl274')?.ending, 'shut');
  h.comeBack(h.mark('pl274'));
  assert.deepEqual(h.parts('pl274').map((e) => e.type), ['cargo', 'cargo', 'cargo', 'cargo']);
});

test('the ring of windows ticks round, waits for the one you took, and closes about you if you lie in it', async (t) => {
  const h = await roadFlight(t, pl230VennsWindow);
  const lamp = h.visit(pl230VennsWindow, 'pl230', 'lamp 2');
  const middle = () => { const all = h.parts('pl230'); return { x: all.reduce((n, e) => n + e.pos.x, 0) / 6, z: all.reduce((n, e) => n + e.pos.z, 0) / 6 }; };
  h.run(3);
  const o = middle(), bearing = () => Math.atan2(lamp.pos.z - o.z, lamp.pos.x - o.x), was = bearing();
  h.run(5);
  assert.ok(off(bearing(), was) > 0.5, 'it goes round');
  h.catch(lamp);
  h.run(1);
  const other = h.part('pl230', 'lamp 5'), at = { ...other.pos };
  h.run(4, (i) => { if (i % 6 === 0) h.stand({ ...h.pilot().pos }); });
  assert.ok(dist(other, at) < 25, 'they wait for it');
  h.setDown(lamp);
  h.stand({ x: o.x + 500, z: o.z });
  h.run(8);
  assert.ok(Math.abs(dist(lamp, o) - 165) < 40, `back at its hour (${dist(lamp, o).toFixed(0)})`);
  assert.equal(h.mark('pl230'), null);
  h.stand(o);
  h.run(6, (i) => { if (i % 6 === 0) h.stand(o); });
  assert.ok(dist(lamp, o) < 140, 'in close about you');
  h.until(() => h.mark('pl230'), 12, (i) => { if (i % 6 === 0) h.stand(o); });
  assert.equal(h.mark('pl230').ending, 'an audience');
  assert.deepEqual(h.said, ['Best seat there is.']);
});

test('take one window clean away and the clock runs on with a gap in it', async (t) => {
  const h = await roadFlight(t, pl230VennsWindow);
  const lamp = h.visit(pl230VennsWindow, 'pl230', 'lamp 3');
  const from = { ...lamp.pos };
  h.catch(lamp);
  h.carry(100, 0, 14, () => dist(lamp, from) < 1000);
  h.setDown(lamp);
  h.run(1);
  assert.equal(h.mark('pl230')?.ending, 'a gap');
  assert.equal(h.state.entities.get(lamp.id), lamp, 'yours now');
  h.comeBack(h.mark('pl230'));
  assert.deepEqual([h.part('pl230', 'lamp 3')?.id === lamp.id || !h.part('pl230', 'lamp 3'), ['venn', 'lamp 1', 'lamp 2', 'lamp 4', 'lamp 5'].every((role) => h.part('pl230', role))], [true, true]);
});

test('what an older build saved of these four is cleared by a load', async (t) => {
  const h = await roadFlight(t, [coffeeHatchPlant, pl205TheLitHull, pl230VennsWindow]);
  for (const stamp of ['plantsPl274Hatch', 'plantsPl274Mug', 'plantsPl205Hull', 'plantsPl230Window']) {
    h.runtime.spawn({ type: stamp.endsWith('Mug') ? 'payload' : 'beacon', pos: { x: h.pilot().pos.x + 300, z: h.pilot().pos.z }, vel: { x: 0, z: 0 }, radius: 6, mass: 10,
      hull: 1, hullMax: 1, flags: { persistent: true }, data: { [stamp]: true, parentType: 'story_prop' } });
  }
  h.step(2);
  const again = await h.reloaded();
  again.step(2);
  assert.deepEqual(again.state.entityList.filter((e) => e.data && Object.keys(e.data).some((key) => /^plantsPl(274|205|230)/.test(key))).map((e) => e.data), []);
});
