// Finds: scenes with a place of their own. Where they are, and what keeps the ground round them empty.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openWater, roadFlight } from './helpers/roadFlight.mjs';
import flightPlants from '../src/runtime/flightPlants.js';
import { sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { computeNearMissLampFlash } from '../src/render/shipEffectPools.js';
import { tickLivedVignettes } from '../src/systems/livedWorldDirector.js';
import { brokenTollPlant } from '../src/systems/plants/brokenTollPlant.js';
import { ownFaultPlant } from '../src/systems/plants/ownFaultPlant.js';
import { pl205TheLitHull } from '../src/systems/plants/pl205TheLitHull.js';
import { placedFinds, sceneIsOn } from '../src/systems/sceneGround.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const FINDS = Object.values(flightPlants).filter((plant) => plant.place);

test('eleven finds, each inside its sector, off the docks and the gates, and out of sight of one another', async (t) => {
  assert.equal(FINDS.length, 11);
  assert.deepEqual(placedFinds().map((p) => p.plId).sort(), FINDS.map((p) => p.place.plId).sort());
  for (const sector of new Set(FINDS.map((p) => p.place.sector))) {
    const h = await roadFlight(t, [], { sector });
    const here = FINDS.filter((p) => p.place.sector === sector);
    const stops = h.state.entityList.filter((e) => e.type === 'station');
    for (const { place, name } of here) {
      const out = dist(place, sectorGlobalOrigin(sector));
      assert.ok(out < SECTOR_BY_ID.get(sector).worldRadius - 400, `${name} is ${out.toFixed(0)} wu out`);
      for (const stop of stops) assert.ok(dist(place, stop.pos) > 950, `${name} is ${dist(place, stop.pos).toFixed(0)} wu from ${stop.data?.stationId || stop.id}`);
      for (const other of here) if (other.name !== name) assert.ok(dist(place, other.place) > 2000, `${name} and ${other.name}: ${dist(place, other.place).toFixed(0)}`);
    }
    // Somebody who only flies from dock to dock and through the four first gates still sees one of them go about its business.
    const inSight = stops.filter((e) => dist(e.pos, sectorGlobalOrigin(sector)) < 5500
      && (!e.data?.isGate || /Helios|Ceres|Tethys|Vesta/.test(e.data.name)));
    const offLane = (place) => Math.min(...inSight.flatMap((a, i) => inSight.slice(i + 1).map((b) => {
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const along = Math.max(0, Math.min(1, ((place.x - a.pos.x) * dx + (place.z - a.pos.z) * dz) / (dx * dx + dz * dz)));
      return dist(place, { x: a.pos.x + dx * along, z: a.pos.z + dz * along });
    })));
    const wanted = sector === 'sector_vesta_forge' ? 1 : 2;
    const seen = here.filter(({ place }) => offLane(place) < 900).map(({ name }) => name);
    assert.ok(seen.length >= wanted, `${sector}: only ${seen.join(', ') || 'none'} can be seen from a lane`);
    await h.close();
  }
});

test('a find is there before you are, in the same spot each time, and waits as long as you like', async (t) => {
  const h = await roadFlight(t, pl205TheLitHull);
  const { place } = pl205TheLitHull;
  h.stand({ x: place.x + 3000, z: place.z }); h.run(5);
  assert.equal(h.parts('pl205').length, 0, 'not while you are nowhere near');
  h.stand({ x: place.x + 1300, z: place.z });
  h.until(() => h.part('pl205', 'hull'), 3);
  const first = { ...h.part('pl205', 'hull').pos };
  assert.ok(dist(first, h.pilot().pos) > 850 && dist(first, place) < 600);
  h.stand({ x: place.x + 700, z: place.z });
  h.run(200, (i) => { if (i % 60 === 0) h.stand({ x: place.x + 700, z: place.z }); });
  assert.ok(h.part('pl205', 'hull'), 'still there after three minutes');
  h.stand({ x: place.x + 4000, z: place.z }); h.run(2);
  assert.equal(h.parts('pl205').length, 0);
  h.stand({ x: place.x + 1300, z: place.z }); h.run(1);
  assert.ok(dist(h.part('pl205', 'hull').pos, first) < 1, 'and there again');
});

test('while you are at a find nobody else plays to you, and for a while after', async (t) => {
  const h = await roadFlight(t, [pl205TheLitHull, brokenTollPlant, ownFaultPlant]);
  const { place } = pl205TheLitHull;
  const others = () => h.parts('pl131').length + h.parts('pl109').length;
  h.stand({ x: place.x + 1200, z: place.z }); h.run(1);
  h.stand({ x: place.x + 500, z: place.z });
  h.run(120, (i) => { if (i % 60 === 0) h.stand({ x: place.x + 500, z: place.z }); assert.equal(others(), 0); });
  assert.equal(sceneIsOn(h.state, h.state.simTime), true);
  const runtime = { state: h.state, get helpers() { throw new Error('a lived scene looked for room'); }, get bus() { throw new Error('a lived scene spoke'); } };
  tickLivedVignettes(runtime);
  h.stand(openWater(h.state));
  h.run(60, () => assert.equal(others(), 0, 'nothing on its heels'));
  assert.equal(sceneIsOn(h.state, h.state.simTime), false);
  h.until(others, 90);
  const [one] = [...h.parts('pl131'), ...h.parts('pl109')];
  assert.ok(dist(one.pos, place) > 500, 'and not on its ground');
});

test('a brush along somebody’s side is not a shot', async (t) => {
  const h = await roadFlight(t, pl205TheLitHull);
  const hull = h.visit(pl205TheLitHull, 'pl205', 'hull', 400);
  for (let i = 0; i < 2; i += 1) {
    h.stand({ x: hull.pos.x + 90, z: hull.pos.z }, { x: -260, z: 0 });
    h.run(1.5);
  }
  assert.equal(h.mark('pl205'), null);
});

test('lamps that a scene lights are bright on the page, where they are drawn, for as long as it asks', async (t) => {
  const h = await roadFlight(t, pl205TheLitHull);
  const hull = h.visit(pl205TheLitHull, 'pl205', 'hull', 400);
  h.onPage(hull).data.lampsFlashing = false; // it was born lit: from here on the light has to be sent
  h.onPage(hull).data.lampFlashUntil = 0;
  const bright = () => computeNearMissLampFlash(h.onPage(hull), h.state.simTime) > 1;
  let lit = 0;
  h.run(4, () => { lit += bright() / 60; });
  assert.ok(lit > 3.7, `lit all the while (${lit.toFixed(1)} s of 4)`);
  h.shoot(hull); h.run(3);
  lit = 0;
  h.run(4, () => { lit += bright() / 60; });
  assert.equal(lit, 0, 'and not after a shot');
});
