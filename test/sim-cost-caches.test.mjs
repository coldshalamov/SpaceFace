// Focused cache invalidation tests for the SIM-COST-1 hot-path work (2026-11-30):
//   - the tactical contact base now persists across ticks for combatants, so it must still see
//     a weapon swap, a capability recompute, a new tumble status and a new tether attachment;
//   - fixed `_noMesh` level pieces (the Foundry hall) are held by the incremental activity
//     owner, so while moving around the world their record/stamp is retained without a full
//     re-evaluation, while a real pin change must still re-evaluate that one record;
//   - mesh-less fixed level pieces have no per-entity vital receiver.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { ensureActivityClassified, refreshPhysicsPartition } from '../src/world/activityRuntime.js';
import { collectEntityVitals } from '../src/runtime/laneSimulationService.js';
import { physics } from '../src/core/physics.js';
import { COLLISION_PROXY_MANIFESTS } from '../src/data/collisionProxyManifests.js';
import { TUMBLE_STATUS_ID } from '../src/combat/tumbleStatus.js';

function combatSim(seed = 77001) {
  const sim = createSimulation({ seed, systems: [aiPorts], updateOrder: [] });
  sim.state.mode = 'flight';
  sim.state.simTime = 10;
  sim.state.tick = 10;
  sim.state.playerId = null;
  return sim;
}

function spawnShip(sim, { id, team = 1, pos = { x: 0, z: 0 }, player = false, data = {}, factionId = 'testers' } = {}) {
  const entity = sim.spawn({
    type: 'ship', id, isPlayer: player, team, factionId,
    pos: { ...pos }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: 8, mass: 100, hull: 100, hullMax: 100, collides: true,
    data: { ...data },
    physicsBody: { schemaVersion: 1, dynamic: true, shape: 'ball', radius: 8, mass: 100, inertiaY: 3200 },
  });
  return entity;
}

function frameFor(sim, id) {
  const sensors = sim.helpers?.aiSensors || sim.state.helpers?.aiSensors;
  assert.ok(sensors && typeof sensors.liveFrameFor === 'function', 'aiPorts sensor lane installed');
  return sensors.liveFrameFor(id, sim.state.tick);
}

function contactOf(frame, id) {
  return frame.contacts.find((contact) => contact.id === id) || null;
}

test('persistent contact base still refreshes on a weapon swap', () => {
  const sim = combatSim();
  try {
    const watcher = spawnShip(sim, { id: 'watcher' });
    const target = spawnShip(sim, { id: 'target', team: 0, pos: { x: 100, z: 0 }, factionId: 'pirates',
      data: { weapons: [{ defId: 'wpn_autocannon_s' }] } });
    let contact = contactOf(frameFor(sim, watcher.id), target.id);
    assert.ok(contact, 'target is a ship contact');
    assert.ok(contact.tags.includes('armed'), 'armed tag from the mounted weapon');
    // A destroyed mount truncates data.weapons without replacing the data shell.
    sim.state.tick++;
    target.data.weapons.length = 0;
    contact = contactOf(frameFor(sim, watcher.id), target.id);
    assert.equal(contact.tags.includes('armed'), false, 'weapon removal invalidates the cached base');
  } finally { sim.dispose(); }
});

test('persistent contact base still refreshes on a capability recompute', () => {
  const sim = combatSim();
  try {
    const watcher = spawnShip(sim, { id: 'watcher' });
    const target = spawnShip(sim, { id: 'target', team: 0, pos: { x: 100, z: 0 } });
    sim.state.combat.entities = {
      [target.id]: { capabilities: { drive: true }, physicsResponse: { massScale: 1 }, statuses: {}, pendingStatuses: [] },
    };
    let contact = contactOf(frameFor(sim, watcher.id), target.id);
    assert.equal(contact.disabled, false);
    // recomputeCombatantModifiers replaces the capabilities and physicsResponse objects.
    sim.state.tick++;
    const runtime = sim.state.combat.entities[target.id];
    runtime.capabilities = { drive: false };
    runtime.physicsResponse = { massScale: 1 };
    contact = contactOf(frameFor(sim, watcher.id), target.id);
    assert.equal(contact.disabled, true, 'capability replacement invalidates the cached base');
  } finally { sim.dispose(); }
});

test('persistent contact base still refreshes on a new tumble status and a new tether', () => {
  const sim = combatSim();
  try {
    const watcher = spawnShip(sim, { id: 'watcher' });
    const target = spawnShip(sim, { id: 'target', team: 0, pos: { x: 100, z: 0 } });
    sim.state.combat.entities = {
      [target.id]: { capabilities: { drive: true }, physicsResponse: { massScale: 1 }, statuses: {}, pendingStatuses: [] },
    };
    let contact = contactOf(frameFor(sim, watcher.id), target.id);
    assert.equal(contact.tumbling, false);
    sim.state.tick++;
    sim.state.combat.entities[target.id].statuses[TUMBLE_STATUS_ID] = {
      id: TUMBLE_STATUS_ID, stacks: 1, expiresTick: sim.state.tick + 60,
    };
    contact = contactOf(frameFor(sim, watcher.id), target.id);
    assert.equal(contact.tumbling, true, 'tumble status invalidates the cached base');

    sim.state.tick++;
    sim.state.combat.attachments = { byId: {
      tether_1: { id: 'tether_1', state: 'active', ownerId: target.id, targetId: watcher.id,
        defId: 'massline', restLength: 80 },
    } };
    contact = contactOf(frameFor(sim, watcher.id), target.id);
    assert.equal(contact.tethered, true, 'attachment index membership invalidates the cached base');
  } finally { sim.dispose(); }
});

function levelState({ playerVel = 0 } = {}) {
  const entities = [];
  const player = {
    id: 1, type: 'ship', alive: true, collides: true, radius: 8, isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: playerVel, z: 0 }, rot: 0, angVel: 0, data: {}, flags: {},
  };
  const wall = {
    id: 2, type: 'station', alive: true, collides: true, radius: 40, team: 2,
    pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    _noMesh: true,
    physicsBody: { schemaVersion: 1, dynamic: false, radius: 40, mass: 4000, inertiaY: 1 },
    data: { roomOwner: 'survival-arena', roomSolidId: 'wall-1', roomDynamic: false },
    flags: {},
  };
  // A second, moving hull keeps the whole-frame retain from claiming the pass, so the wall
  // is exercised through the per-piece path the busy round actually uses.
  const raider = {
    id: 3, type: 'ship', alive: true, collides: true, radius: 8, team: 1,
    pos: { x: -200, z: 120 }, vel: { x: 30, z: -20 }, rot: 0, angVel: 0,
    data: { ai: { combatant: true } }, flags: {},
    physicsBody: { schemaVersion: 1, dynamic: true, shape: 'ball', radius: 8, mass: 100, inertiaY: 3200 },
  };
  entities.push(player, wall, raider);
  const map = new Map(entities.map((entity) => [entity.id, entity]));
  const state = {
    tick: 10, simTime: 10, playerId: 1, mode: 'flight',
    camera: { zoom: 144 }, settings: { video: { fov: 50 } },
    runtime: { profileId: 'production' },
    entities: map, entityList: entities, player: {},
    combat: {}, world: {},
    spatialHash: new SpatialHash(64),
    entityIndex: {
      __spacefaceEntityIndexV1: true, ready: true, version: 1, classifiableVersion: 1,
      physicsStaticVersion: 0, spatialStaticVersion: 0, spatialDynamicsVersion: 0,
      collidables: entities, spatialStatics: [wall], spatialDynamics: [player],
      shipLike: [player], projectiles: [], aiShips: [player],
    },
  };
  state.spatialHash.rebuild(entities);
  return { state, wall };
}

function wallOwnerRecord(runtime, wall) {
  const rec = runtime && runtime.owner && runtime.owner.records
    ? runtime.owner.records.get(wall) : null;
  assert.ok(rec && rec.entity === wall && rec.stamp === wall.activity,
    'the incremental owner holds a stable record and stamp for the wall');
  return rec;
}

// Full evaluation rewrites rec.stamp and the stamp's tier/pin fields. Retain only advances
// lastObservedT/lastExactT, so interception gives a wall-specific observable of re-evaluation.
function observeFullEvaluationWrites(rec, stamp) {
  const writes = { recordStamp: 0, stampFields: 0 };
  let recordStamp = rec.stamp;
  Object.defineProperty(rec, 'stamp', {
    configurable: true,
    enumerable: true,
    get() { return recordStamp; },
    set(next) {
      writes.recordStamp++;
      recordStamp = next;
    },
  });
  for (const field of ['simTier', 'presentationTier', 'pins', 'pinnedExact']) {
    let value = stamp[field];
    Object.defineProperty(stamp, field, {
      configurable: true,
      enumerable: true,
      get() { return value; },
      set(next) {
        writes.stampFields++;
        value = next;
      },
    });
  }
  return writes;
}

test('a fixed mesh-less level piece keeps its stamp through the settled retain path', () => {
  const { state, wall } = levelState({ playerVel: 120 });
  const first = ensureActivityClassified(state);
  const stamp = wall.activity;
  assert.ok(stamp, 'the wall was classified');
  const rec = wallOwnerRecord(first, wall);
  const observedBefore = stamp.lastObservedT;
  const writes = observeFullEvaluationWrites(rec, stamp);
  // A moving player takes the flying path, not the parked whole-frame latch.
  state.tick++;
  state.simTime += 1 / 60;
  state.entities.get(state.playerId).pos.x += 2;
  state.entities.get(3).pos.x -= 2;
  const second = ensureActivityClassified(state);
  assert.equal(wallOwnerRecord(second, wall), rec, 'the same stable owner record is retained');
  assert.equal(rec.stamp, stamp, 'retaining kept the record pointing at the same stamp');
  assert.equal(wall.activity, stamp, 'retain republished the same stamp');
  assert.equal(writes.recordStamp, 0, 'the settled wall was not re-evaluated by the full pass');
  assert.equal(writes.stampFields, 0, 'no evaluation rewrote tier or pin fields on the retained stamp');
  assert.ok(stamp.lastObservedT > observedBefore, 'retain still advances observed time through motion');
  assert.equal(stamp.pins.includes('CURRENT_TARGET'), false, 'retain did not stamp a new pin');
});

test('a live pin change still re-evaluates the level piece record', () => {
  const { state, wall } = levelState({ playerVel: 120 });
  const first = ensureActivityClassified(state);
  const stamp = wall.activity;
  assert.ok(stamp, 'the wall was classified');
  const rec = wallOwnerRecord(first, wall);
  assert.equal(stamp.pins.includes('CURRENT_TARGET'), false, 'wall starts without the target pin');
  const writes = observeFullEvaluationWrites(rec, stamp);
  // A new current-target pin changes pinFacts and therefore the expected pin bits.
  state.entities.get(state.playerId).data.combat = { targetId: wall.id };
  state.tick++;
  state.simTime += 1 / 60;
  state.entities.get(state.playerId).pos.x += 2;
  state.entities.get(3).pos.x -= 2;
  const second = ensureActivityClassified(state);
  assert.ok(wall.activity.pins.includes('CURRENT_TARGET'), 'the new pin is stamped');
  assert.equal(wall.activity, stamp, 'the wall keeps its stable stamp object');
  assert.ok(writes.recordStamp > 0, 'the pin re-evaluates the owner record');
  assert.ok(writes.stampFields > 0, 'the full evaluation rewrites the stamp fields');
  assert.equal(wallOwnerRecord(second, wall), rec, 'the pin re-evaluates the same stable record');
  assert.equal(rec.stamp, wall.activity, 'the record keeps the republished stamp');
});

test('mesh-less fixed level pieces are not per-entity vital receivers', () => {
  const { state, wall } = levelState();
  const list = collectEntityVitals(state, new Map());
  const ids = list.map(([id]) => id);
  assert.equal(ids.includes(wall.id), false, 'the fixed level piece ships no vitals row');
  assert.equal(ids.includes(state.playerId), true, 'ordinary entities still ship vitals');
});

test('level pieces remain classifiable as physics statics while the player moves', () => {
  const { state, wall } = levelState({ playerVel: 120 });
  const runtime = ensureActivityClassified(state);
  assert.ok(wall.activity, 'full pass stamps the wall');
  assert.equal(runtime.physicsStatics.includes(wall), true, 'a station is always physics-resident');
  assert.equal(refreshPhysicsPartition(wall), 1);
});


function hullEntity(id, radius) {
  return {
    id, type: 'ship', alive: true, collides: true, radius, team: 1,
    pos: { x: id * 10, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    data: {}, flags: {},
    physicsBody: { schemaVersion: 1, dynamic: true, shape: 'ball', radius, mass: 40,
      inertiaY: 100, revision: 0 },
  };
}

test('projectile sweep padding rescans only when a hull proxy can have changed', () => {
  const sim = createSimulation({ seed: 88002, systems: [physics], updateOrder: [] });
  try {
    const inst = sim.registry.get('physics');
    const state = sim.state;
    const one = hullEntity(1, 8);
    const two = hullEntity(2, 8);
    const staticObstacle = hullEntity(9, 8);
    staticObstacle.physicsBody.dynamic = false;
    staticObstacle.type = 'station';
    staticObstacle.data.dockRadius = 12;
    staticObstacle.physicsBody.collisionProxyManifest = {
      ...COLLISION_PROXY_MANIFESTS.helios_trade_hub,
      compactHull: [{ x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }, { x: 0, z: -1 }],
    };
    const staticData = staticObstacle.data;
    let staticReads = 0;
    Object.defineProperties(staticObstacle, {
      id: { configurable: true, enumerable: true, get() { staticReads++; return 9; } },
      alive: { configurable: true, enumerable: true, get() { staticReads++; return true; } },
      data: { configurable: true, enumerable: true, get() { staticReads++; return staticData; } },
    });
    const dynamics = [one, two];
    const list = [staticObstacle, ...dynamics];
    const index = {
      __spacefaceEntityIndexV1: true, ready: true, version: 1, classifiableVersion: 1,
      spatialStaticVersion: 1, spatialDynamicsVersion: 1,
      collidables: list, spatialStatics: [staticObstacle], spatialDynamics: dynamics,
      shipLike: dynamics, projectiles: [], aiShips: dynamics,
    };
    state.entityList = list;
    state.entityIndex = index;
    state.entities = new Map(list.map((entity) => [entity.id, entity]));
    state.mode = 'flight';
    inst.state = state;
    staticReads = 0;
    inst._syncProjectileBroadphase(state);
    const fullAfterFirst = inst._diag.projectilePadFullScans | 0;
    assert.equal(fullAfterFirst, 1, 'the first pass reads the whole collider roster');
    assert.ok(staticReads > 0, 'the full pass visits the static obstacle');
    const padAfterFirst = inst._projectileHullPadding;

    // Same roster, same versions: no scan at all.
    inst._syncProjectileBroadphase(state);
    assert.equal(inst._diag.projectilePadFullScans | 0, fullAfterFirst, 'an unchanged roster reuses the pad');

    // A spawn only pays the new object (membership version moves, proxies did not).
    const three = hullEntity(3, 8);
    list.push(three);
    dynamics.push(three);
    index.classifiableVersion++;
    index.spatialDynamicsVersion++;
    state.entities.set(three.id, three);
    staticReads = 0;
    const additionsBefore = inst._diag.projectilePadAdditions | 0;
    inst._syncProjectileBroadphase(state);
    assert.equal(inst._diag.projectilePadFullScans | 0, fullAfterFirst, 'a spawn does not rescan the roster');
    assert.ok((inst._diag.projectilePadAdditions | 0) > additionsBefore, 'the spawned hull was admitted');
    assert.equal(staticReads, 0, 'a spawn never visits the static obstacle');

    // A removal is dynamic membership churn too: the static lane stays untouched.
    const remove = (entity) => {
      list.splice(list.indexOf(entity), 1);
      dynamics.splice(dynamics.indexOf(entity), 1);
      state.entities.delete(entity.id);
      index.classifiableVersion++;
      index.spatialDynamicsVersion++;
    };
    remove(two);
    staticReads = 0;
    inst._syncProjectileBroadphase(state);
    assert.equal(inst._diag.projectilePadFullScans | 0, fullAfterFirst, 'a removal does not rescan the roster');
    assert.equal(staticReads, 0, 'a removal never visits the static obstacle');

    // Recycling the same ID with a fresh object is still dynamic-only churn.
    remove(one);
    const oneRecycled = hullEntity(1, 8);
    list.push(oneRecycled);
    dynamics.push(oneRecycled);
    index.classifiableVersion++;
    index.spatialDynamicsVersion++;
    state.entities.set(oneRecycled.id, oneRecycled);
    staticReads = 0;
    const additionsBeforeRecycle = inst._diag.projectilePadAdditions | 0;
    inst._syncProjectileBroadphase(state);
    assert.equal(inst._diag.projectilePadFullScans | 0, fullAfterFirst, 'a recycle does not rescan the roster');
    assert.ok((inst._diag.projectilePadAdditions | 0) > additionsBeforeRecycle, 'the recycled hull was admitted');
    assert.equal(staticReads, 0, 'a recycle never visits the static obstacle');

    // A proxy/body-revision bump on the static hull (spatialStaticVersion) forces the full read.
    staticObstacle.data.dockRadius = 18;
    staticObstacle.physicsBody.revision++;
    index.spatialStaticVersion++;
    staticReads = 0;
    inst._syncProjectileBroadphase(state);
    assert.equal(inst._diag.projectilePadFullScans | 0, fullAfterFirst + 1, 'a proxy change rescans the roster');
    assert.ok(staticReads > 0, 'the full rescan visits the static obstacle');
    assert.equal(padAfterFirst, 4, 'station silhouette extends past the collision ball');
    assert.equal(inst._projectileHullPadding, 10,
      'the full rescan scales the authored hull by its new docking radius');
  } finally { sim.dispose(); }
});
