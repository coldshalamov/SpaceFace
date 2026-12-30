// A roadside scene asks for a velocity and physics moves the ship. Flown with the real solver,
// flight model and plant door: each tick a ship covers its own velocity, once, and gets there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { bindPlants } from '../src/runtime/plantRuntime.js';
import { SECTORS } from '../src/data/sectors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { pl31DrillFormation, PL31_TUNING } from '../src/systems/plants/pl31DrillFormation.js';
import { pl33FuneralTow, PL33_TUNING } from '../src/systems/plants/pl33FuneralTow.js';
import { pl49WeddingConvoy, PL49_TUNING } from '../src/systems/plants/pl49WeddingConvoy.js';
import { jobFiveMinutesLate, J13_LATE_TUNING } from '../src/systems/plants/jobFiveMinutesLate.js';
import { farePoolPlant, FARE_POOL_TUNING } from '../src/systems/plants/farePool.js';

const TICK = 1 / 60;

async function fly(t, plant, tuning, { stationId = null, beside = { x: 90, z: 60 } } = {}) {
  const sectorId = tuning.sector || tuning.sectorId;
  const sector = SECTORS.find((s) => s.id === sectorId);
  const plants = bindPlants([plant]);
  const sim = createSimulation({ seed: 4242, systems: [flightV3, physics, plants] });
  t.after(() => {
    sim.registry.get('physics')._disableSg02DynamicAuthority?.();
    sim.dispose();
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = sectorId;
  state.simTime = 100;
  let anchor = tuning.anchor;
  if (stationId) {
    const record = sector.stations.find((s) => s.id === stationId);
    anchor = sectorLocalToGlobalForSector(record.pos, sectorId);
    sim.spawn({ type: 'station', pos: { ...anchor }, radius: 40, mass: 1e7, collides: true,
      data: { stationId, dockRadius: record.dockRadius || 80 } });
  }
  const pilot = sim.spawn({ type: 'ship', team: 1, radius: 9, mass: 60, hull: 1e6, hullMax: 1e6,
    pos: { x: anchor.x + beside.x, z: anchor.z + beside.z }, data: { isPlayer: true } });
  state.playerId = pilot.id;
  assert.ok(await sim.registry.get('physics').prepareBackend(state));
  bus.emit('sector:enter', { sectorId, sector });
  const find = (mark) => state.entityList.find((e) => e.alive !== false && e.data?.[mark]);
  return { sim, state, bus, pilot, find,
    run(seconds, eachTick) {
      for (let i = 0; i < Math.round(seconds * 60); i += 1) { sim.step(TICK); eachTick?.(i); }
    } };
}

/** Fly on, holding a body to its own velocity every tick. Returns the ground it covered. */
function track(h, body, seconds) {
  let x = body.pos.x;
  let z = body.pos.z;
  const from = { x, z };
  h.run(seconds, (i) => {
    const step = Math.hypot(body.pos.x - x, body.pos.z - z);
    const own = Math.hypot(body.vel.x, body.vel.z) * TICK;
    assert.ok(Math.abs(step - own) <= own * 0.1 + 0.02, `tick ${i}: moved ${step.toFixed(3)}, velocity is worth ${own.toFixed(3)}`);
    x = body.pos.x;
    z = body.pos.z;
  });
  return Math.hypot(x - from.x, z - from.z);
}

for (const [plant, tuning] of [[pl31DrillFormation, PL31_TUNING], [pl33FuneralTow, PL33_TUNING]]) {
  test(`${plant.name}: its ship covers its own velocity once and keeps its pace`, async (t) => {
    const h = await fly(t, plant, tuning);
    h.run(1.5);
    const ship = h.state.entityList.find((e) => e.type === 'ship' && e.id !== h.pilot.id);
    assert.ok(ship, 'the scene is on the road');
    const pace = Math.hypot(ship.vel.x, ship.vel.z);
    assert.ok(pace > 5, 'under way');
    const covered = track(h, ship, 3);
    assert.ok(covered > pace * 3 * 0.8, `covered ${covered.toFixed(1)} at ${pace.toFixed(1)}`);
  });
}

test('Five Minutes Late: the tug passes at its pace, then brings the bus to the dock without a hop', async (t) => {
  const h = await fly(t, jobFiveMinutesLate, J13_LATE_TUNING, { beside: { x: 60, z: 200 } });
  h.run(1);
  const tug = h.find('jobPassingTug');
  const bus = h.find('jobBus');
  assert.ok(Math.abs(track(h, tug, 2) - J13_LATE_TUNING.tugCruiseWuS * 2) < 1.5);

  h.bus.emit('jobs13:fiveMinutesLate:hireTug', {});
  h.run(1);
  for (let s = 0; s < 20 && !h.state.world.bennyOwesFreeStop; s += 1) track(h, bus, 1);
  assert.equal(h.state.world.bennyOwesFreeStop, true, 'the forty make their shift');
});

test('Fare pool: the prepaid tug flies out to a failing hull and arrives', async (t) => {
  let arrived = 0;
  const h = await fly(t, farePoolPlant, FARE_POOL_TUNING, { stationId: FARE_POOL_TUNING.stationId, beside: { x: 190, z: -150 } });
  h.state.story = { ...h.state.story, flags: { ...h.state.story?.flags, plantsPl285Covered: true } };
  h.bus.emit('save:loaded', {});
  h.bus.on('plants:pl285:rescue', () => { arrived += 1; });
  h.pilot.hull = 1e5;
  h.run(1);
  const tug = h.find('plantsPl285Tug');
  assert.ok(tug, 'the pool sends its tug');
  track(h, tug, 2);
  for (let s = 0; s < 15 && !arrived; s += 1) h.run(1);
  assert.equal(arrived, 1, 'alongside, once');
});

test('A convoy nobody can see keeps its place in time, and is not moved twice when it returns', async (t) => {
  const h = await fly(t, pl49WeddingConvoy, PL49_TUNING);
  h.run(1.5);
  const ship = h.state.entityList.find((e) => e.type === 'ship' && e.id !== h.pilot.id);
  const speed = Math.hypot(ship.vel.x, ship.vel.z);
  const home = { ...h.pilot.pos };
  const move = (x, z) => { h.pilot.pos.x = x; h.pilot.pos.z = z; h.pilot.flags.noInterp = true; };
  move(home.x, home.z - 420);
  const start = { ...ship.pos };
  h.run(8);
  move(home.x, home.z);
  h.run(2);
  const covered = Math.hypot(ship.pos.x - start.x, ship.pos.z - start.z);
  assert.ok(Math.abs(covered - speed * 10) < speed, `covered ${covered.toFixed(1)}, expected about ${(speed * 10).toFixed(1)}`);
});
