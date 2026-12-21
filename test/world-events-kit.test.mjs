import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { createSimulation } from '../src/core/sim.js';
import { WORLD_EVENTS } from '../src/data/worldEvents.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { makeWorldEventKit, steerImpulse } from '../src/systems/worldEvents/kit.js';

const barge = WORLD_EVENTS.find(row => row.id === 'helios_candle_barge');
const origin = { x: 0, z: 0 };

function harness() {
  const state = {
    tick: 0, simTime: 1320, mode: 'flight', playerId: 1,
    entities: new Map(), entityList: [], world: { currentSectorId: barge.sectorId },
    combat: { attachments: { byId: {} } }, traffic: { freighters: [] }, story: { flags: {} },
  };
  const events = [];
  const bus = { emit(name, payload) { events.push({ name, payload }); } };
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const body = {
        data: {}, pos: { ...origin }, vel: { ...origin }, ...spec,
        id: spec.id ?? nextId++, alive: true,
      };
      state.entities.set(body.id, body);
      state.entityList.push(body);
      return body;
    },
  };
  helpers.spawnEntity({ id: state.playerId, type: 'ship', mass: 60 });
  const kit = makeWorldEventKit({ state, bus, helpers });
  kit.begin(barge.id, barge.id + ':2', barge.sectorId);
  kit.dt = 1 / 6;
  return { kit, state, events, helpers };
}

test('steering computes the mass-scaled impulse for one plant step, capped at the target', () => {
  const body = { mass: 10, vel: origin };
  assert.deepEqual(steerImpulse(body, 30, 0, 2, 1 / 6), { x: 100, z: 0 });
  assert.deepEqual(steerImpulse(body, 30, -4, 2, 1), { x: 300, z: -40 });
});

test('neutral hulls, cargo, wrecks and rain share 24 slots including residents', () => {
  const { kit, state } = harness();
  const lamp = { color: 0xF2E6C8, pattern: 'slow' };
  const ship = kit.ship('ship_atlas', 'faction_scn', origin, { scanLabel: 'CANDLE BARGE', lamp });
  assert.equal(ship.data.defId, 'ship_atlas');
  assert.equal(ship.data.ai, null);
  assert.equal(ship.team, 0);
  assert.equal(ship.data.scanLabel, 'CANDLE BARGE');
  assert.deepEqual(ship.data.worldEventLamp, lamp);
  const opts = { pos: origin, vel: origin, mass: 40, radius: 9 };
  const pod = kit.payload('world_event_casket', opts);
  assert.equal(pod.data.physicalCustodyOnly, true);
  assert.equal(pod.data.despawnAt, undefined);
  assert.deepEqual(pod.physicsBody, { dynamic: true, mass: 40 });
  const rock = kit.rock(opts);
  assert.equal(rock.mass, 324);
  assert.equal(rock.physicsBody.inertiaY, 10498);
  const wreck = kit.wreck(opts);
  assert.equal(wreck.data.tetherable, true);
  for (const body of [ship, pod, rock, wreck]) {
    assert.equal(body.data.worldEvent, kit.occKey);
    assert.equal(body.data.nonHostile, true);
    assert.equal(body.data.transientSector, true);
    assert.ok(body.pos !== origin && body.vel !== origin);
  }
  kit.wreck({ ...opts, resident: 'ceres_long_change' });
  for (let i = 5; i < 24; ++i) assert.ok(kit.rock(opts));
  assert.equal(kit.payload('overflow', opts), null);
  assert.equal(state.entityList.length, 25, '24 bodies plus the player');
});

test('all course corrections yield to the pilot’s Rope, but a physical push still lands', () => {
  const { kit, state } = harness();
  const body = kit.payload('world_event_sled', { pos: origin, mass: 3, radius: 9 });
  const leader = kit.ship('ship_atlas', 'faction_scn', { x: 30, z: 0 });
  const impulses = [];
  kit.impulse = (b, imp) => impulses.push({ id: b.id, ...imp });
  const courses = () => [
    kit.steer(body, 30, 0), kit.goTo(body, leader.pos, 12), kit.goTo(body, { x: 3, z: 4 }, 12),
    kit.hold(body, leader.pos, 6), kit.follow(body, leader, 20), kit.track(body, barge),
  ];
  const byId = state.combat.attachments.byId;
  byId.npc = { targetId: body.id, ownerId: leader.id };
  assert.ok(courses().every(Boolean));
  assert.equal(impulses.length, 6);
  assert.deepEqual(impulses.slice(0, 5).map(j => j.x), [30, 12, 0, 6, 22.5]);
  assert.ok(Math.abs(Math.hypot(impulses[5].x, impulses[5].z) - 36) < 1e-8);
  impulses.length = 0;
  byId.pilot = { targetId: String(body.id), ownerId: 1 };
  assert.equal(kit.roped(body.id), true);
  assert.ok(courses().every(result => result === false));
  assert.equal(impulses.length, 0);
  kit.push(body, 2, -3);
  assert.deepEqual(impulses, [{ id: body.id, x: 6, z: -9 }]);
});

test('near filters the unindexed roster by centre, and traffic can brake and resume', () => {
  const { kit, state, helpers } = harness();
  const rock = kit.rock({ radius: 10, pos: { x: 3, z: 4 } });
  const ship = helpers.spawnEntity({ type: 'ship', rot: 2, pos: { x: 6, z: 0 } });
  const dead = helpers.spawnEntity({ type: 'ship' });
  dead.alive = false;
  assert.equal(kit.dist(rock, kit.player()), 5);
  assert.deepEqual(kit.near(origin, 5).map(b => b.id), [1, rock.id]);
  assert.equal(kit.loose(rock), true);
  assert.equal(kit.loose({ ...rock, physicsBody: { dynamic: false } }), false);
  assert.equal(kit.loose({ ...rock, data: { isLandmarkRock: true } }), false);
  state.traffic.freighters.push({ id: ship.id }, { id: dead.id }, { id: 999 });
  assert.deepEqual(kit.traffic().map(b => b.id), [ship.id]);
  kit.giveWay(ship);
  assert.equal(ship.data.intent.brake, true);
  assert.equal(ship.data.intent.aimAngle, 2);
  assert.ok(kit.givenWay.has(ship.id));
  kit.retireAll();
  assert.equal(kit.givenWay.size, 0);
});

test('radio, station consequences, story flags and spilled cargo use their normal routes', () => {
  const { kit, events, state } = harness();
  kit.say(barge.sender, barge.announce);
  assert.deepEqual(events, [{ name: 'comms:popup', payload: {
    id: 'we:1', sender: barge.sender, text: barge.announce, category: 'traffic', ttl: 6,
  } }]);
  kit.sayOnce('hold', 'Traffic', 'Hold');
  kit.sayOnce('hold', 'Traffic', 'Hold');
  kit.begin('ceres_long_change', 'ceres_long_change:2', 'sector_ceres_belt');
  kit.sayOnce('hold', 'Traffic', 'Hold');
  assert.deepEqual(events.map(e => e.payload.id), ['we:1', 'we:2', 'we:3']);
  kit.shop('boom', 'station_ceres', 'cmdty_ore_iron', 300);
  assert.deepEqual(events.at(-1), { name: 'mission:forceEvent', payload: {
    type: 'boom', stationId: 'station_ceres', commodityId: 'cmdty_ore_iron',
    duration: 300, cause: 'world_event:ceres_long_change',
  } });
  kit.bump('loads');
  kit.bump('loads', 2);
  assert.equal(state.story.flags.we_loads, 3);
  const spill = kit.spill('cmdty_ore_iron', 3, kit.at(origin), origin, 'Mill');
  kit.retireAll();
  assert.ok(spill.alive && spill.flags.persistent);
  assert.equal(spill.data.amount, 3);
  assert.equal(spill.data.commodityId, 'cmdty_ore_iron');
});

test('the window retires owned bodies, the sector retires residents and scratch', () => {
  const { kit } = harness();
  const event = 'ceres_long_change';
  const memory = kit.scratch(event);
  const resident = kit.wreck({ pos: origin, radius: 16, mass: 120, resident: event });
  const ship = kit.ship('ship_atlas', 'faction_scn', origin);
  const pod = kit.payload('world_event_casket', { pos: origin });
  kit.retireAll();
  assert.equal(kit.owned.size, 0);
  assert.ok(!ship.alive && !pod.alive);
  assert.ok(resident.alive && kit.residentsOf(event)[0] === resident);
  assert.equal(resident.data.worldEvent, 'resident:ceres_long_change');
  assert.ok(kit.scratch(event) === memory);
  kit.retireResidents();
  assert.ok(!resident.alive && kit.scratch(event) !== memory);
  assert.equal(kit.residents.size, 0);
});

test('a resident keeps its sector lifetime when core recycles a destroyed event id', () => {
  const sim = createSimulation({ seed: 619, bus: createBus(), systems: [] });
  try {
    const kit = makeWorldEventKit(sim);
    kit.begin('ceres_rock_rain', 'ceres_rock_rain:2', 'sector_ceres_belt');
    const rock = kit.rock({ pos: origin, radius: 10 });
    sim.helpers.removeEntity(rock.id, { immediate: true });
    const watch = kit.ship('ship_pelican', 'faction_scn', origin, { resident: 'ceres_long_change' });
    assert.equal(watch.id, rock.id);
    kit.retireAll();
    assert.ok(kit.residentsOf('ceres_long_change')[0] === watch);
    kit.retireResidents();
    assert.equal(sim.state.entities.has(watch.id), false);
  } finally { sim.dispose(); }
});

test('orphan sweep handles list compaction, kept rocks and reused ids', () => {
  const sim = createSimulation({ seed: 619, bus: createBus(), systems: [] });
  try {
    const kit = makeWorldEventKit(sim);
    kit.begin(barge.id, barge.id + ':2', barge.sectorId);
    const old = kit.ship('ship_atlas', 'faction_scn', origin);
    sim.helpers.removeEntity(old.id, { immediate: true });
    const replacement = sim.spawn(makeShipEntitySpec('ship_pelican'));
    assert.equal(replacement.id, old.id);
    const kept = kit.rock({ pos: origin, radius: 10 });
    kit.disown(kept.id);
    kit.retireAll();
    const orphan = kit.ship('ship_atlas', 'faction_scn', origin);
    const watch = kit.ship('ship_pelican', 'faction_scn', origin, { resident: 'ceres_long_change' });
    const loaded = makeWorldEventKit(sim);
    loaded.begin(barge.id, barge.id + ':2', barge.sectorId);
    const live = loaded.rock({ pos: origin, radius: 12 });
    loaded.sweepOrphans();
    assert.ok(!orphan.alive && !watch.alive);
    assert.ok(live.alive && replacement.alive && kept.alive);
  } finally { sim.dispose(); }
});

test('Rapier steers a Pelican, payload and rain rock through the same physics queue', async () => {
  const sim = createSimulation({ seed: 619, bus: createBus(), systems: [physics] });
  sim.state.mode = 'flight';
  sim.state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const ps = sim.registry.get('physics');
  try {
    assert.equal(await ps.prepareBackend(sim.state), true);
    const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 1 }));
    sim.state.playerId = player.id;
    const kit = makeWorldEventKit({ state: sim.state, bus: sim.bus, helpers: sim.helpers });
    kit.begin(barge.id, barge.id + ':2', barge.sectorId);
    kit.dt = 1 / 60;
    const offset = z => ({ x: player.pos.x + 200, z: player.pos.z + z });
    const bodies = [
      kit.ship('ship_pelican', 'faction_scn', offset(-120)),
      kit.payload('world_event_casket', { mass: 40, radius: 9, pos: offset(0) }),
      kit.rock({ radius: 10, pos: offset(120) }),
    ];
    assert.equal(bodies[0].data.ai, null);
    for (let i = 0; i < 180; i++) {
      for (const body of bodies) kit.steer(body, 30, 0, 2);
      sim.step();
    }
    for (const body of bodies) {
      assert.ok(Math.abs(body.vel.x - 30) < 3, `${body.type} vx=${body.vel.x}`);
      assert.ok(Math.abs(body.vel.z) < 3, `${body.type} vz=${body.vel.z}`);
    }
  } finally {
    ps._disableSg02DynamicAuthority();
    sim.dispose();
  }
});
