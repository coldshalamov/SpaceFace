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
import { pl21Lamplighter, PL21_TUNING } from '../src/systems/plants/pl21Lamplighter.js';
import { pl31DrillFormation, PL31_TUNING } from '../src/systems/plants/pl31DrillFormation.js';
import { pl33FuneralTow, PL33_TUNING } from '../src/systems/plants/pl33FuneralTow.js';
import { pl45LooseWasps, PL45_TUNING } from '../src/systems/plants/pl45LooseWasps.js';
import { pl49WeddingConvoy, PL49_TUNING } from '../src/systems/plants/pl49WeddingConvoy.js';
import { pl50LostDrone } from '../src/systems/plants/pl50LostDrone.js';
import { tumblerVaultHeistPlant, TUMBLER_VAULT_TUNING } from '../src/systems/plants/tumblerVaultHeist.js';
import { jobFiveMinutesLate, J13_LATE_TUNING } from '../src/systems/plants/jobFiveMinutesLate.js';
import { farePoolPlant, FARE_POOL_TUNING } from '../src/systems/plants/farePool.js';
import { createPl359EscortsGift, ESCORT_TUNING } from '../src/systems/plants/pl359EscortsGift.js';
import { pl200TwoTaps, TWO_TAPS_TUNING } from '../src/systems/plants/pl200TwoTaps.js';
import { pl233TheFreshMark, FRESH_MARK_TUNING } from '../src/systems/plants/pl233TheFreshMark.js';
import { twoRopesPlant, TWO_ROPES_TUNING } from '../src/systems/plants/twoRopes.js';
import { ships } from '../src/systems/ships.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';

const TICK = 1 / 60;

async function fly(t, plant, tuning, { stationId = null, beside = { x: 90, z: 60 }, systems = [], simTime = 100 } = {}) {
  const sectorId = tuning.sector || tuning.sectorId;
  const sector = SECTORS.find((s) => s.id === sectorId);
  const plants = bindPlants([plant]);
  const sim = createSimulation({ seed: 4242, systems: [flightV3, physics, ...systems, plants] });
  t.after(() => {
    sim.registry.get('plants')?.destroy(); // the simulation runs its own copy of a system
    sim.registry.get('physics')._disableSg02DynamicAuthority?.();
    sim.dispose();
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = sectorId;
  state.simTime = simTime;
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
  const find = (mark) => state.entityList.find((e) => e.alive !== false && (typeof mark === 'function' ? mark(e) : e.data?.[mark]));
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

async function escort(t, before = () => {}) {
  const site = { sector: 'sector_helios_prime', anchor: { x: 3000, z: 0 } };
  const h = await fly(t, createPl359EscortsGift(), site, { beside: { x: 0, z: 0 }, systems: [ships] });
  h.state.story = { ...h.state.story, flags: {} };
  h.beats = [];
  h.bus.on('plants:pl359:escort', (p) => h.beats.push(p.why || p.kind));
  h.sim.spawn({ type: 'ship', team: 2, radius: 9, mass: 60, hull: 1e6, hullMax: 1e6,
    pos: { x: 3000, z: 1500 }, data: { ai: { hostile: true } } });
  h.sim.spawn({ type: 'station', radius: 32, mass: 1e6, collides: true, pos: { x: 3300, z: 0 }, data: { isGate: true } });
  h.sim.spawn({ type: 'station', radius: 32, mass: 1e6, collides: true, pos: { x: 1800, z: 0 }, data: { isGate: true } });
  before(h.state);
  h.bus.emit('sector:enter', { sectorId: site.sector });
  h.hulls = () => h.state.entityList.filter((e) => e.alive !== false && e.data?.plants?.pl359);
  // Hold the pilot where the test wants him.
  h.stand = (x, z) => { h.pilot.pos.x = x; h.pilot.pos.z = z; h.pilot.vel.x = 0; h.pilot.vel.z = 0; h.pilot.flags.noInterp = true; };
  return h;
}

test('Escort: the convoy waits to be joined, walks slowly to a far gate and leaves a real part behind', async (t) => {
  const h = await escort(t);
  h.run(5, () => h.stand(3000, 0));
  assert.equal(h.hulls().length, 2, 'five seconds in, both hulls are still there to be met');
  assert.deepEqual(h.beats, ['convoy_formed']);
  const [leader] = h.hulls();
  const held = h.state.player.moduleInventory.length;
  const from = leader.pos.x;
  h.run(3, () => h.stand(leader.pos.x + 120, leader.pos.z + 60));
  assert.ok(Math.abs(from - leader.pos.x - ESCORT_TUNING.walkSpeedWu * 3) < 25, 'a slow walk away from the near gate');
  assert.ok(h.beats.includes('joined'));
  h.run(20, () => { if (h.hulls().length) h.stand(leader.pos.x + 120, leader.pos.z + 60); });
  assert.equal(h.beats.at(-1), 'arrived');
  assert.equal(h.hulls().length, 0);
  const inventory = h.state.player.moduleInventory;
  assert.equal(inventory.length, held + 1);
  assert.equal(inventory.at(-1).defId, ESCORT_TUNING.giftDefId);
});

test('Escort: a convoy nobody joins goes on to the gate without a gift or a grudge', async (t) => {
  const h = await escort(t);
  const [leader] = h.hulls();
  h.run(26, () => h.stand(leader.pos.x + 60, leader.pos.z + 240));
  assert.equal(h.beats.at(-1), 'arrived_alone');
  assert.ok(!h.beats.includes('gift') && !h.beats.includes('remembered'));
  assert.equal(h.hulls().length, 0);
});

test('Escort: New Game and Continue arrive behind the loading screen, and the convoy forms once they fly', async (t) => {
  const h = await escort(t, (state) => { state.mode = 'loading'; });
  h.run(1);
  assert.equal(h.hulls().length, 0, 'not while the screen is up');
  h.state.mode = 'flight';
  h.run(1);
  assert.equal(h.hulls().length, 2);
  h.run(10, () => h.stand(3000, 0));
  assert.equal(h.beats.filter((b) => b === 'convoy_formed').length, 1, 'one convoy per arrival');
});

test('Escort: a new pilot flies his first job before a convoy asks', async (t) => {
  const h = await escort(t, (state) => { state.onboarding = { active: true, finished: false, beatDoneAt: {} }; });
  h.run(2);
  assert.equal(h.hulls().length, 0);
  h.state.onboarding = { active: false, finished: true, beatDoneAt: {} };
  h.run(1);
  assert.equal(h.hulls().length, 2);
});

test('Escort: the convoy forms beside whatever stands in its place, not inside it', async (t) => {
  const h = await escort(t, (state) => {
    const pilot = state.entities.get(state.playerId);
    const bearing = Math.PI + ESCORT_TUNING.startBearing; // the far gate is due west
    state.entityList.find((e) => e.data?.isGate && e.pos.x === 3300).pos = {
      x: pilot.pos.x + Math.cos(bearing) * ESCORT_TUNING.startWu, z: pilot.pos.z + Math.sin(bearing) * ESCORT_TUNING.startWu,
    };
  });
  const [leader] = h.hulls();
  const block = h.state.entityList.find((e) => e.data?.isGate && e.pos.x !== 1800);
  assert.ok(Math.hypot(leader.pos.x - block.pos.x, leader.pos.z - block.pos.z) > ESCORT_TUNING.trailWu);
});

test('Escort: a convoy ship the pilot throws flies the throw out, then goes on to the gate', async (t) => {
  const h = await escort(t);
  const [leader] = h.hulls();
  h.run(1, () => h.stand(3000, 0));
  stampPlayerThrow(h.state, leader);
  queuePhysicsImpulse(leader, { x: 0, y: 0, z: -150 }, { source: 'test:throw', launch: true });
  h.run(1);
  assert.ok(leader.vel.z < -50, `still flying it out: ${leader.vel.z.toFixed(1)}`);
  h.run(12, () => h.stand(leader.pos.x + 120, leader.pos.z + 60));
  assert.ok(leader.vel.x < -30, 'and back on its way west');
});

for (const [plant, tuning, walker, prop] of [
  [pl200TwoTaps, TWO_TAPS_TUNING, 'plantsPl200Moreau', 'plantsPl200Joint'],
  [pl233TheFreshMark, FRESH_MARK_TUNING, 'plantsPl233Knocker', 'plantsPl233Hull'],
]) {
  test(`${plant.name}: the walker flies to each stop, halts beside it and shoves nothing`, async (t) => {
    const h = await fly(t, plant, tuning, { stationId: tuning.stationId, simTime: 185 });
    h.run(1);
    const body = h.find(walker);
    const props = h.state.entityList.filter((e) => e.data?.[prop]);
    const laid = props.map((e) => ({ x: e.pos.x, z: e.pos.z }));
    assert.ok(track(h, body, 20) > 150, 'it works its way along the street');
    props.forEach((e, i) => assert.ok(Math.hypot(e.pos.x - laid[i].x, e.pos.z - laid[i].z) < 0.5, 'the street stays put'));
  });
}

test('Two Ropes: the catch comes up to the winch on two lines and hangs there', async (t) => {
  const h = await fly(t, twoRopesPlant, TWO_ROPES_TUNING, { stationId: TWO_ROPES_TUNING.stationId });
  const kinds = [];
  h.bus.on('plants:twoRopes', (p) => kinds.push(p.kind));
  h.run(TWO_ROPES_TUNING.groanPeriodS + 2);
  const prop = (kind) => h.state.entityList.find((e) => e.data?.storyPropKind === kind);
  const load = prop('colm_catch');
  const winch = prop('colm_winch');
  h.pilot.pos.x = load.pos.x + 20;
  h.pilot.pos.z = load.pos.z + 20;
  h.bus.emit('massline:throw', { pos: { ...h.pilot.pos } });
  h.run(20);
  assert.ok(kinds.includes('wellPull'), `the haul lands: ${kinds}`);
  h.run(5);
  assert.ok(Math.hypot(load.vel.x, load.vel.z) < 1, 'it hangs still');
  assert.ok(Math.hypot(load.pos.x - winch.pos.x, load.pos.z - winch.pos.z) < 40, 'at the winch');
});

for (const [plant, tuning, mark, comesBack] of [
  [pl45LooseWasps, PL45_TUNING, 'pl45Wasp'],
  [pl49WeddingConvoy, PL49_TUNING, 'pl49WeddingShip'],
  [pl21Lamplighter, { ...PL21_TUNING, sectorId: 'sector_helios_prime' }, 'pl21Lamplighter', true],
  [pl31DrillFormation, PL31_TUNING, 'pl31DrillShip', true],
  [pl50LostDrone, { sectorId: pl50LostDrone.place.sector, anchor: pl50LostDrone.place }, (e) => e.data?.plants?.pl50?.role === 'drone', true],
  [tumblerVaultHeistPlant, { ...TUMBLER_VAULT_TUNING, sectorId: TUMBLER_VAULT_TUNING.sector }, 'tumblerVaultSentry', true],
]) {
  test(`${plant.name}: a ship the pilot throws keeps the throw, then takes up its course again`, async (t) => {
    const h = await fly(t, plant, tuning, { beside: comesBack ? { x: -200, z: 0 } : { x: -300, z: 0 } });
    h.run(1.5);
    const ship = h.find(mark);
    const pace = Math.hypot(ship.vel.x, ship.vel.z);
    stampPlayerThrow(h.state, ship);
    queuePhysicsImpulse(ship, { x: 0, y: 0, z: -150 }, { source: 'test:throw', launch: true });
    h.run(1);
    assert.ok(ship.vel.z < -75, `a second after the throw it still flies: ${ship.vel.z.toFixed(1)}`);
    if (comesBack) {
      // These ships have somewhere to be: each heads back, and none faster than a ship would.
      let far = Infinity;
      h.run(12, () => {
        far = Math.min(far, ship.pos.z);
        assert.ok(Math.hypot(ship.vel.x, ship.vel.z) < 200, 'no slingshot home');
      });
      assert.ok(ship.pos.z > far + 40, `heading back: ${far.toFixed(0)} to ${ship.pos.z.toFixed(0)}`);
      return;
    }
    h.run(5);
    assert.ok(Math.abs(Math.hypot(ship.vel.x, ship.vel.z) - pace) < 2, 'back on its own way');
  });
}
