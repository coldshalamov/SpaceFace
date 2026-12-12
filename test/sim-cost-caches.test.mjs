// Focused cache invalidation tests for the SIM-COST-1 hot-path work (2026-11-30):
//   - the tactical contact base now persists across ticks for combatants, so it must still see
//     a weapon swap, a capability recompute, a new tumble status and a new tether attachment;
//   - fixed `_noMesh` level pieces (the Foundry hall) are held by the incremental activity
//     owner, so at rest their owner's record is not re-evaluated (stable evalTick) while a
//     real pin change must still re-evaluate that one record (evalTick advances);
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
import { setSimCoreFlags, resetSimCoreFlags } from '../src/core/simCoreFlags.js';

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
  assert.ok(rec && Number.isFinite(rec.evalTick), 'the incremental owner holds a stable record for the wall');
  return rec;
}

test('a fixed mesh-less level piece keeps its stamp through the settled retain path', () => {
  const { state, wall } = levelState({ playerVel: 120 });
  const first = ensureActivityClassified(state);
  const stamp = wall.activity;
  assert.ok(stamp, 'the wall was classified');
  const rec = wallOwnerRecord(first, wall);
  const evalTickBefore = rec.evalTick;
  assert.equal(evalTickBefore, state.tick, 'the seed pass evaluated the wall this tick');
  // A moving player takes the flying path, not the parked whole-frame latch.
  state.tick++;
  state.simTime += 1 / 60;
  state.entities.get(state.playerId).pos.x += 2;
  state.entities.get(3).pos.x -= 2;
  const second = ensureActivityClassified(state);
  assert.equal(wallOwnerRecord(second, wall), rec, 'the same stable owner record is retained');
  assert.equal(rec.evalTick, evalTickBefore, 'a settled wall is not re-evaluated at rest');
  assert.equal(wall.activity, stamp, 'retain republished the same stamp');
});

test('a live pin change still re-evaluates the level piece record', () => {
  const { state, wall } = levelState({ playerVel: 120 });
  const first = ensureActivityClassified(state);
  const rec = wallOwnerRecord(first, wall);
  const evalTickBefore = rec.evalTick;
  const observedBefore = wall.activity.lastObservedT;
  // A new current-target pin changes pinFacts and therefore the expected pin bits.
  state.entities.get(state.playerId).data.combat = { targetId: wall.id };
  state.tick++;
  state.simTime += 1 / 60;
  state.entities.get(state.playerId).pos.x += 2;
  state.entities.get(3).pos.x -= 2;
  const second = ensureActivityClassified(state);
  assert.ok(wall.activity.pins.includes('CURRENT_TARGET'), 'the new pin is stamped');
  assert.ok(wall.activity.lastObservedT > observedBefore, 'the full pass replaced the stamp');
  assert.equal(wallOwnerRecord(second, wall), rec, 'the pin re-evaluates the same stable record');
  assert.equal(rec.evalTick, state.tick, 'a pin change advances the record evaluation tick');
  assert.ok(rec.evalTick > evalTickBefore, 'a pin change is never settled-retained');
});

test('mesh-less fixed level pieces are not per-entity vital receivers', () => {
  const { state, wall } = levelState();
  const list = collectEntityVitals(state, new Map());
  const ids = list.map(([id]) => id);
  assert.equal(ids.includes(wall.id), false, 'the fixed level piece ships no vitals row');
  assert.equal(ids.includes(state.playerId), true, 'ordinary entities still ship vitals');
});

test('level pieces remain classifiable as physics statics when the retain is disabled', () => {
  setSimCoreFlags({ setPieceClassifyRetain: false, setPieceVitals: false });
  try {
    const { state, wall } = levelState({ playerVel: 120 });
    const runtime = ensureActivityClassified(state);
    assert.ok(wall.activity, 'full pass stamps the wall');
    assert.equal(runtime.physicsStatics.includes(wall), true, 'a station is always physics-resident');
    assert.equal(refreshPhysicsPartition(wall), 1);
  } finally {
    resetSimCoreFlags();
  }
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
    const list = [one, two];
    const index = {
      __spacefaceEntityIndexV1: true, ready: true, version: 1, classifiableVersion: 1,
      spatialStaticVersion: 1, spatialDynamicsVersion: 1,
      collidables: list, spatialStatics: [], spatialDynamics: list.slice(),
      shipLike: list, projectiles: [], aiShips: list,
    };
    state.entityList = list;
    state.entityIndex = index;
    state.entities = new Map(list.map((entity) => [entity.id, entity]));
    state.mode = 'flight';
    inst.state = state;
    inst._syncProjectileBroadphase(state);
    const fullAfterFirst = inst._diag.projectilePadFullScans | 0;
    assert.equal(fullAfterFirst, 1, 'the first pass reads the whole collider roster');

    // Same roster, same versions: no scan at all.
    inst._syncProjectileBroadphase(state);
    assert.equal(inst._diag.projectilePadFullScans | 0, fullAfterFirst, 'an unchanged roster reuses the pad');

    // A spawn only pays the new object (membership version moves, proxies did not).
    const three = hullEntity(3, 8);
    list.push(three);
    index.spatialDynamics.push(three);
    index.classifiableVersion++;
    state.entities.set(three.id, three);
    const additionsBefore = inst._diag.projectilePadAdditions | 0;
    inst._syncProjectileBroadphase(state);
    assert.equal(inst._diag.projectilePadFullScans | 0, fullAfterFirst, 'a spawn does not rescan the roster');
    assert.ok((inst._diag.projectilePadAdditions | 0) > additionsBefore, 'the spawned hull was admitted');

    // A proxy/body-revision bump on an existing hull (spatialStaticVersion) forces the full read.
    index.spatialStaticVersion++;
    inst._syncProjectileBroadphase(state);
    assert.equal(inst._diag.projectilePadFullScans | 0, fullAfterFirst + 1, 'a proxy change rescans the roster');
  } finally { sim.dispose(); }
});
