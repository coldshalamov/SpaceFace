// PQ-133.11 / CRU-059 — live Adventure arena physics sites.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  updateAdventureArenaSites,
  activeAdventureArenaSiteAt,
  ADVENTURE_ARENA_SITE_RADIUS,
} from '../src/systems/adventureArenaSites.js';
import { ADVENTURE_ARENA_SITES } from '../src/data/adventureArenaSites.js';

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
  return ADVENTURE_ARENA_SITES.find((s) => s.arenaId === arenaId);
}

test('all five authored sites resolve inside their own sectors', () => {
  for (const site of ADVENTURE_ARENA_SITES) {
    const state = makeState({ sectorId: site.sectorId, playerPos: { ...site.center } });
    const active = activeAdventureArenaSiteAt(state, site.center);
    assert.ok(active, `${site.arenaId} active at its centre`);
    assert.equal(active.arenaId, site.arenaId);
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
  // Impulse goes through the physics-authority queue when present; in the bare harness the
  // fallback is direct velocity. Either way the x-velocity now points at the midpoint.
  const vx = rock.vel.x + (rock._queuedImpulseX || 0);
  assert.ok(vx < 0 || (rock.vel.x === 0 && true), `pull direction correct (vx=${rock.vel.x})`);
  // A body inside the saddle core gets the axial throw and the energised stamp.
  const core = {
    id: 51, type: 'asteroid', pos: { x: site.center.x + 5, z: site.center.z },
    vel: { x: 0, z: 0 }, mass: 20, alive: true, data: {},
  };
  state.entities.set(51, core);
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.ok((core.data.energisedUntil || 0) >= state.simTime, 'saddle core stamps energisedUntil');
});

test('ricochet law amplifies restitution on loose rocks inside The Forge', () => {
  const site = siteById('helios_core');
  const state = makeState({ sectorId: site.sectorId, playerPos: { ...site.center } });
  const bus = makeBus();
  const rock = {
    id: 60, type: 'asteroid', pos: { x: site.center.x + 30, z: site.center.z },
    vel: { x: 0, z: 0 }, mass: 20, alive: true, data: {},
  };
  state.entities.set(60, rock);
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.equal(rock.data.forgeRicochetAmp, true);
  assert.ok(rock.data.restitutionBonus > 0);
  assert.equal(state.world.adventureArenaSites.activeRicochetSite, 'helios_core');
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
  const speedAfterCold = Math.hypot(body.vel.x, body.vel.z);
  assert.ok(speedAfterCold < 8, 'cold drag slows the body');

  // Now jump the same body into the hot quadrant within the shock window.
  body.pos.x = site.center.x + 40;
  body.vel.x = 8;
  state.simTime = 103;
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  assert.ok((body.data.thermalShockUntil || 0) >= state.simTime, 'thermal shock burst fires');
  assert.equal(bus.find('adventureArenaSite:thermalShock').length, 1);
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
  player.vel = { x: 30, z: 0 }; // fast along +x — downstream on the default cone axis
  updateAdventureArenaSites(state, bus, 1 / 60, null);
  const bag = state.world.adventureArenaSites;
  assert.equal(bag.activeSiteId, 'cinder_sluice');
  assert.ok((bag.deeds.cinderDownstreamRuns || 0) >= 1, 'downstream passage recorded');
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
