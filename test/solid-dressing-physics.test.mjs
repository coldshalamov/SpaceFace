import test from 'node:test';
import assert from 'node:assert/strict';

import { core } from '../src/core/coreSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { Masks } from '../src/core/entity.js';
import { physics, snapshotNativePhysicsImpact } from '../src/core/physics.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { measuredSkinAllowedFor } from '../src/data/collisionProxyManifests.js';
import { modelTruthRow } from '../src/data/modelTruth.js';
import { RESIDENCY_TIER } from '../src/data/sectorCoordinates.js';
import { WORLD_ONE_OFFS } from '../src/data/worldOneOffs.js';
import { world } from '../src/systems/world.js';
import { dropDressingRow, getDressingRow, insertDressingRow, markDressingRowPoseDirty } from '../src/world/dressingTable.js';
import {
  dressingStaticLayerFor,
  dressingStaticVersion,
  solidDressingPlanFor,
  stampSolidDressing,
} from '../src/world/solidDressing.js';

function bootCore(seed) {
  const state = createGameState(seed);
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers });
  return {
    state,
    bus,
    helpers,
    cleanup() {
      core.destroy();
      bus.clear();
    },
  };
}

test('solid dressing plans follow the census silhouette and the craft-scale floor', () => {
  const hulk = solidDressingPlanFor('place_dead_hulk', { radius: 42 });
  assert.ok(hulk, 'dead hulk is solid');
  assert.equal(hulk.collisionProxy, 'skin:place_dead_hulk');
  // Census truth: silhouette 27.78 WU at reference radius 42 — the dressing radius matches
  // the reference, so the drawn silhouette and the collider silhouette agree exactly.
  assert.ok(Math.abs(hulk.silhouetteWu - 27.783053) < 1e-3, `hulk silhouette ${hulk.silhouetteWu}`);
  assert.ok(Math.abs(hulk.radius - 42) < 1e-6);
  assert.ok(Math.abs(hulk.drawScale - 1) < 1e-6);

  // A nav buoy draws well under the craft-scale floor: colliding it would be an invisible
  // wall around a light pin.
  assert.equal(solidDressingPlanFor('place_nav_buoy', { radius: 12 }), null);
  // Unknown or unmeasured places stay ghosts.
  assert.equal(solidDressingPlanFor('place_not_a_real_place', { radius: 30 }), null);
  assert.equal(solidDressingPlanFor(null, { radius: 30 }), null);
});

test('target-pinned POI draws re-derive the body radius so the skin scale equals the draw scale', () => {
  const row = modelTruthRow('place_quiessence_freighter_a');
  const target = 21;
  const extent = Math.max(...row.bounds.size);
  const plan = solidDressingPlanFor('place_quiessence_freighter_a', {
    radius: 21,
    placeTargetRadius: target,
  });
  assert.ok(plan, 'memorial hull is solid');
  // The renderer fits the longest bounds axis to 2 x placeTargetRadius. The plan
  // uses that same envelope so the skin meets the mesh, not the empty span
  // beside a short axis.
  const reference = row.gameplay.entityRadius;
  assert.ok(Math.abs(plan.radius - reference * ((target * 2) / extent)) < 1e-6);
  assert.ok(Math.abs(plan.silhouetteWu - row.shell.silhouetteRadius * ((target * 2) / extent)) < 1e-6);
});

test('only an opted-in solid landmark screens sensors, down to its measured keel', () => {
  const id = 'place_aftermath_wreck_ore_freighter_stern';
  const plain = { placeId: id }, cover = { placeId: id }, buoy = { placeId: 'place_nav_buoy' };
  assert.ok(stampSolidDressing(plain, { placeTargetRadius: 58 }));
  assert.equal(plain.sensorBlocking, undefined);
  assert.equal(plain.sensorHalfHeight, undefined);
  const plan = stampSolidDressing(cover, { placeTargetRadius: 58, sensorBlocking: true });
  assert.ok(plan && cover.sensorBlocking);
  const { min, max } = modelTruthRow(id).bounds;
  assert.equal(cover.sensorHalfHeight, Math.max(-min[1], max[1]) * plan.drawScale);
  assert.ok(cover.sensorHalfHeight > 20 && cover.sensorHalfHeight < 30, 'a 40 m dive clears the broad stern');
  assert.equal(stampSolidDressing(buoy, { radius: 12, sensorBlocking: true }), null);
  assert.equal(buoy.sensorBlocking, undefined);
  assert.equal(buoy.sensorHalfHeight, undefined);
});

test('a screened wreck holds the same heading and depth on approach from a neighbouring sector', () => {
  const t = bootCore(7021);
  try {
    const owner = Object.assign(Object.create(world), { state: t.state, helpers: t.helpers });
    const poi = { id: 'poi_cover', type: 'wreck', name: 'Wreck', pos: { x: 20, z: -60 },
      landmark: true, sensorBlocking: true, rot: -0.41, placeTargetRadius: 58,
      landmarkGlb: 'place_aftermath_wreck_ore_freighter_stern' };
    const sector = { id: 'sector_pallas_drift', pois: [poi] }, active = { pois: [] };
    owner._spawnPOIs(sector, active, {}, () => .5, RESIDENCY_TIER.REDUCED);
    const row = getDressingRow(t.state, active.pois[0].id);
    assert.equal(row.rot, poi.rot);
    const depth = row.data.sensorHalfHeight;
    assert.ok(depth > 20 && depth < 30);
    owner._promotePoiRowsToLive(sector, active);
    const live = t.state.entities.get(active.pois[0].id);
    assert.ok(live.collides && live.data.sensorBlocking);
    assert.equal(live.rot, poi.rot);
    assert.equal(live.data.sensorHalfHeight, depth);
  } finally { t.cleanup(); }
});

test('dressing rows carry solidity only when the spec opts in', () => {
  const t = bootCore(7010);
  try {
    const ghost = insertDressingRow(t.state, { pos: { x: 0, z: 0 }, radius: 42, data: { placeId: 'place_dead_hulk' } });
    assert.equal(ghost.collides, false, 'default row stays a ghost');
    assert.equal(ghost.collisionMask, undefined, 'ghost rows author no mask');

    const data = { placeId: 'place_dead_hulk' };
    const plan = stampSolidDressing(data, { radius: 42 });
    assert.ok(plan);
    const solid = insertDressingRow(t.state, {
      pos: { x: 100, z: 0 },
      radius: 42,
      collides: true,
      physicsBody: { dynamic: false, material: 'prop' },
      data,
    });
    assert.equal(solid.collides, true);
    assert.equal(solid.collisionMask, Masks.STATION);
    assert.deepEqual(solid.physicsBody, { dynamic: false, material: 'prop' });
    assert.equal(solid.data.collisionProxy, 'skin:place_dead_hulk');
    assert.ok(getDressingRow(t.state, solid.id) === solid, 'rows resolve by id for receipts');
  } finally {
    t.cleanup();
  }
});

test('measured skins admit presentation fx only through an explicit skin proxy declaration', () => {
  const solidRow = {
    type: 'fx',
    collides: true,
    physicsBody: { dynamic: false, material: 'prop' },
    data: { placeId: 'place_dead_hulk', collisionProxy: 'skin:place_dead_hulk' },
  };
  assert.equal(measuredSkinAllowedFor(solidRow), true);

  const ghostRow = {
    type: 'fx',
    collides: true,
    physicsBody: { dynamic: false, material: 'prop' },
    data: { placeId: 'place_dead_hulk' },
  };
  assert.equal(measuredSkinAllowedFor(ghostRow), false, 'undeclared fx stay ghosts');

  const ghostMarker = { type: 'fx', collides: false, data: {} };
  assert.equal(measuredSkinAllowedFor(ghostMarker), false);
});

test('dressing layers retain separate static rosters and invalidate each owner on its own version', () => {
  const state = createGameState(7010);
  const solid = insertDressingRow(state, { collides: true, physicsBody: { dynamic: false } });
  const nativeStatic = { id: 1001 };
  const projectileStatic = { id: 1002 };
  const nativeStatics = [nativeStatic];
  const projectileStatics = [projectileStatic];

  const nativeLayer = dressingStaticLayerFor(state, nativeStatics, 1);
  const projectileLayer = dressingStaticLayerFor(state, projectileStatics, 1);
  assert.deepEqual(nativeLayer.statics, [nativeStatic, solid]);
  assert.deepEqual(projectileLayer.statics, [projectileStatic, solid]);
  assert.equal(nativeLayer.staticVersion, dressingStaticVersion(state, 1));
  assert.equal(projectileLayer.staticVersion, dressingStaticVersion(state, 1));

  const extraProjectileStatic = { id: 1003 };
  projectileStatics.push(extraProjectileStatic);
  const updatedProjectile = dressingStaticLayerFor(state, projectileStatics, 2);
  assert.deepEqual(updatedProjectile.statics, [projectileStatic, extraProjectileStatic, solid]);
  assert.equal(updatedProjectile.staticVersion, dressingStaticVersion(state, 2));
  assert.equal(dressingStaticLayerFor(state, nativeStatics, 1), nativeLayer);
  assert.equal(dressingStaticLayerFor(state, projectileStatics, 2), updatedProjectile);

  const secondSolid = insertDressingRow(state, { collides: true, physicsBody: { dynamic: false } });
  const updatedNative = dressingStaticLayerFor(state, nativeStatics, 1);
  const refreshedProjectile = dressingStaticLayerFor(state, projectileStatics, 2);
  assert.deepEqual(updatedNative.statics, [nativeStatic, solid, secondSolid]);
  assert.deepEqual(refreshedProjectile.statics, [projectileStatic, extraProjectileStatic, solid, secondSolid]);
  assert.notEqual(updatedNative.staticVersion, nativeLayer.staticVersion);
  assert.notEqual(refreshedProjectile.staticVersion, updatedProjectile.staticVersion);
  assert.equal(dressingStaticLayerFor(state), dressingStaticLayerFor(state));
});

test('Helios ghost spin updates presentation without rescanning fixed native bodies', async () => {
  const state = createGameState(4242);
  const active = state.world.activeSector = { worldOneOffSpins: [], pois: [], dressing: [] };
  const source = WORLD_ONE_OFFS.find(row => row.id === 'oneoff_the_settling');
  const host = Object.assign(Object.create(world), { state, helpers: {} });
  const ghost = host._spawnPlaceProp(active, { id: source.sectorId }, source.placeId, { x: 100, z: 100 }, {
    paletteClass: 'standard', rot: source.rot, radius: source.radius, worldOneOff: true,
  });
  assert.equal(ghost.collides, false);
  host._trackOneOffSpin(active, ghost.id, source.spin);

  const fixed = Array.from({ length: 24 }, (_, i) => ({
    id: 200 + i, type: 'station', alive: true, collides: true, radius: 6, mass: 24,
    pos: { x: i * 100, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, data: {},
    physicsBody: { schemaVersion: 1, radius: 6, mass: 24, inertiaY: 48, dynamic: false, ccd: false, revision: 0 },
  }));
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const initial = dressingStaticLayerFor(state, fixed, 1);
    owner.syncFromEntityLayers(initial.statics, [], initial.staticVersion, null, { budgetMints: false });
    assert.equal(owner.records.size, fixed.length);
    let reconciliations = 0;
    const reuse = owner._reuseUnchangedStaticRecord.bind(owner);
    owner._reuseUnchangedStaticRecord = (...args) => {
      reconciliations++;
      return reuse(...args);
    };
    const visualVersion = state.world.dressing.version;
    for (let step = 0; step < 8; step++) {
      host._tickWorldOneOffSpin(1 / 60, state);
      const layer = dressingStaticLayerFor(state, fixed, 1);
      owner.syncFromEntityLayers(layer.statics, [], layer.staticVersion);
    }
    assert.equal(reconciliations, 0, 'eight ghost pose writes need no fixed-body reconciliation');
    assert.equal(dressingStaticLayerFor(state, fixed, 1), initial);
    assert.equal(state.world.dressing.version, visualVersion + 8);
    assert.ok(ghost.rot > source.rot);
    assert.ok(state.world.dressing.dirtyPoseIds.has(ghost.id));
  } finally {
    owner.dispose();
  }
});

test('dressing physics revisions follow loaded solids and same-life collision transitions', () => {
  const state = createGameState(7010);
  const oldSolid = insertDressingRow(state, { collides: true, physicsBody: { dynamic: false } });
  const ghost = insertDressingRow(state);
  // Restore a table carrying the original rows and visual version but no retained physics state.
  state.world.dressing = { ...state.world.dressing, byId: null };
  const initial = dressingStaticLayerFor(state);
  assert.deepEqual(initial.statics, [oldSolid]);

  ghost.collides = true;
  ghost.physicsBody = { dynamic: false };
  markDressingRowPoseDirty(state, ghost.id);
  const admitted = dressingStaticLayerFor(state);
  assert.ok(admitted.staticVersion > initial.staticVersion);
  assert.deepEqual(admitted.statics, [oldSolid, ghost]);

  ghost.pos.x = 20;
  ghost.rot = 0.5;
  markDressingRowPoseDirty(state, ghost.id);
  const moved = dressingStaticLayerFor(state);
  assert.ok(moved.staticVersion > admitted.staticVersion);
  assert.equal(moved.statics[1].pos.x, 20);
  assert.equal(moved.statics[1].rot, 0.5);

  ghost.collides = false;
  markDressingRowPoseDirty(state, ghost.id);
  const withdrawn = dressingStaticLayerFor(state);
  assert.ok(withdrawn.staticVersion > moved.staticVersion);
  assert.deepEqual(withdrawn.statics, [oldSolid]);
  assert.equal(dropDressingRow(state, ghost.id), true);
  assert.equal(dressingStaticLayerFor(state), withdrawn);
  assert.equal(dropDressingRow(state, oldSolid.id), true);
  const removed = dressingStaticLayerFor(state);
  assert.ok(removed.staticVersion > withdrawn.staticVersion);
  assert.deepEqual(removed.statics, []);
});

test('solid dressing rows join the SG-02 static layer as fixed measured-skin bodies', async () => {
  const t = bootCore(7011);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const data = { placeId: 'place_conveyor_barge' };
    stampSolidDressing(data, { radius: 48 });
    const barge = insertDressingRow(t.state, {
      pos: { x: 0, z: 0 },
      rot: 0.4,
      radius: 48,
      collides: true,
      physicsBody: { dynamic: false, material: 'prop' },
      data,
    });
    const layer = dressingStaticLayerFor(t.state, [], 0);
    assert.equal(layer.statics.includes(barge), true, 'row rides the static layer');
    assert.equal(layer.staticVersion, dressingStaticVersion(t.state, 0));

    owner.syncFromEntityLayers(layer.statics, [], layer.staticVersion, null);
    const rec = owner.records.get(barge.id);
    assert.ok(rec, 'owner built a record for the row');
    assert.equal(rec.spec.dynamic, false, 'dressing solid is a fixed body');
    assert.ok(rec.proxyId && rec.proxyId.startsWith('skin:place_conveyor_barge'), `proxy ${rec.proxyId}`);
    assert.ok(rec.colliders.length >= 1, 'measured compound colliders exist');

    // Collider == drawn model: the hull surface sits at the measured silhouette, so a point
    // at the row center is inside the body and open space 200 WU out is not.
    const inside = rec.colliders.some((c) => c.projectPoint({ x: 0, y: 0, z: 0 }, true).isInside === true);
    const outside = rec.colliders.some((c) => c.projectPoint({ x: 200, y: 0, z: 0 }, true).isInside === true);
    assert.equal(inside, true, 'row center is solid');
    assert.equal(outside, false, 'open space is not solid');

    // The presentation-only insertion leaves the existing collider layer current.
    insertDressingRow(t.state, { pos: { x: 500, z: 500 }, radius: 12, data: {} });
    const next = dressingStaticLayerFor(t.state, [], 0);
    assert.equal(next.staticVersion, layer.staticVersion, 'ghost insertion leaves the physical version current');
    assert.equal(next.statics.length, layer.statics.length, 'ghost rows never ride the layer');
  } finally {
    owner.dispose();
    t.cleanup();
  }
});

test('a ship flying into a solid dressing row stops at the hull instead of floating through', async () => {
  const run = async () => {
    const t = bootCore(7012);
    const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
    try {
      const ship = t.helpers.spawnEntity({
        type: 'ship',
        pos: { x: -300, z: 0 },
        vel: { x: 30, z: 0 },
        rot: Math.PI / 2,
        radius: 14,
        mass: 120,
        collides: true,
        data: { defId: 'ship_kestrel' },
      });
      const data = { placeId: 'place_dead_hulk' };
      stampSolidDressing(data, { radius: 42 });
      const hulk = insertDressingRow(t.state, {
        pos: { x: 0, z: 0 },
        rot: 0,
        radius: 42,
        collides: true,
        physicsBody: { dynamic: false, material: 'prop' },
        data,
      });
      const layer = dressingStaticLayerFor(t.state, [], 0);
      owner.syncFromEntityLayers(layer.statics, [ship], layer.staticVersion, null);
      const dt = 1 / 60;
      for (let i = 0; i < 600; i++) {
        owner.step(dt, i);
      }
      // The hulk silhouette is 27.78 WU about x=0; the 14 WU kestrel must never cross it.
      assert.ok(ship.pos.x < -27.78, `ship stopped outside the hull (x=${ship.pos.x.toFixed(2)})`);
      assert.ok(ship.pos.x > -80, `ship actually reached the hull (x=${ship.pos.x.toFixed(2)})`);
      assert.deepEqual(
        { x: hulk.pos.x, z: hulk.pos.z },
        { x: 0, z: 0 },
        'fixed dressing never moves',
      );
      return ship.pos.x;
    } finally {
      owner.dispose();
      t.cleanup();
    }
  };
  const first = await run();
  const second = await run();
  assert.equal(first, second, 'block outcome is bit-identical across runs');
});

test('projectile sweeps and contact receipts see solid dressing rows', () => {
  const t = bootCore(7013);
  try {
    const { state, bus } = t;
    const data = { placeId: 'place_dead_hulk' };
    stampSolidDressing(data, { radius: 42 });
    const hulk = insertDressingRow(state, {
      pos: { x: 0, z: 0 },
      rot: 0,
      radius: 42,
      collides: true,
      physicsBody: { dynamic: false, material: 'prop' },
      data,
    });

    // The projectile sweep reads solid dressing even though it is outside entityList.
    const proj = {
      id: 990001, type: 'projectile', alive: true, collides: true,
      // Real rounds collide against ship/asteroid/station categories (DEFAULT_MASK.projectile).
      collisionMask: Masks.SHIP | Masks.ASTEROID | Masks.STATION,
      pos: { x: -60, z: 0 }, prevPos: { x: -60, z: 0 },
      vel: { x: 400, z: 0 }, rot: Math.PI / 2, radius: 1,
      ownerId: 990002, team: 1,
      data: { damage: 5, weaponId: 'test' },
    };
    state.entityList = [proj];
    state.entityIndex = {
      __spacefaceEntityIndexV1: true,
      ready: true,
      spatialStatics: [hulk],
      spatialDynamics: [proj],
      spatialStaticVersion: 7,
      spatialDynamicsVersion: 3,
      projectiles: [proj],
      collidables: [hulk, proj],
    };
    const impactPayloads = [];
    bus.on('projectile:hit', (payload) => impactPayloads.push(payload));
    physics.init({ state, bus, helpers: {} });
    const dt = 1 / 60;
    for (let tick = 0; tick < 40 && proj.alive; tick++) {
      proj.prevPos.x = proj.pos.x;
      proj.prevPos.z = proj.pos.z;
      proj.pos.x += proj.vel.x * dt;
      proj.pos.z += proj.vel.z * dt;
      physics.sweepProjectiles(dt, state);
    }
    assert.equal(proj.alive, false, 'the round dies on the hull it was aimed at');
    assert.equal(impactPayloads.length, 1, 'projectile:hit emitted');
    assert.equal(impactPayloads[0].targetId, hulk.id, 'the hit target is the dressing row');

    // Contact receipts: a solver receipt for a row resolves through the dressing table so
    // the impact event still fires with both ids.
    const impacts = [];
    bus.on('physics:impact', (payload) => {
      const native = snapshotNativePhysicsImpact(payload);
      assert.ok(native, 'the authority owns this pooled payload');
      assert.deepEqual(native, projectBridgeEvent('physics:impact', payload).flat);
      assert.notEqual(native.pos, payload.pos);
      assert.notEqual(native.normal, payload.normal);
      assert.equal(snapshotNativePhysicsImpact(native), undefined, 'other producers use the generic bridge');
      impacts.push(native);
    });
    physics._sg02 = {
      drainContactImpacts: () => [{
        aId: 990002,
        bId: hulk.id,
        impulse: 6,
        normal: { x: 1, z: 0 },
        pos: { x: -30, z: 0 },
        causalActorId: 990002,
        preSolveClosingSpeed: 30,
      }],
    };
    state.entities = new Map([[990002, { id: 990002, alive: true, mass: 120, pos: { x: -40, z: 0 } }]]);
    const emitted = physics._emitSg02ContactImpacts(state);
    assert.equal(emitted, 1, 'receipt against a dressing row emits');
    assert.equal(impacts.length, 1);
    assert.equal(impacts[0].bId, hulk.id);
    assert.equal(Object.hasOwn(impacts[0], 'solverPlayerHeadingRad'), false);
  } finally {
    core.destroy();
    t.bus.clear();
  }
});

test('a REDUCED->FULL POI promote keeps the measured-skin body the row carried', async () => {
  const { world } = await import('../src/systems/world.js');
  const t = bootCore(7020);
  try {
    const system = Object.create(world);
    system.state = t.state;
    system.helpers = t.helpers;
    // A REDUCED-tier bag row: a landmark POI stamped solid by the dressing plan, the way
    // _spawnPOIs leaves it when the sector first materializes as a quiet neighbour.
    const data = {
      poi: true, poiId: 'poi_test_hulk', placeId: 'place_dead_hulk',
      name: 'Test Hulk', worldDressing: true,
    };
    assert.ok(stampSolidDressing(data, { radius: 42 }), 'the skin stamps on the row data');
    const row = insertDressingRow(t.state, {
      pos: { x: 100, z: 200 }, radius: 42,
      collides: true, physicsBody: { dynamic: false, material: 'prop' },
      homeSectorId: 'sector_test', data,
    });
    const sector = { id: 'sector_test', pois: [{ id: 'poi_test_hulk', landmark: true }] };
    const active = { pois: [{ id: row.id, poiId: 'poi_test_hulk', type: 'derelict' }] };

    system._promotePoiRowsToLive(sector, active);

    const ent = (t.state.entityList || []).find((e) => e.data && e.data.poiId === 'poi_test_hulk');
    assert.ok(ent && ent.alive !== false, 'the row promotes to a live entity');
    assert.equal(ent.collides, true,
      'the measured-skin body survives promote — a solid landmark must not ghost on arrive');
    assert.ok(ent.physicsBody && ent.physicsBody.dynamic === false,
      'the promoted body is the authored fixed prop body, not a dynamic hull');
    assert.equal(ent.collisionMask, Masks.STATION, 'the mask matches the POI spawn path');
    assert.equal(ent.data.collisionProxy, 'skin:place_dead_hulk',
      'the skin stamp rides data into the live entity');
    assert.equal(getDressingRow(t.state, row.id), null, 'the consumed row leaves the table');
    assert.equal(active.pois[0].id, ent.id, 'the bag entry repoints at the live id');
  } finally {
    t.cleanup();
  }
});

test('a promoted activity-slot POI stays a ghost even if its row carried a stale stamp', async () => {
  const { world } = await import('../src/systems/world.js');
  const t = bootCore(7021);
  try {
    const system = Object.create(world);
    system.state = t.state;
    system.helpers = t.helpers;
    // Pre-fix saves can hold a REDUCED row stamped solid before the slot ghost contract was
    // enforced; the slot's cost-neutrality must survive the promote anyway.
    const row = insertDressingRow(t.state, {
      pos: { x: 50, z: 60 }, radius: 20,
      collides: true, physicsBody: { dynamic: false, material: 'prop' },
      homeSectorId: 'sector_test',
      data: {
        poi: true, poiId: 'poi_test_slot', placeId: 'place_dead_hulk',
        activityObjectSlotId: 'test_slot', worldDressing: true,
      },
    });
    const sector = { id: 'sector_test', pois: [{ id: 'poi_test_slot' }] };
    const active = { pois: [{ id: row.id, poiId: 'poi_test_slot', type: 'cache' }] };

    system._promotePoiRowsToLive(sector, active);

    const ent = (t.state.entityList || []).find((e) => e.data && e.data.poiId === 'poi_test_slot');
    assert.ok(ent, 'the slot row promotes to a live entity');
    assert.equal(ent.collides, false,
      'an activity slot never carries a collider through promote — PQ-020 cost contract');
    assert.equal(ent.physicsBody, undefined, 'no authored body on a ghost');
  } finally {
    t.cleanup();
  }
});
