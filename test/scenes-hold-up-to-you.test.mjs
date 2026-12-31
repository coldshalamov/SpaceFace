// What a pilot does to a roadside scene that nobody planned for: kill somebody and come back, throw what ticks at them after
// they have paid, hand over a load that is not his to give, take hold of the wrong one, save half way.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openWater, roadFlight } from './helpers/roadFlight.mjs';
import { brokenTollPlant } from '../src/systems/plants/brokenTollPlant.js';
import { chasedThiefPlant } from '../src/systems/plants/chasedThiefPlant.js';
import { deadStickPlant } from '../src/systems/plants/deadStickPlant.js';
import { movingHousePlant } from '../src/systems/plants/movingHousePlant.js';
import { outriderPlant } from '../src/systems/plants/outriderPlant.js';
import { ownFaultPlant } from '../src/systems/plants/ownFaultPlant.js';
import { pl124ParkedLight } from '../src/systems/plants/pl124ParkedLight.js';
import { pl231MarshsLine } from '../src/systems/plants/pl231MarshsLine.js';
import { tankerWakePlant } from '../src/systems/plants/tankerWakePlant.js';
import { tickingCratePlant } from '../src/systems/plants/tickingCratePlant.js';

const CERES = 'sector_ceres_belt', KILL = 1e6;
const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const beside = (h, body, wu = 400) => h.stand({ x: body.pos.x + wu, z: body.pos.z });

test('kill the outrider and it is not there the next time, nor after a load', async (t) => {
  const h = await roadFlight(t, outriderPlant);
  const rider = h.meet('pl184', 'outrider');
  h.shoot(rider, KILL);
  h.run(3);
  assert.equal(h.mark('pl184')?.ending, 'cut out');
  h.comeBack(h.mark('pl184'));
  assert.equal(h.part('pl184', 'outrider'), null, 'dead');
  const mark = h.mark('pl184'), again = await h.reloaded();
  again.comeBack(mark);
  assert.equal(again.part('pl184', 'outrider'), null, 'still dead');
});

test('kill Marsh after she has shut the yard and it stays shut, without her', async (t) => {
  const h = await roadFlight(t, pl231MarshsLine, { sector: CERES });
  const marsh = h.visit(pl231MarshsLine, 'pl231', 'marsh');
  h.shoot(h.part('pl231', 'piece 4'));
  h.run(2);
  assert.equal(h.mark('pl231')?.ending, 'shut');
  h.shoot(marsh, KILL);
  h.run(1);
  const mark = h.mark('pl231');
  h.comeBack(mark);
  assert.ok(h.part('pl231', 'piece 1'));
  assert.equal(h.part('pl231', 'marsh'), null);
  const again = await h.reloaded();
  again.comeBack(mark);
  assert.equal(again.part('pl231', 'marsh'), null);
});

test('kill the hotshot before anything has come of it, save at once, and he does not turn up again', async (t) => {
  const h = await roadFlight(t, ownFaultPlant);
  h.shoot(h.meet('pl109', 'hotshot'), KILL);
  h.step(2);
  const again = await h.reloaded();
  again.stand(openWater(again.state));
  assert.equal(again.run(45, () => !again.part('pl109', 'hotshot')), 45);
});

test('the crate goes on being a bomb after he has paid: throw it at something and it goes off', async (t) => {
  const h = await roadFlight(t, tickingCratePlant);
  const crate = h.meet('pl156', 'crate');
  h.catch(crate);
  h.carry(-70, 0, 25, () => !h.mark('pl156'));
  assert.deepEqual([h.mark('pl156')?.ending, h.paid], ['taken away', [160]]);
  h.setDown(crate);
  const { x, z } = crate.pos;
  const wall = h.runtime.spawn({ type: 'wreck', pos: { x: x - 260, z }, vel: { x: 0, z: 0 }, radius: 30, mass: 400, hull: 9000, hullMax: 9000, collides: true, physicsBody: { mass: 400 }, data: {} });
  h.stand({ x: x + 330, z });
  h.step(2);
  h.put(crate, { x, z }, { x: -190, z: 0 });
  h.until(() => h.mark('pl156').ending === 'went off', 4);
  assert.notEqual(h.state.entities.get(crate.id), crate);
  assert.ok(Math.hypot(wall.vel.x, wall.vel.z) > 1, 'and shoves what it hit');
  assert.deepEqual(h.paid, [160], 'he does not pay twice');
  h.comeBack(h.mark('pl156'));
  assert.equal(h.part('pl156', 'crate'), null);
  assert.ok(h.part('pl156', 'scrap 1'));
});

test('and on a later day, after a load, one shot still sets it off', async (t) => {
  const h = await roadFlight(t, tickingCratePlant);
  h.catch(h.meet('pl156', 'crate'));
  h.carry(-70, 0, 25, () => !h.mark('pl156'));
  h.setDown(h.part('pl156', 'crate'));
  const again = await h.reloaded();
  again.comeBack(again.mark('pl156'));
  const crate = again.part('pl156', 'crate');
  assert.ok(crate);
  again.shoot(crate);
  again.run(1);
  assert.equal(again.mark('pl156').ending, 'went off');
  again.comeBack(again.mark('pl156'));
  assert.equal(again.part('pl156', 'crate'), null);
});

for (const [what, data] of [
  ['a mission’s load', { missionId: 'mission_7' }],
  ['a load a mission marks in its own way', { spineBreakMissionId: 'spine_2' }],
  ['a sealed pod', { cargoIdentity: { originId: 'station_a', destinationId: 'station_b' } }],
  ['a pod with somebody in it', { survivorPod: true }],
  ['something the world keeps by name', { worldRecordId: 'record_9' }],
]) {
  test(`Marsh does not take ${what}`, async (t) => {
    const h = await roadFlight(t, pl231MarshsLine, { sector: CERES });
    const { x, z } = h.visit(pl231MarshsLine, 'pl231', 'marsh').pos;
    const load = h.runtime.spawn({ type: 'cargo', pos: { x: x + 420, z }, vel: { x: 0, z: 0 }, radius: 9, mass: 20, hull: 80, hullMax: 80, collides: true, physicsBody: { mass: 20 }, data: { masslineTetherable: true, ...data } });
    h.step(2);
    h.catch(load);
    h.carry(-70, 0, 9, () => load.pos.x > x + 150);
    h.setDown(load);
    h.run(3);
    assert.equal(h.mark('pl231'), null);
    assert.equal(h.state.entities.get(load.id), load);
    assert.equal(load.data.plants?.pl231, undefined, 'it is still what it was');
    assert.deepEqual(h.said, ['That one is spoken for.']);
  });
}

test('Marsh does not take what belongs to another scene', async (t) => {
  const h = await roadFlight(t, [pl231MarshsLine, movingHousePlant]);
  h.meet('pl108', 'chair');
  const chair = h.part('pl108', 'chair');
  const { freeForTheTaking } = await import('../src/systems/sceneGround.js');
  assert.equal(freeForTheTaking(chair), false);
  assert.equal(freeForTheTaking(h.crate({ x: chair.pos.x + 200, z: chair.pos.z })), true, 'your own crate is yours to give');
});

test('take the chair while it is still on the string and the tug turns back to look', async (t) => {
  const faults = t.mock.method(console, 'error', () => {});
  const h = await roadFlight(t, movingHousePlant);
  const tug = h.meet('pl108', 'tug'), chair = h.part('pl108', 'chair');
  h.catch(chair);
  const heading = Math.atan2(tug.vel.z, tug.vel.x);
  h.carry(-60, 0, 4);
  h.setDown(chair);
  let back = false;
  h.run(25, (i) => {
    if (i % 6 === 0) beside(h, chair, 90);
    back ||= Math.cos(heading) * tug.vel.x + Math.sin(heading) * tug.vel.z < -10;
  });
  assert.ok(back, 'it turned round');
  assert.deepEqual(faults.mock.calls.map((call) => String(call.arguments[0])), [], 'and nothing broke');
  h.until(() => h.mark('pl108'), 60);
  assert.equal(h.mark('pl108').ending, 'lost');
});

test('shoot the chair to bits on the string and they go on without it', async (t) => {
  const h = await roadFlight(t, movingHousePlant);
  h.meet('pl108', 'tug');
  h.shoot(h.part('pl108', 'chair'), KILL);
  h.run(1);
  assert.equal(h.mark('pl108')?.ending, 'lost');
  h.comeBack(h.mark('pl108'));
  assert.deepEqual([!!h.part('pl108', 'tug'), !!h.part('pl108', 'stove'), !!h.part('pl108', 'chair')], [true, true, false]);
});

test('the jerk of your Rope is not a shot: the tug does not run from it', async (t) => {
  const h = await roadFlight(t, movingHousePlant);
  const tug = h.meet('pl108', 'tug');
  const hurt = (kind) => h.bus.emit('combat:damage', { attackerId: h.state.playerId, targetId: tug.id, amount: 4, origin: { kind } });
  hurt('massline_whip_recoil');
  assert.equal(h.mark('pl108'), null);
  hurt('weapon');
  assert.equal(h.mark('pl108')?.ending, 'robbed');
});

test('save with the tanker’s goods in the road and they do not lie there twice', async (t) => {
  const h = await roadFlight(t, tankerWakePlant);
  h.meet('pl159', 'tanker');
  h.run(2);
  assert.ok(h.part('pl159', 'tail 1'));
  const again = await h.reloaded();
  again.step();
  assert.equal(again.parts('pl159').length, 0, 'half a scene is no scene: it has not happened yet');
});

test('take the outrider on the Rope and they stop, and pay to have it back', async (t) => {
  const h = await roadFlight(t, outriderPlant);
  const rider = h.meet('pl184', 'outrider');
  h.run(4);
  const crates = () => h.state.entityList.filter((e) => e.alive !== false && e.data?.commodityId === 'cmdty_ore_platinoid').length;
  const had = crates();
  h.catch(rider);
  h.until(() => h.mark('pl184'), 6, (i) => { if (i % 6 === 0) h.stand({ ...h.pilot().pos }); });
  assert.equal(h.mark('pl184').ending, 'cut out');
  assert.deepEqual(h.said, ['Here. Let our rider go.']);
  assert.equal(crates(), had + 1);
});

test('stop the old ship short of its friend and the friend comes over to it', async (t) => {
  const h = await roadFlight(t, deadStickPlant);
  const glider = h.meet('pl249', 'glider'), friend = h.part('pl249', 'friend');
  h.run(3);
  h.put(glider, { x: friend.pos.x - 190, z: friend.pos.z - 60 }, { x: 0, z: 0 });
  beside(h, friend, 500);
  h.until(() => h.mark('pl249'), 20);
  assert.equal(h.mark('pl249').ending, 'home');
  assert.ok(dist(glider, friend) < 110);
});

test('shoot the toll sign to bits and he is out of business', async (t) => {
  const h = await roadFlight(t, brokenTollPlant);
  h.meet('pl131', 'raider');
  h.shoot(h.part('pl131', 'sign'), KILL);
  h.run(2);
  assert.equal(h.mark('pl131')?.ending, 'run off');
  h.comeBack(h.mark('pl131'));
  assert.equal(h.part('pl131', 'sign'), null);
});

test('break a racing post and the other one is what stays', async (t) => {
  const h = await roadFlight(t, pl124ParkedLight, { sector: 'sector_tethys_junction' });
  h.visit(pl124ParkedLight, 'pl124', 'light');
  h.shoot(h.part('pl124', 'near post'), KILL);
  h.run(2);
  h.comeBack(h.mark('pl124'));
  assert.deepEqual([!!h.part('pl124', 'near post'), !!h.part('pl124', 'far post')], [false, true]);
});

test('drag two pieces out of Marsh’s yard and there are two holes in the row', async (t) => {
  const h = await roadFlight(t, pl231MarshsLine, { sector: CERES });
  const { x, z } = h.visit(pl231MarshsLine, 'pl231', 'marsh').pos;
  h.put(h.part('pl231', 'piece 2'), { x: x + 1100, z });
  h.put(h.part('pl231', 'piece 6'), { x: x + 1100, z: z + 200 });
  h.until(() => h.mark('pl231'), 1);
  h.comeBack(h.mark('pl231'), -500);
  assert.equal(h.parts('pl231').filter((e) => e.type !== 'ship' && Math.hypot(e.pos.x - x, e.pos.z - z) < 300).length, 4);
});

test('kill one of the thief’s haulers and only that one is remembered', async (t) => {
  const h = await roadFlight(t, chasedThiefPlant);
  h.shoot(h.meet('pl158', 'hauler b'), KILL);
  h.run(2);
  assert.deepEqual(h.mark('pl158')?.dead, ['hauler b']);
});
