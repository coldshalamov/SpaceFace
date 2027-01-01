// A new pilot starts beside Helios, and the sector's loose scenery is fixed and placed by the seed. On
// about one new game in five a rack or a dock stood in the first straight burn. The pilot drifted or
// flew his nose into it, and holding W for three minutes moved him less than one unit (GitHub runs
// 52984481063 and 52989323665, both after Continue).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import {
  EVERYDAY_SPACE_KIT_SALT, blocksLaunch, everydaySpaceKitDressingForSector,
} from '../src/data/everydaySpaceKitDressing.js';
import { makeRescueCastSpecs } from '../src/onboarding/rescueOpening.js';
import { world } from '../src/systems/world.js';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

const HOME = 'sector_helios_prime';

function enterHome(seed) {
  const sim = createSimulation({ seed, systems: [world] });
  sim.state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, alive: true, collides: false, radius: 8, mass: 1,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} });
  sim.state.playerId = player.id;
  sim.registry.get('world').enterSector(HOME, { placePlayer: false });
  return sim;
}

test('no seed leaves fixed scenery in the first burn or on the first lesson', () => {
  const sim = enterHome(146);
  const active = sim.state.world.sectorContents[HOME];
  const seat = sim.state.world.sectors[HOME].openingSeat;
  const berth = active.stations.find((row) => row.stationId === 'station_helios').pos;
  const wrecks = active.pois.filter((row) => row.type === 'wreck' || row.type === 'derelict');
  const lesson = makeRescueCastSpecs(seat, () => 0.5, { beside: seat.heading, clearOf: berth });
  const kit = (seed, openingSeat) => everydaySpaceKitDressingForSector(HOME, 'core',
    mulberry32(hash32(seed, HOME, 0, EVERYDAY_SPACE_KIT_SALT)), { ...active, wrecks, openingSeat });
  const near = (row, x, z, reach) => Math.hypot(row.pos.x - x, row.pos.z - z) < row.radius + reach;
  const inTheWay = (row) => {
    for (let d = -10; d <= 300; d += 5) {
      if (near(row, seat.x + Math.cos(seat.heading) * d, seat.z + Math.sin(seat.heading) * d, 20)) return true;
    }
    return ['rock', 'derelict'].some((slot) => near(row, lesson[slot].pos.x, lesson[slot].pos.z, lesson[slot].radius));
  };

  let before = 0;
  for (let seed = 1; seed <= 1000; seed++) {
    const old = kit(seed, null), now = kit(seed, seat);
    if (old.some(inTheWay)) before++;
    assert.deepEqual(now.filter(inTheWay).map((row) => row.placeId), [], `seed ${seed}`);
    // Only what stood in the lane moves. The rest of the sector is the one the seed always made.
    now.forEach((row, i) => {
      const was = old[i];
      assert.equal(row.placeId, was.placeId);
      if (!blocksLaunch(was.pos, was.radius, seat, was.anchorPos)) assert.deepEqual(row, was, `seed ${seed}`);
      else {
        const reach = (at) => Math.hypot(at.x - was.anchorPos.x, at.z - was.anchorPos.z);
        assert.ok(Math.abs(reach(row.pos) - reach(was.pos)) < 1e-6, 'the prop keeps its distance from the station');
      }
    });
  }
  assert.ok(before > 100, `the lane was blocked on ${before} of 1000 seeds without the seat`);
  sim.dispose();
});

test('a pilot who taps W, saves and comes back through Continue flies off when he holds W', async (t) => {
  // Seed 146 stood a parts rack at (1400, -363), square across the nose.
  const h = await bootSimHost({ seed: 146, boot: { kind: 'adventure' } });
  t.after(() => h.dispose());
  await h.enterFlight();
  const key = (type) => h.input.ingestLaneDomEvent({ type, code: 'KeyW', key: 'w', pressed: type === 'keydown', repeat: false });
  const ship = () => h.state.entities.get(h.state.playerId);
  await h.step(234);
  key('keydown');
  await h.step(8);
  key('keyup');
  const { ok } = await h.reload();
  assert.equal(ok, true);
  await h.step(600); // he drifts up the lane while the game comes back
  const from = { ...ship().pos };
  key('keydown');
  await h.step(180);
  const flown = Math.hypot(ship().pos.x - from.x, ship().pos.z - from.z);
  assert.ok(flown > 300, `three seconds of W moved him ${flown.toFixed(1)}`);
});
