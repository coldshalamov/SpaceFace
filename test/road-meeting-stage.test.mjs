// Whose turn it is on the road, and at the gate. The scenes themselves have their own tests.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CERES, HELIOS, openWater, roadFlight } from './helpers/roadFlight.mjs';
import { ROAD } from '../src/systems/roadMeeting.js';
import { brokenTollPlant } from '../src/systems/plants/brokenTollPlant.js';
import { chasedThiefPlant } from '../src/systems/plants/chasedThiefPlant.js';
import { emptyBerthPlant } from '../src/systems/plants/emptyBerthPlant.js';
import { sharedCabPlant } from '../src/systems/plants/sharedCab.js';
import { ownFaultPlant } from '../src/systems/plants/ownFaultPlant.js';
import { shadowPilotPlant } from '../src/systems/plants/shadowPilotPlant.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { tankerWakePlant } from '../src/systems/plants/tankerWakePlant.js';
import { waitingLinePlant } from '../src/systems/plants/waitingLinePlant.js';

// Every road meeting: its file, its id, and the part that is there first.
const ALL = [
  ['brokenTollPlant', 'pl131'], ['chasedThiefPlant', 'pl158'], ['tankerWakePlant', 'pl159'], ['stalledStringPlant', 'pl220'],
  ['movingHousePlant', 'pl108'], ['ownFaultPlant', 'pl109'], ['darkStretchPlant', 'pl132'], ['tickingCratePlant', 'pl156'],
  ['deadStickPlant', 'pl249'], ['carriedWord', 'pl302'], ['outriderPlant', 'pl184'], ['stillEvenPlant', 'pl110'],
  ['firstLight', 'pl294'],
  // And every find: these have a place of their own.
  ['pl205TheLitHull', 'pl205'], ['someonesCourse', 'pl123'], ['coffeeHatch', 'pl274'], ['pl230VennsWindow', 'pl230'],
  ['pl50LostDrone', 'pl50'], ['pl245TheBellsHush', 'pl245'], ['pl231MarshsLine', 'pl231'], ['pl89Hitchhiker', 'pl89'],
  ['pl124ParkedLight', 'pl124'], ['pl126KeepingIt', 'pl126'], ['windowWarmer', 'pl280'],
];

const ROADSIDE = [brokenTollPlant, chasedThiefPlant, ownFaultPlant, tankerWakePlant];
const IDS = ['pl131', 'pl158', 'pl109', 'pl159'];
const out = (h) => IDS.filter((id) => h.parts(id).length > 0);

test('one meeting at a time, out of sight at first, with nothing in between', async (t) => {
  const h = await roadFlight(t, ROADSIDE);
  h.stand(openWater(h.state), { x: 25, z: 0 });
  const seen = [];
  let last = null, quiet = 0, pushed = 0;
  h.run(330, (i) => {
    if (i % 10) return;
    const now = out(h);
    assert.ok(now.length <= 1, `two at once: ${now}`);
    pushed = Math.max(pushed, Math.hypot(h.pilot().vel.x, h.pilot().vel.z));
    if (now[0] && now[0] !== last) {
      const nearest = Math.min(...h.parts(now[0]).map((b) => Math.hypot(b.pos.x - h.pilot().pos.x, b.pos.z - h.pilot().pos.z)));
      assert.ok(nearest > 800, `${now[0]} set out ${nearest.toFixed(0)} wu away`);
      if (seen.length) assert.ok(quiet > 45, `only ${quiet.toFixed(0)} s of nothing before ${now[0]}`);
      seen.push(now[0]);
    }
    if (now[0]) { last = now[0]; quiet = 0; } else { quiet += 10 / 60; last = quiet > 1 ? null : last; }
  });
  assert.ok(seen.length >= 2, `met ${seen}`);
  assert.equal(new Set(seen).size, seen.length, 'and not the same one again');
  assert.deepEqual(h.paid, [], 'doing nothing costs and earns nothing');
  assert.equal(h.mark('pl131'), null, 'he never took the sign for stolen, though it caught on the yard on the way');
  assert.ok(pushed < 60, `nobody pushed him along on the way out (${pushed.toFixed(0)} wu/s)`);
});

test('nothing on the road while docked, in a swarm, in the first lesson or in a fight; the same seed plays the same', async (t) => {
  const first = [];
  for (let run = 0; run < 2; run += 1) {
    const h = await roadFlight(t, ROADSIDE);
    h.stand(openWater(h.state));
    if (run === 0) {
      h.state.onboarding = { active: true, finished: false };
      h.run(20);
      assert.deepEqual(out(h), []);
      h.state.onboarding = { active: false, finished: true };
      const raider = h.runtime.spawn({ type: 'ship', team: 1, pos: { x: h.pilot().pos.x + 400, z: h.pilot().pos.z }, radius: 8, mass: 12, hull: 50, hullMax: 50, data: {} });
      h.run(20);
      assert.deepEqual(out(h), [], 'not in the middle of a fight');
      h.system('world').helpers?.removeEntity?.(raider.id);
      await h.close();
      continue;
    }
    h.until(() => out(h).length, 40);
    first.push(out(h)[0], ...h.parts(out(h)[0]).map((b) => [Math.round(b.pos.x), Math.round(b.pos.z)]));
    await h.close();
    const twin = await roadFlight(t, ROADSIDE);
    twin.stand(openWater(twin.state));
    twin.until(() => out(twin).length, 40);
    assert.deepEqual([out(twin)[0], ...twin.parts(out(twin)[0]).map((b) => [Math.round(b.pos.x), Math.round(b.pos.z)])], first);
    // Taken down, it leaves nothing behind.
    const id = out(twin)[0];
    ROADSIDE.forEach((plant) => plant.destroy());
    twin.step(2);
    assert.deepEqual(twin.parts(id), []);
  }
});

test('one stranger waits where you come in, not all of them, and not the same one every time', async (t) => {
  const waiting = [shadowPilotPlant, sharedCabPlant, emptyBerthPlant, waitingLinePlant];
  const h = await roadFlight(t, [...waiting, brokenTollPlant], { seed: 4247 });
  const met = new Set();
  for (let i = 0; i < 8; i += 1) {
    h.system('world').enterSector(i % 2 ? HELIOS : CERES, { fromJump: true, via: 'gate', placePlayer: true });
    h.state.mode = 'flight';
    h.run(3);
    const out = waiting.filter((plant) => plant._owned?.size || plant._memory?.size);
    assert.ok(out.length <= 1, `${out.map((plant) => plant.name)} all at once`);
    if (out.length) {
      met.add(out[0].name);
      h.run(ROAD.firstS + 5);
      assert.equal(h.parts('pl131').length, 0, 'the road waits until you are past him');
    }
  }
  assert.ok(met.size >= 2, `met ${[...met]}`);
});

test('every one of them can be seen, set out beyond your view, and coast while you have hold of them', async (t) => {
  const real = globalThis.document;
  globalThis.document = { createElement: () => ({ style: {}, getContext: () => new Proxy({}, { get: (_, key) => (key === 'createImageData'
    ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : key === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
      : key.toString().startsWith('create') ? () => ({ addColorStop() {} }) : key === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true }) }) };
  t.after(() => { globalThis.document = real; });
  const factory = createVisualFactory();
  for (const [file, plId] of ALL) {
    const mod = await import(`../src/systems/plants/${file}.js`);
    const plant = Object.values(mod).find((value) => typeof value?.update === 'function');
    const h = await roadFlight(t, plant, { sector: plant.place?.sector });
    // A find reaches this far out from its spot.
    h.stand(plant.place ? { x: plant.place.x + 1350, z: plant.place.z } : openWater(h.state));
    h.until(() => h.parts(plId).length, 40);
    for (const body of h.parts(plId)) {
      const wu = Math.hypot(body.pos.x - h.pilot().pos.x, body.pos.z - h.pilot().pos.z);
      assert.ok(wu > 800, `${plId} ${body.data.plants[plId].role} set out ${wu.toFixed(0)} wu away`);
      let meshes = 0;
      factory.build(body)?.traverse((o) => { meshes += !!o.isMesh || !!o.isInstancedMesh; });
      assert.ok(meshes > 0, `${plId} ${body.data.plants[plId].role} can be seen`);
    }
    // Take the first ship in hand, dead still: nothing in it may push.
    h.run(2);
    const ship = h.parts(plId).find((b) => b.type === 'ship') || h.parts(plId)[0];
    h.put(ship, ship.pos, { x: 0, z: 0 });
    h.stand({ x: ship.pos.x + 55, z: ship.pos.z });
    h.step();
    assert.ok(h.rope(ship), `${plId}: F takes it`);
    h.put(ship, ship.pos, { x: 0, z: 0 });
    h.run(1.5);
    assert.ok(Math.hypot(ship.vel.x, ship.vel.z) < 12, `${plId}: it moved itself at ${Math.hypot(ship.vel.x, ship.vel.z).toFixed(1)} in your hands`);
    await h.close();
  }
});
