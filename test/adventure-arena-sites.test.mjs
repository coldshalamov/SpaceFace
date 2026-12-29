// PQ-133.11 / CRU-059 — live Adventure arena physics sites.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  updateAdventureArenaSites,
  activeAdventureArenaSiteAt,
  ADVENTURE_ARENA_SITE_RADIUS,
} from '../src/systems/adventureArenaSites.js';
import { ADVENTURE_ARENA_SITES, ADVENTURE_ARENA_WORLD_SITES } from '../src/data/adventureArenaSites.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';

function makeBus() {
  const events = [];
  return {
    events,
    emit(name, payload) { events.push({ name, payload }); },
    on() { return () => {}; },
    find(name) { return events.filter((e) => e.name === name); },
  };
}

function makeState({ sectorId, playerPos, run = null, docked = false } = {}) {
  const entities = new Map();
  entities.set(1, {
    id: 1, type: 'ship', pos: playerPos, vel: { x: 0, z: 0 }, mass: 40,
    alive: true, data: {},
  });
  return {
    mode: 'flight',
    playerId: 1,
    simTime: 100,
    run,
    world: { currentSectorId: sectorId },
    ui: docked ? { docked: true } : {},
    entities,
    combat: { attachments: { byId: {} } },
  };
}

function siteById(arenaId) {
  return ADVENTURE_ARENA_WORLD_SITES.find((s) => s.arenaId === arenaId);
}

test('all five laws start at their real flight positions and stop outside their own 520 WU boundary', () => {
  // Independently pin the actual entity positions. Helios is the only zero-origin sector.
  const expected = {
    helios_core: { x: -480, z: 17104 },
    lagrange_crucible: { x: -500, z: 800 },
    cinder_sluice: { x: -10338, z: 6942 },
    cryo_drift: { x: -540, z: 15904 },
    storm_lattice: { x: 760, z: -620 },
  };
  assert.equal(ADVENTURE_ARENA_SITES.length, Object.keys(expected).length);
  for (const site of ADVENTURE_ARENA_SITES) {
    const center = expected[site.arenaId];
    const state = makeState({ sectorId: site.sectorId, playerPos: { ...center } });
    const active = activeAdventureArenaSiteAt(state, center);
    assert.equal(active?.arenaId, site.arenaId);
    assert.deepEqual(active.center, center);
    assert.equal(activeAdventureArenaSiteAt(state, { x: center.x + 520, z: center.z }), active);
    assert.equal(activeAdventureArenaSiteAt(state, { x: center.x + 521, z: center.z }), null);
    if (site.sectorId !== 'sector_helios_prime') {
      assert.equal(activeAdventureArenaSiteAt(state, site.center), null, 'raw chart fix cannot trigger a law');
    }
    const bus = makeBus();
    updateAdventureArenaSites(state, bus, 1 / 60, null);
    assert.equal(bus.find('adventureArenaSite:entered')[0].payload.siteId, site.siteId);
    state.entities.get(1).pos.x += 521;
    updateAdventureArenaSites(state, bus, 1 / 60, null);
    assert.equal(state.world.adventureArenaSites.activeSiteId, null);
    if (site.law === 'ricochet') assert.equal(state.world.adventureArenaSites.activeRicochetSite, null);
  }
});

test('no site resolves outside the radius or in the wrong sector', () => {
  const site = siteById('lagrange_crucible');
  const far = { x: site.center.x + ADVENTURE_ARENA_SITE_RADIUS + 50, z: site.center.z };
  const state = makeState({ sectorId: site.sectorId, playerPos: far });
  assert.equal(activeAdventureArenaSiteAt(state, far), null);
  const wrongSector = makeState({ sectorId: 'sector_ceres_belt', playerPos: { ...site.center } });
  assert.equal(activeAdventureArenaSiteAt(wrongSector, site.center), null);
});

test('entering a site records discovery once and speaks its law in plain words', () => {
  const site = siteById('lagrange_crucible');
  const state = makeState({ sectorId: site.sectorId, playerPos: { ...site.center } });
  const bus = makeBus();
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  const bag = state.world.adventureArenaSites;
  assert.equal(bag.activeSiteId, 'lagrange_crucible');
  assert.equal(bag.discovered.lagrange_crucible, true);
  const entered = bus.find('adventureArenaSite:entered');
  assert.equal(entered.length, 1);
  assert.equal(entered[0].payload.firstVisit, true);
  const toasts = bus.find('toast');
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].payload.text, /saddle pull/);
  // Second tick: no duplicate discovery, no duplicate toast.
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(bus.find('adventureArenaSite:entered').length, 1);
  assert.equal(bus.find('toast').length, 1);
});

test('swarm runs never activate sites', () => {
  const site = siteById('lagrange_crucible');
  const state = makeState({
    sectorId: site.sectorId,
    playerPos: { ...site.center },
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active' },
  });
  const bus = makeBus();
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(bus.events.length, 0);
  assert.equal(state.world.adventureArenaSites, undefined);
});

test('pull law shoves bodies toward the midpoint and energises the saddle core', () => {
  const site = siteById('lagrange_crucible');
  const state = makeState({ sectorId: site.sectorId, playerPos: { x: site.center.x + 300, z: site.center.z } });
  const bus = makeBus();
  // A loose body offset from the centre gets pulled inward.
  const rock = {
    id: 50, type: 'asteroid', pos: { x: site.center.x + 200, z: site.center.z },
    vel: { x: 0, z: 0 }, mass: 20, alive: true, data: {},
  };
  state.entities.set(50, rock);
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  const impulse = consumePhysicsCommand(rock).impulses[0];
  assert.ok(impulse.x < 0 && impulse.z === 0, 'saddle pulls the rock towards the range midpoint');
  // A body inside the saddle core gets the axial throw and the energised stamp.
  const core = {
    id: 51, type: 'asteroid', pos: { x: site.center.x + 5, z: site.center.z },
    vel: { x: 0, z: 0 }, mass: 20, alive: true, data: {},
  };
  state.entities.set(51, core);
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.ok((core.data.energisedUntil || 0) >= state.simTime, 'saddle core stamps energisedUntil');
});

test('Forge banking belongs to the site and leaves no lasting bonus on cargo', () => {
  const site = siteById('helios_core');
  const state = makeState({ sectorId: site.sectorId, playerPos: { ...site.center } });
  const bus = makeBus();
  const rock = {
    id: 60, type: 'asteroid', pos: { x: site.center.x + 30, z: site.center.z },
    vel: { x: 0, z: 0 }, mass: 20, alive: true, data: {},
  };
  state.entities.set(60, rock);
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.deepEqual(rock.data, {});
  assert.equal(state.world.adventureArenaSites.activeRicochetSite, 'helios_core');
  state.ui.docked = true;
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(state.world.adventureArenaSites.activeRicochetSite, null);
});

test('freeze_control locks the cold quadrant and thermal shock fires on a cold-to-hot crossing', () => {
  const site = siteById('cryo_drift');
  const state = makeState({ sectorId: site.sectorId, playerPos: { ...site.center } });
  const bus = makeBus();
  // simTime 100: phase = floor(100/16) % 2 = 0 → east of centre is hot, west is cold.
  const body = {
    id: 70, type: 'asteroid', pos: { x: site.center.x - 40, z: site.center.z },
    vel: { x: 8, z: 0 }, mass: 20, alive: true, data: {},
  };
  state.entities.set(70, body);
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.ok((body.data.cryoLockUntil || 0) >= state.simTime, 'cold quadrant stamps cryoLockUntil');
  assert.ok(body.data.cryoColdStampS != null, 'cold visit recorded');
  assert.equal(body.vel.x, 8, 'cold drag never edits the pose published by physics');
  const drag = consumePhysicsCommand(body).impulses[0];
  assert.ok(drag.x < 0 && drag.x > -8 * body.mass && drag.z === 0);

  // Now jump the same body into the hot quadrant within the shock window.
  body.pos.x = site.center.x + 40;
  body.vel.x = 8;
  state.simTime = 103;
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.ok((body.data.thermalShockUntil || 0) >= state.simTime, 'thermal shock burst fires');
  assert.equal(bus.find('adventureArenaSite:thermalShock').length, 1);
  assert.equal(consumePhysicsCommand(body).impulses[0].x, 30 * body.mass);
});

test('thermal shock can fire again once the 1 s cooldown elapses', () => {
  const site = siteById('cryo_drift');
  const state = makeState({ sectorId: site.sectorId, playerPos: { ...site.center } });
  const bus = makeBus();
  const body = {
    id: 71, type: 'asteroid', pos: { x: site.center.x - 40, z: site.center.z },
    vel: { x: 8, z: 0 }, mass: 20, alive: true, data: {},
  };
  state.entities.set(71, body);
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  body.pos.x = site.center.x + 40;
  state.simTime = 103;
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(bus.find('adventureArenaSite:thermalShock').length, 1, 'first shock fires');
  // Inside the cooldown the shock does not re-fire even with a fresh cold stamp.
  body.data.cryoColdStampS = state.simTime - 1;
  state.simTime = 103.5;
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(bus.find('adventureArenaSite:thermalShock').length, 1, 'cooldown suppresses re-trigger');
  // After the 1 s window elapses the crossing shocks again.
  body.data.cryoColdStampS = state.simTime - 1;
  state.simTime = 105;
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(bus.find('adventureArenaSite:thermalShock').length, 2, 'shock re-fires after cooldown');
});

test('conduct law arcs down Massline-cabled bodies on the 8 s pulse beat', () => {
  const site = siteById('storm_lattice');
  const state = makeState({ sectorId: site.sectorId, playerPos: { ...site.center } });
  const bus = makeBus();
  const ship = {
    id: 80, type: 'ship', pos: { x: site.center.x + 20, z: site.center.z },
    vel: { x: 0, z: 0 }, mass: 40, alive: true, data: {},
  };
  state.entities.set(80, ship);
  state.combat.attachments.byId = { att1: { ownerId: 1, targetId: 80 } };
  // simTime 100 → beat floor(100/8) = 12. First tick inside the radius fires the pulse once.
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  const firstBeatArcs = bus.find('adventureArenaSite:arc');
  assert.ok(firstBeatArcs.length >= 1, 'arc emitted on the beat');
  assert.ok(firstBeatArcs.some((e) => e.payload.entityId === 80), 'the cabled ship arcs');
  assert.ok((ship.data.empStaggerUntil || 0) >= state.simTime);
  // Same beat: no further arcs.
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(bus.find('adventureArenaSite:arc').length, firstBeatArcs.length);
  // An uncabled plain rock never arcs.
  const rock = {
    id: 81, type: 'asteroid', pos: { x: site.center.x + 10, z: site.center.z },
    vel: { x: 0, z: 0 }, mass: 20, alive: true, data: {},
  };
  state.entities.set(81, rock);
  state.simTime = 116; // next beat: floor(116/8) = 14 > 12
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(rock.data.empStaggerUntil, undefined);
});

test('cinder_sluice harmonizes by tracking passage deeds, never double-driving the current', () => {
  const site = siteById('cinder_sluice');
  const state = makeState({ sectorId: site.sectorId, playerPos: { ...site.center } });
  const bus = makeBus();
  const player = state.entities.get(1);
  // The slightly tilted current gives even a vertical crossing a downstream component.
  player.vel = { x: 0, z: -100 };
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  const bag = state.world.adventureArenaSites;
  assert.equal(bag.activeSiteId, 'cinder_sluice');
  assert.equal(bag.deeds.cinderDownstreamRuns, 1);
  player.vel = { x: 0, z: 100 };
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(bag.deeds.cinderUpstreamRuns, 1);
  player.vel = { x: 18, z: 98 }; // almost perpendicular to the cone
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.deepEqual(bag.deeds, { cinderDownstreamRuns: 1, cinderUpstreamRuns: 1 });
});

test('docked players discover but take no physics', () => {
  const site = siteById('lagrange_crucible');
  const state = makeState({ sectorId: site.sectorId, playerPos: { ...site.center }, docked: true });
  const bus = makeBus();
  const rock = {
    id: 90, type: 'asteroid', pos: { x: site.center.x + 150, z: site.center.z },
    vel: { x: 0, z: 0 }, mass: 20, alive: true, data: {},
  };
  state.entities.set(90, rock);
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(bus.find('adventureArenaSite:entered').length, 1, 'discovery still lands');
  assert.equal(rock.vel.x, 0, 'no forces while docked');
});

test('hazards use the live grid, include edge hits and exclude docked and fixed bodies', async () => {
  const { dynamicBodiesNear } = await import('../src/systems/environmentBodies.js');
  const { buildStepSpatialQuery } = await import('../src/core/spatialQuery.js');
  const entityList = [9, 7, 5, 3, 1, 6].map(id => ({ id, type: 'ship', alive: true, pos: { x: id, z: 0 } }));
  entityList[1].docked = true;
  entityList[2].physicsBody = { dynamic: false };
  entityList[3].alive = false;
  const state = { tick: 1, entityList, entities: new Map(entityList.map(body => [body.id, body])) };
  buildStepSpatialQuery(state);
  const center = { x: 0, z: 0 };
  const direct = dynamicBodiesNear({ entities: state.entities }, center, 6);
  assert.deepEqual(direct.map(body => body.id), [1, 6]);
  state.entities.forEach = () => assert.fail('scanned every entity despite an active spatial grid');
  assert.deepEqual(dynamicBodiesNear(state, center, 6), direct);
});
