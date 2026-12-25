import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { physics } from '../src/core/physics.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { combat } from '../src/systems/combat.js';
import { createSimulation } from '../src/core/sim.js';
import { physicsBodyNativeReady, queuePhysicsImpulse, resolvePhysicsBodySpec, writePhysicsControl } from '../src/core/physicsAuthority.js';
import { SIM_TIER } from '../src/world/activityClassification.js';

const DT = 1 / 60;
const nativeOwner = () => createSg02DynamicBodyOwner({ publishTelemetry: false });

function actor(id, dynamic, occupantGeneration = 1) {
  return {
    id, occupantGeneration, type: dynamic ? 'wreck' : 'station', alive: true, collides: true,
    radius: 6, mass: 24, pos: { x: id * 50, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, angVel: 0, data: {},
    physicsBody: { schemaVersion: 1, dynamic, shape: 'ball', radius: 6, mass: 24, inertiaY: 48 },
  };
}

test('tumble material follows each command in original order across sleep, wake, and retirement', async () => {
  const owner = await nativeOwner();
  const loose = actor(1, true);
  loose.activity = { simTier: SIM_TIER.S2_ABSTRACT };
  const fast = actor(2, true);
  const wall = actor(3, false);
  wall.pos.x = fast.pos.x + 11;
  const events = [];
  const frames = [];
  const command = owner._applyCommand;
  const material = owner.contactResponse.syncTumbleMaterial;
  owner._applyCommand = function (record, ...args) {
    events.push(['command', record.entity.id]);
    return command.call(this, record, ...args);
  };
  owner.contactResponse.syncTumbleMaterial = function (record, tumbling) {
    events.push(['material', record.entity.id, tumbling]);
    return material.call(this, record, tumbling);
  };
  function step(tick) {
    owner.step(DT, tick);
    const receipts = owner.drainContactImpacts().map(({ aId, bId, impulse }) => [aId, bId, impulse]);
    frames.push({ events: events.splice(0), receipts, poses: owner.quantizedSnapshot() });
  }
  try {
    owner.syncFromEntities([loose, fast, wall]);
    writePhysicsControl(loose, { mode: 'tumbling' });
    writePhysicsControl(fast, { mode: 'tumbling' });
    queuePhysicsImpulse(fast, { x: 1800, z: 0 });
    step(1);
    // The step applies each row's command and its tumble material in roster
    // order (aa6c173cd2 merged the passes): per entity the material still
    // follows its own command, and both streams keep the original order.
    assert.deepEqual(frames[0].events, [
      ['command', 1], ['material', 1, true], ['command', 2], ['material', 2, true],
    ]);
    assert.ok(frames[0].receipts.some(([a, b]) => a === fast.id && b === wall.id));

    owner.records.get(loose.id).body.sleep();
    loose.physicsSleeping = true;
    queuePhysicsImpulse(fast, { x: -60, z: 0 });
    step(2);
    assert.deepEqual(frames[1].events, [['material', 1, false], ['command', 2], ['material', 2, false]]);
    assert.equal(owner.records.get(loose.id).body.isSleeping(), true);

    queuePhysicsImpulse(loose, { x: 240, z: 0 });
    step(3);
    assert.deepEqual(frames[2].events, [['command', 1]]);
    assert.equal(loose.physicsSleeping, false);
    assert.ok(loose.pos.x > 50.1);

    loose.alive = false;
    assert.equal(owner.retireEntity(loose), true);
    step(4);
    assert.deepEqual(frames[3].events, []);
    assert.ok(frames[3].poses.every(record => record.id !== loose.id));
  } finally {
    owner.dispose();
  }
});

test('only a fresh native solve with a finished post-physics tail completes the authored tick', async () => {
  const state = createGameState(91);
  state.mode = 'flight';
  state.tick = 7;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const bus = createBus();
  const facade = Object.create(physics);
  facade.init({ state, bus, helpers: {} });
  const owner = await nativeOwner();
  const body = actor(1, false);
  state.entities = new Map([[body.id, body]]);
  state.entityList = [body];
  facade._sg02 = owner;
  try {
    const updateDockRange = facade.updateDockRange;
    facade.updateDockRange = function (currentState) {
      assert.equal(this.hasCompletedAuthoritativeStep(currentState, currentState.tick), false);
      updateDockRange.call(this, currentState);
    };
    facade.update(DT, state);
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 7), true);
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 8), false);
    facade._sg02 = null;
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 7), false);
    facade._sg02 = owner;

    const retiring = owner.records.get(body.id).body;
    body.alive = false;
    bus.emit('entity:destroyed', { entity: body });
    assert.equal(retiring.isEnabled(), false);
    assert.equal(owner.records.has(body.id), false);
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 7), true);

    facade._nativeRestoreDeferred = true;
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 7), false);
    facade.update(DT, state);
    facade._nativeRestoreDeferred = false;
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 7), false);

    facade.update(DT, state);
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 7), true);
    facade.update(0, state);
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 7), false);
    facade.update(DT, state);
    const stepFixed = owner._stepFixed;
    owner._stepFixed = () => { throw new Error('native solve interrupted'); };
    assert.throws(() => facade.update(DT, state), /native solve interrupted/);
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 7), false);
    owner._stepFixed = stepFixed;
    facade.updateDockRange = () => { throw new Error('post-physics interrupted'); };
    assert.throws(() => facade.update(DT, state), /post-physics interrupted/);
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 7), false);
  } finally {
    facade.destroy();
    owner.dispose();
  }
});

test('a mixed authored burst retires past the disposal quota and permits ID reuse and native adoption', async () => {
  const owner = await nativeOwner();
  const restored = await nativeOwner();
  try {
    const stations = Array.from({ length: 10 }, (_, i) => actor(i + 1, false));
    const retiredRock = actor(11, true);
    const carriedRock = actor(12, true);
    owner.syncFromEntities([...stations, retiredRock, carriedRock]);
    owner.step(DT);
    const oldRecords = [...stations, retiredRock].map(({ id }) => owner.records.get(id));
    for (const old of [...stations, retiredRock]) old.alive = false;
    const successor = actor(11, true, 2);
    successor.pos.x = stations[9].pos.x;
    successor.radius = successor.physicsBody.radius = 8;
    owner.syncFromEntityLayers([], [successor, carriedRock], 2);
    assert.deepEqual([...owner.records.keys()].sort((a, b) => a - b), [11, 12]);
    assert.ok(oldRecords.every(({ body }) => !body.isValid() || !body.isEnabled()));
    assert.ok(owner.world.bodies.len() > owner.records.size, 'burst leaves disabled native storage to reclaim');
    const successorRecord = owner.records.get(11);
    assert.equal(owner.retireEntity(retiredRock), false, 'a late removal names the old life');
    assert.equal(owner.records.get(11), successorRecord);
    owner.step(DT);
    assert.equal(successorRecord.body.isEnabled(), true);
    let contacts = 0;
    owner.world.contactPairsWith(successorRecord.collider, () => { contacts++; });
    assert.equal(contacts, 0, 'the retained station does not collide at its old position');
    const incoming = structuredClone([successor, carriedRock]);
    restored.rebuildWorldFromEntities(incoming, { bodyRecords: structuredClone(owner.exportBodyRecords()), bodyRecordsTick: 0, entityIdRemap: new Map(incoming.map(e => [String(e.id), e.id])) });
    assert.equal(restored.world.bodies.len(), 2);
    owner.syncFromEntityLayers([], [successor, carriedRock], 2);
    assert.equal(owner.world.bodies.len(), 3, 'the next pass drains overflow and keeps the reusable rock slot');
  } finally {
    owner.dispose();
    restored.dispose();
  }
});

// c807c30c8c ("Bullets leave Rapier: projectiles fly in projectileFlight …
// body branch deleted") removed native bodies for projectiles entirely: plain
// and guided rounds alike now fly outside Rapier and never mint a record.
test('plain and guided projectiles mint no native body — they fly outside Rapier', async () => {
  const owner = await nativeOwner();
  const missile = actor(1, true);
  missile.type = 'projectile';
  missile.data.kind = 'missile';
  missile.physicsBody.ccd = true;
  const plain = actor(2, true);
  plain.type = 'projectile';
  plain.physicsBody.ccd = true;
  const sync = () => owner.syncFromEntityLayers([], [missile, plain], 1);
  try {
    const syncRecord = owner._syncRecord;
    let reconciliations = 0;
    owner._syncRecord = function (...args) {
      reconciliations++;
      return syncRecord.apply(this, args);
    };

    sync();
    assert.equal(owner.records.size, 0, 'no native record is minted for a projectile');
    assert.equal(owner.records.get(missile.id), undefined);
    assert.equal(owner.records.get(plain.id), undefined);

    missile.vel.x = 500;
    plain.pos.x = 250;
    plain.flags = { noInterp: true };
    sync();
    assert.equal(owner.records.size, 0, 'guidance and teleport edits mint nothing either');
    assert.equal(reconciliations, 0, 'projectile authoring never reaches _syncRecord');
    assert.equal(missile.vel.x, 500, 'the guided round keeps its authored velocity for projectileFlight');
    assert.equal(plain.pos.x, 250, 'the plain round keeps its authored pose');
  } finally {
    owner.dispose();
  }
});

test('ordered dynamic sync retains plain bodies while simultaneous guidance, pose and life changes resolve', async () => {
  const owner = await nativeOwner();
  // c807c30c8c took projectiles out of Rapier entirely; the retained-mirror
  // contract now belongs to the dynamic bodies the owner actually manages.
  const projectile = (id, generation) => {
    const entity = actor(id, true, generation);
    entity.type = 'wreck';
    Object.assign(entity.physicsBody, { revision: 1, ccd: true });
    return entity;
  };
  const plain = projectile(1);
  const guided = projectile(2);
  guided.data.kind = 'missile';
  const oldLife = projectile(3, 3);
  const nextLife = projectile(3, 4);
  nextLife.pos.x += 50;
  const revised = projectile(4);
  try {
    owner.syncFromEntityLayers([], [plain, guided, oldLife, revised], 1);
    const retired = owner.records.get(oldLife.id);
    const plainRecord = owner.records.get(plain.id);
    // Pin what reaches the native body, not how often the cheap mirror check runs: an unchanged
    // round is never rewritten into its body; a teleported plain round is.
    const visited = [];
    const resync = owner._maybeResyncBodyPose;
    owner._maybeResyncBodyPose = function (record, entity) {
      const rewrote = resync.call(this, record, entity);
      if (rewrote) visited.push(entity.id);
      return rewrote;
    };
    owner.syncFromEntityLayers([], [plain, guided, oldLife, revised], 1);
    assert.deepEqual(visited, [], 'unchanged rounds keep their native pose untouched');
    assert.equal(owner.records.get(plain.id), plainRecord);
    assert.equal(owner.records.get(oldLife.id), retired);

    visited.length = 0;
    plain.pos.x = 65;
    plain.flags = { noInterp: true };
    guided.pos.x = 120;
    guided.flags = { noInterp: true };
    revised.physicsBody.revision++;
    revised.physicsBody.radius = 9;
    owner.syncFromEntityLayers([], [plain, guided, nextLife, revised], 1);
    assert.deepEqual(visited, [plain.id, guided.id], 'only the teleported bodies are rewritten');
    assert.equal(owner.records.get(plain.id), plainRecord);
    assert.equal(plainRecord.body.translation().x, 65);
    // (The old projectile CCD-on assertion died with c807: projectiles have
    // no body to enable CCD on, and a resting wreck's CCD gate stays off.)
    assert.equal(owner.records.get(guided.id).body.translation().x, 120);
    assert.notEqual(owner.records.get(nextLife.id), retired);
    assert.equal(owner.records.get(nextLife.id).entity, nextLife);
    assert.equal(owner.records.get(revised.id).collider.shape.radius, 9);
  } finally {
    owner.dispose();
  }
});

test('the layered roster retains unchanged solid bodies and reconciles hull identity with a live line', async () => {
  const owner = await nativeOwner();
  const pilot = actor(1, true);
  const tow = actor(2, true);
  pilot.type = 'ship';
  pilot.data.defId = 'ship_kestrel';
  pilot.physicsBody.shape = 'capsule';
  pilot.physicsBody.ccd = true;
  const sync = () => owner.syncFromEntityLayers([], [pilot, tow], 1);
  try {
    sync();
    owner.step(DT);
    const first = owner.records.get(pilot.id);
    const originalTow = owner.records.get(tow.id);
    assert.match(first.proxyId, /^skin:ship_kestrel:/);
    assert.ok(owner.createAttachment({
      attachmentId: 'line', defId: 'attachment_massline', ownerId: pilot.id, targetId: tow.id,
      restLength: 50,
    }));
    const line = owner.attachments.get('line');
    const syncRecord = owner._syncRecord;
    const reconciled = [];
    owner._syncRecord = function (entity, ...args) {
      reconciled.push(entity.id);
      return syncRecord.call(this, entity, ...args);
    };

    pilot.flags = { boosting: true };
    sync();
    assert.equal(first.body.isCcdEnabled(), true);
    assert.equal(owner.records.get(pilot.id), first);
    assert.equal(owner.records.get(tow.id), originalTow);
    assert.equal(owner.attachments.get('line'), line);
    assert.deepEqual(reconciled, []);

    pilot.data.defId = 'ship_unmeasured_fixture';
    sync();
    const changed = owner.records.get(pilot.id);
    assert.notEqual(changed, first);
    assert.equal(changed.proxyId, null);
    assert.equal(owner.records.get(tow.id), originalTow);
    assert.equal(owner.attachments.get('line'), line);
    assert.equal(line.owner, changed);
    assert.deepEqual(reconciled, [pilot.id]);

    sync();
    assert.deepEqual(reconciled, [pilot.id], 'the replacement binds once');
    owner.step(DT);
    assert.equal(owner.attachments.get('line'), line);
  } finally {
    owner.dispose();
  }
});

test('a plain native allocation failure is quarantined for retry; a native module trap stays fail-closed', async () => {
  for (const [label, makeError, quarantined] of [
    ['plain allocation failure', () => new Error('collider allocation refused'), true],
    ['wasm trap', () => new WebAssembly.RuntimeError('unreachable'), false],
  ]) {
    const owner = await nativeOwner();
    const rock = actor(1, true);
    const previous = owner.world.createCollider;
    owner.world.createCollider = function () { throw makeError(); };
    try {
      const sync = () => owner.syncFromEntityLayers([], [rock], 1, null, { requireDynamicMints: true });
      if (quarantined) {
        assert.doesNotThrow(sync, label);
        assert.equal(owner._pendingNativeRebuilds.has(rock.id), true, `${label}: queued for the retry ladder`);
      } else {
        assert.throws(sync, WebAssembly.RuntimeError, `${label}: a torn native module is never stepped past`);
        assert.equal(owner._pendingNativeRebuilds.has(rock.id), false, `${label}: never queued as one bad body`);
      }
      assert.equal(owner.records.has(rock.id), false, label);
    } finally {
      owner.world.createCollider = previous;
      owner.dispose();
    }
  }
});

test('the ordinary solve admits 13 required Wasps while one failed native birth is quarantined, retried, and despawned', async () => {
  const sim = createSimulation({ systems: [physics] });
  const owner = await nativeOwner();
  const { state } = sim;
  const facade = sim.registry.get('physics');
  const destroyed = [];
  sim.bus.on('entity:destroyed', (payload) => destroyed.push(payload));
  facade._sg02 = owner;
  state.mode = 'flight';
  state.run = { kind: 'survival', phase: 'active' };
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  try {
    for (let i = 1; i <= 13; i++) {
      sim.spawn(makeEnemySpawnSpec('wasp_swarmer', 1, { x: i * 50, z: 0 }));
    }
    const mover = state.entityList[0];
    mover.vel.x = 45;
    sim.step(DT);
    const ids = state.entityList.map(entity => entity.id);
    assert.equal(ids.length, 13);
    assert.deepEqual([...owner.records.keys()], ids);
    assert.equal(facade.hasCompletedAuthoritativeStep(state, 1), true);

    const refused = sim.spawn(makeEnemySpawnSpec('wasp_swarmer', 1, { x: 800, z: 0 }));
    const previousCollider = owner.world.createCollider;
    const previousBody = owner.world.createRigidBody;
    const bodies = owner.world.bodies.len();
    const colliders = owner.world.colliders.len();
    let bodyAttempts = 0;
    let colliderCalls = 0;
    let collidersThisBody = 0;
    owner.world.createRigidBody = function (...args) {
      bodyAttempts++;
      collidersThisBody = 0;
      return previousBody.apply(this, args);
    };
    owner.world.createCollider = function (...args) {
      colliderCalls++;
      collidersThisBody++;
      if (collidersThisBody === 2) throw new Error('partial required native birth allocation');
      return previousCollider.apply(this, args);
    };
    const positions = [mover.pos.x];
    const ownerTick = owner.tick;
    try {
      sim.step(DT);
      assert.equal(bodyAttempts, 1);
      assert.equal(colliderCalls, 2);
      assert.equal(owner.records.has(refused.id), false);
      assert.equal(owner.world.bodies.len(), bodies);
      assert.equal(owner.world.colliders.len(), colliders);
      assert.equal(owner.tick, ownerTick + 1);
      assert.equal(facade.hasCompletedAuthoritativeStep(state, 2), true);
      assert.equal(facade._diag.sg02NativeSyncRefused, false);
      assert.equal(physicsBodyNativeReady(refused), false);
      assert.ok(facade.serialize(), 'a quarantined body must not block the save snapshot');
      positions.push(mover.pos.x);
      assert.ok(positions[1] > positions[0], 'other bodies keep moving while the failed birth is quarantined');

      sim.step(DT);
      assert.equal(bodyAttempts, 2, 'first later-tick retry');
      assert.equal(refused.alive, true);
      sim.step(DT);
      assert.equal(bodyAttempts, 3, 'second later-tick retry');
      assert.equal(refused.alive, true);
      positions.push(mover.pos.x);
      assert.ok(positions[2] > positions[1], 'the world keeps stepping through the retry ladder');

      sim.step(DT);
      assert.equal(bodyAttempts, 4, 'the ladder stops at four total attempts');
      assert.equal(colliderCalls, 8, 'each attempt reaches the same partial second-collider failure');
      assert.equal(state.entities.has(refused.id), false, 'the exhausted body is removed by the ordinary lifetime route');
      assert.equal(owner.records.has(refused.id), false);
      assert.equal(facade.hasCompletedAuthoritativeStep(state, 5), true);
      positions.push(mover.pos.x);
      assert.ok(positions[3] > positions[2], 'the world keeps stepping after the despawn');

      const receipt = destroyed.find((payload) => payload?.entity === refused);
      assert.equal(receipt?.reason, 'physics-native-body-failed');
      assert.equal(receipt?.occupantGeneration, refused.occupantGeneration);
      const diagnostic = facade._diag.nativeBodyQuarantines?.at(-1);
      assert.equal(diagnostic?.id, refused.id);
      assert.equal(diagnostic?.type, refused.type);
      assert.equal(diagnostic?.attempts, 4);
      assert.match(String(diagnostic?.error), /partial required native birth allocation/);
      assert.ok(facade.serialize(), 'the post-despawn world still exports for save');
    } finally {
      owner.world.createCollider = previousCollider;
      owner.world.createRigidBody = previousBody;
    }
  } finally {
    sim.dispose();
    owner.dispose();
  }
});
test('a pre-engine body-spec failure is quarantined and retried before any native mint', async () => {
  const owner = await nativeOwner();
  const rock = actor(1, true);
  const fault = new Error('body spec construction failed before native mint');
  let specThrows = true;
  let bodyMints = 0;
  Object.defineProperty(rock.physicsBody, 'centerOfMass', {
    configurable: true,
    get() {
      if (specThrows) throw fault;
      return undefined;
    },
  });
  const createRigidBody = owner.world.createRigidBody;
  owner.world.createRigidBody = function (...args) {
    bodyMints++;
    return createRigidBody.apply(this, args);
  };
  const sync = () => owner.syncFromEntityLayers([], [rock], 1, null, { requireDynamicMints: true });
  try {
    assert.doesNotThrow(sync);
    assert.equal(bodyMints, 0, 'the first failure happens before native insertion');
    assert.equal(owner.records.has(rock.id), false);
    assert.equal(owner._pendingNativeRebuilds.get(rock.id)?.preEngine, true);
    assert.equal(owner._pendingNativeRebuilds.get(rock.id)?.attempts, 1);
    assert.equal(physicsBodyNativeReady(rock), false);

    sync();
    assert.equal(owner._pendingNativeRebuilds.get(rock.id)?.attempts, 2);
    sync();
    assert.equal(owner._pendingNativeRebuilds.get(rock.id)?.attempts, 3);
    assert.equal(bodyMints, 0, 'every failed retry still stops before the engine');

    specThrows = false;
    sync();
    assert.equal(owner.records.has(rock.id), true, 'the next healthy read mints through the retry lane');
    assert.equal(owner._pendingNativeRebuilds.has(rock.id), false);
    assert.equal(physicsBodyNativeReady(rock), true);
    assert.equal(bodyMints, 1);

    specThrows = true;
    rock.physicsBody.revision = 1;
    Object.defineProperty(rock.physicsBody, 'centerOfMass', {
      configurable: true,
      get() {
        if (specThrows) throw fault;
        return undefined;
      },
    });
    sync();
    assert.equal(owner.records.has(rock.id), false,
      'a live body whose revised spec becomes unreadable is withdrawn instead of stepped stale');
    assert.equal(owner._pendingNativeRebuilds.get(rock.id)?.preEngine, true);
    specThrows = false;
    sync();
    assert.equal(owner.records.has(rock.id), true, 'the same life returns when the revised spec reads again');
    assert.equal(owner._pendingNativeRebuilds.has(rock.id), false);
  } finally {
    owner.world.createRigidBody = createRigidBody;
    owner.dispose();
  }
});

test('a player pre-engine spec failure observes the same deterministic retry backoff', async () => {
  const owner = await nativeOwner();
  const pilotRock = actor(1, true);
  pilotRock.isPlayer = true;
  const fault = new Error('player body spec construction failed before native mint');
  let specThrows = true;
  Object.defineProperty(pilotRock.physicsBody, 'centerOfMass', {
    configurable: true,
    get() {
      if (specThrows) throw fault;
      return undefined;
    },
  });
  const sync = () => owner.syncFromEntityLayers([], [pilotRock], 1, null, { requireDynamicMints: true });
  try {
    sync();
    assert.equal(owner._pendingNativeRebuilds.get(pilotRock.id)?.attempts, 1);
    sync();
    assert.equal(owner._pendingNativeRebuilds.get(pilotRock.id)?.attempts, 2);
    sync();
    assert.equal(owner._pendingNativeRebuilds.get(pilotRock.id)?.attempts, 2,
      'the next player retry waits for the backoff edge instead of firing every sync');
    specThrows = false;
    sync();
    assert.equal(owner.records.has(pilotRock.id), true);
    assert.equal(owner._pendingNativeRebuilds.has(pilotRock.id), false);
  } finally {
    owner.dispose();
  }
});

test('a pre-engine proxy failure is quarantined and retried before any native mint', async () => {
  const owner = await nativeOwner();
  const rock = actor(1, true);
  resolvePhysicsBodySpec(rock);
  const fault = new Error('collision proxy construction failed before native mint');
  let proxyThrows = true;
  let bodyMints = 0;
  Object.defineProperty(rock.physicsBody, 'collisionProxyManifest', {
    configurable: true,
    get() {
      if (proxyThrows) throw fault;
      return undefined;
    },
  });
  const createRigidBody = owner.world.createRigidBody;
  owner.world.createRigidBody = function (...args) {
    bodyMints++;
    return createRigidBody.apply(this, args);
  };
  const sync = () => owner.syncFromEntityLayers([], [rock], 1, null, { requireDynamicMints: true });
  try {
    assert.doesNotThrow(sync);
    assert.equal(bodyMints, 0, 'proxy resolution never reaches native insertion');
    assert.equal(owner.records.has(rock.id), false);
    assert.equal(owner._pendingNativeRebuilds.get(rock.id)?.preEngine, true);
    assert.equal(owner._pendingNativeRebuilds.get(rock.id)?.attempts, 1);

    sync();
    assert.equal(bodyMints, 0);
    assert.equal(owner._pendingNativeRebuilds.get(rock.id)?.attempts, 2);
    proxyThrows = false;
    sync();
    assert.equal(owner.records.has(rock.id), true, 'the first readable proxy pass mints normally');
    assert.equal(owner._pendingNativeRebuilds.has(rock.id), false);
    assert.equal(physicsBodyNativeReady(rock), true);
    assert.equal(bodyMints, 1);
  } finally {
    owner.world.createRigidBody = createRigidBody;
    owner.dispose();
  }
});

test('an unmintable player ship backs off, then enters ship-lost recovery instead of despawning', async () => {
  const sim = createSimulation({ systems: [physics, combat], updateOrder: [physics] });
  const owner = await nativeOwner();
  const { state } = sim;
  const facade = sim.registry.get('physics');
  const destroyed = [];
  sim.bus.on('entity:destroyed', (payload) => destroyed.push(payload));
  facade._sg02 = owner;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, pos: { x: 0, z: 0 } }));
  state.playerId = pilot.id;
  const fault = new Error('player native birth allocation refused');
  const createCollider = owner.world.createCollider;
  const createRigidBody = owner.world.createRigidBody;
  let bodyAttempts = 0;
  let colliderCalls = 0;
  owner.world.createRigidBody = function (...args) {
    bodyAttempts++;
    return createRigidBody.apply(this, args);
  };
  owner.world.createCollider = function (...args) {
    colliderCalls++;
    throw fault;
  };
  try {
    const attemptsByStep = [];
    const attemptSteps = [];
    let steps = 0;
    let lastAttempts = 0;
    for (let i = 0; i < 8; i++) {
      sim.step(DT);
      steps++;
      attemptsByStep.push(bodyAttempts);
      if (bodyAttempts > lastAttempts) {
        attemptSteps.push(steps);
        lastAttempts = bodyAttempts;
      }
    }
    assert.deepEqual(attemptsByStep, [1, 2, 2, 3, 3, 3, 3, 4],
      'the player ladder backs off deterministically instead of retrying every tick');
    assert.equal(pilot.alive, true, 'the ordinary four-attempt NPC despawn point does not remove the player');
    assert.equal(state.entities.get(pilot.id), pilot);

    while (bodyAttempts < 8 && steps < 180) {
      sim.step(DT);
      steps++;
      if (bodyAttempts > lastAttempts) {
        attemptSteps.push(steps);
        lastAttempts = bodyAttempts;
      }
    }
    assert.deepEqual(attemptSteps, [1, 2, 4, 8, 16, 32, 64, 124],
      'retry gaps double in fixed steps and cap at one second');
    assert.equal(bodyAttempts, 8, 'the extended player ladder admits defeat only after the capped backoff');
    assert.equal(colliderCalls, 8);
    assert.equal(pilot.alive, false);
    assert.equal(pilot.flags?.defeated, true);
    assert.equal(state.entities.get(pilot.id), pilot, 'ship-lost flow leaves the wreck for recovery');
    assert.equal(state.combat.lastPlayerDefeat?.context, 'physics_failure');
    assert.equal(destroyed.some((payload) => payload?.entity === pilot), false,
      'no lifetime despawn receipt is published for the player');

    const diagnostic = facade._diag.nativeBodyQuarantines?.at(-1);
    assert.equal(diagnostic?.id, pilot.id);
    assert.equal(diagnostic?.player, true);
    assert.equal(diagnostic?.outcome, 'player-defeat');
    assert.equal(diagnostic?.attempts, 8);
    assert.match(String(diagnostic?.error), /player native birth allocation refused/);

    sim.step(DT);
    assert.equal(state.entities.get(pilot.id), pilot, 'the corpse sweep still cannot silently delete the pilot');
  } finally {
    owner.world.createCollider = createCollider;
    owner.world.createRigidBody = createRigidBody;
    sim.dispose();
    owner.dispose();
  }
});
