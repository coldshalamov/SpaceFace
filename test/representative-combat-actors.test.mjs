import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { displayFixture } from './helpers/displaySample.mjs';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createPresentationQueries } from '../src/render/presentationQueries.js';
import { createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { createPersistentSubmitLanes } from '../src/render/persistentSubmitLanes.js';
import {
  boundaryLiveEntity, residencyOptionsForBoundary, swarmRosterShipExemplarSpecs,
} from '../src/render/partsLibrary.js';
import { representativeCombatRecipeForEntity } from '../src/runtime/representativeCombatActors.js';
import { render } from '../src/render/renderer.js';
import {
  representativePlayer,
  structuralActorIsSuperseded,
  syncRepresentativeCombatActors,
} from '../src/render/representativeCombatActors.js';

test('packet actors enter a renderer with an empty façade and own their plotted life', () => {
  const view = {
    active: true,
    epoch: 1,
    coverageTick: 1,
    entities: new Map(),
    owns(id, life) { return this.entities.get(id)?.occupantGeneration === life; },
  };
  const state = {
    mode: 'flight', simTime: 4, run: { kind: 'survival', phase: 'combat' },
    entities: new Map(), entityList: [], render: { combatActors: view },
  };
  const owner = Object.assign(Object.create(render), {
    state,
    scene: new THREE.Scene(),
    _presentationWorld: createPresentationWorld(),
    _presentationHandleScratch: {},
    _frameMembrane: {
      origin: { x: 100, z: 200 },
      toLocal(pos, out) { out.x = pos.x - this.origin.x; out.z = pos.z - this.origin.z; return out; },
    },
    _meshes: new Map(),
    _meshesVersion: 0,
    _meshBuildQueuedIds: new Set(),
    _meshBuildQueue: [],
    _meshBuildQueueHead: 0,
    _despawnDisposeQueue: [],
    _persistentSubmitLanes: { reserve() {}, release() {} },
    _queueHiddenSubtreeFreeze() {},
    _queueAssetResidencyDiagnosticsPublish() {},
    vf: { build: () => new THREE.Group() },
  });
  const body = (id, occupantGeneration, x) => ({
    id, occupantGeneration, type: 'asteroid', alive: true,
    pos: { x, z: 214 }, radius: 14, rot: 0.4, data: {},
  });
  const visualRecipe = { key: 1_000_000_010 };
  let rock = { ...body(8, 2, 123), birthTick: 1, visualRecipe };
  const world = owner._presentationWorld;
  view.entities.set(rock.id, rock);
  syncRepresentativeCombatActors(state, owner);
  assert.equal(state.entities.size, 0);
  assert.deepEqual(owner._meshBuildQueue, [rock.id]);
  assert.equal(owner._drainMeshBuildQueue(Infinity), 1);
  const original = owner._meshes.get(rock.id);
  assert.equal(original.parent, owner.scene);
  assert.equal(original.userData.presentationOccupantGeneration, 2);
  assert.equal(world.meshRefs[world.handleForEntityId(8).slot], original);

  rock.pos.x = 159;
  view.coverageTick = 2;
  syncRepresentativeCombatActors(state, owner);
  const handle = world.handleForEntityId(rock.id);
  assert.equal(owner._applyPresentationPose(handle.slot, original, 0), true);
  assert.equal(original.position.x, 59, 'the renderer used the packet pose with no pose fence');
  assert.equal(original.rotation.y, -0.4);
  assert.equal(owner._meshes.size, 1);

  // A sector entry rotates the accepted packet epoch while a lifetime can
  // continue. The same resident graph must draw the new pose in that present.
  original.userData.authoredAssetState = 'authored';
  original.userData.geometryPending = false;
  const previousActor = rock;
  rock = { ...body(8, 2, 168), birthTick: 1, visualRecipe };
  view.epoch = 2;
  view.entities.set(rock.id, rock);
  syncRepresentativeCombatActors(state, owner);
  const continued = world.handleForEntityId(rock.id);
  assert.equal(owner._meshes.get(rock.id), original);
  assert.equal(original.parent, owner.scene);
  assert.equal(original.userData.combatActorEpoch, 2);
  assert.equal(world.boundEntityRefs[continued.slot], rock);
  assert.equal(previousActor.mesh, null);
  assert.equal(owner._applyPresentationPose(continued.slot, original, 0), true);
  assert.equal(original.position.x, 68);

  // A delayed structural death must not end a life still in the displayed packet.
  owner._onPresentationEntityDestroyed({ id: 8, occupantGeneration: 2 });
  assert.equal(original.parent, owner.scene);
  const legacyReplacement = body(8, 3, 175);
  state.entities.set(8, legacyReplacement);
  // The old packet still owns its displayed id, even though the structural birth arrived.
  syncRepresentativeCombatActors(state, owner);
  assert.equal(owner._meshes.get(8), original);
  view.entities.clear();
  view.coverageTick = 3;
  syncRepresentativeCombatActors(state, owner);
  assert.equal(original.parent, null);
  assert.equal(structuralActorIsSuperseded(state, rock), true);
  assert.equal(structuralActorIsSuperseded(state, body(8, 1, 123)), true);
  assert.equal(structuralActorIsSuperseded(state, body(8, 3, 123)), false);
  assert.deepEqual(owner._meshBuildQueue, [8], 'the earlier legacy birth is queued again at handoff');
  assert.equal(owner._drainMeshBuildQueue(Infinity), 1);
  const legacyMesh = owner._meshes.get(8);
  assert.equal(legacyMesh.userData.presentationOccupantGeneration, 3);

  const replacement = body(8, 4, 185);
  view.entities.set(8, replacement);
  view.coverageTick = 4;
  syncRepresentativeCombatActors(state, owner);
  assert.equal(owner._drainMeshBuildQueue(Infinity), 1);
  const next = owner._meshes.get(8);
  assert.notEqual(next, legacyMesh);
  assert.equal(next.userData.presentationOccupantGeneration, 4);
  assert.equal(owner.scene.children.length, 1);
});

test('an explicit same-life recipe handback waits for the updated facade', () => {
  const [actor] = swarmRosterShipExemplarSpecs('test:ship:', { enemyIds: new Set(['wasp_swarmer']) });
  Object.assign(actor, { id: 9, occupantGeneration: 7 });
  actor.data.runCohort = 'survival';
  assert.ok(representativeCombatRecipeForEntity(actor));
  const view = {
    active: true, epoch: 1,
    entities: new Map([[actor.id, actor]]),
    owns(id, life) { return this.entities.get(id)?.occupantGeneration === life; },
    handedBack() { return this.entities.size === 0; },
  };
  const state = { entities: new Map([[actor.id, actor]]), render: { combatActors: view } };
  const requested = [];
  const owner = {
    _ensureRepresentativeActor(actor) { requested.push(['keep', actor]); },
    _handBackRepresentativeActor(actor, structural) { requested.push(['handback', actor, structural]); },
    _retireRepresentativeActor() { assert.fail('a handback must not retire its life'); },
  };
  syncRepresentativeCombatActors(state, owner);
  view.entities.clear();
  syncRepresentativeCombatActors(state, owner);
  assert.deepEqual(requested, [['keep', actor], ['keep', actor]]);
  const refitted = { ...actor, data: { ...actor.data, variantKit: 'new-fit' } };
  state.entities.set(actor.id, refitted);
  syncRepresentativeCombatActors(state, owner);
  assert.deepEqual(requested.at(-1), ['handback', actor, refitted]);
  assert.equal(structuralActorIsSuperseded(state, refitted), false);
});

test('a dynamic player handback keeps the exact visual until the same-life structural receipt covers the transition', () => {
  const actor = { id: 9, type: 'ship', isPlayer: true, occupantGeneration: 7, birthTick: 20,
    data: { defId: 'ship_hornet' } };
  const structural = { ...actor, data: { ...actor.data } };
  assert.equal(representativeCombatRecipeForEntity(structural), undefined);
  const entities = new Map([[actor.id, actor]]);
  const handbackPoses = new Map();
  let structuralReceipt;
  const view = {
    active: true, epoch: 1, entities, handbackPoses,
    owns(id, life) { return entities.get(id)?.occupantGeneration === life; },
    handedBack(id, life, birth) {
      const marker = handbackPoses.get(id);
      return marker?.occupantGeneration === life && marker.birthTick === birth;
    },
    coversStructuralHandback(row, revision) { return row === structural && structuralReceipt >= revision; },
  };
  const state = { tick: 75, entities: new Map([[actor.id, structural]]), render: { combatActors: view } };
  const handbacks = [];
  const owner = {
    _ensureRepresentativeActor() {},
    _handBackRepresentativeActor(previous, next) { handbacks.push([previous, next]); },
    _retireRepresentativeActor() { assert.fail('a handback must not retire its life'); },
  };
  syncRepresentativeCombatActors(state, owner);
  entities.clear();
  handbackPoses.set(actor.id, { ...actor, handbackVisualRevision: 1 });
  structuralReceipt = 0;
  syncRepresentativeCombatActors(state, owner);
  assert.equal(structuralActorIsSuperseded(state, structural), true);
  assert.deepEqual(handbacks, []);
  structural.data = { ...structural.data, assetRef: 'custom' };
  structuralReceipt = 1;
  syncRepresentativeCombatActors(state, owner);
  assert.deepEqual(handbacks, [[actor, structural]]);
  assert.equal(structuralActorIsSuperseded(state, structural), false);
});

test('packet player can be resolved before its façade identity arrives', () => {
  const player = { id: 3, isPlayer: true, occupantGeneration: 9 };
  const view = { active: true, entities: new Map([[3, player]]), owns: (id, life) => id === 3 && life === 9 };
  assert.equal(representativePlayer({ playerId: null, render: { combatActors: view } }), player);
});

test('retained packet rows skip the second identical world refresh on matched moving frames', (t) => {
  const oldSwitch = globalThis.__sfRfx;
  t.after(() => {
    if (oldSwitch === undefined) delete globalThis.__sfRfx;
    else globalThis.__sfRfx = oldSwitch;
  });
  function run(retainedActorView) {
    globalThis.__sfRfx = { ...oldSwitch, retainedActorView };
    const entities = new Map();
    const view = { active: true, epoch: 1, entities,
      owns(id, life) {
        return entities.get(id)?.occupantGeneration === life;
      } };
    const state = { mode: 'flight', run: { kind: 'survival' }, simTime: 0, tick: 0,
      entities: new Map(), render: { combatActors: view } };
    const world = createPresentationWorld();
    const scene = new THREE.Scene();
    const meshes = new Map();
    let refreshes = 0;
    let authored = 0;
    const refresh = world.refreshVisibleEntity;
    world.refreshVisibleEntity = (...args) => { refreshes++; return refresh(...args); };
    const owner = Object.assign(Object.create(render), {
      state, scene, _meshes: meshes, _presentationWorld: world, _presentationHandleScratch: {},
      _presentationQueries: createPresentationQueries(world), _presentationQueryOptions: {},
      _entityFrame: createRenderEntityFrame(), _entityViewDiagnostics: {}, _hlodDiagnostics: {},
      _persistentSubmitLanes: createPersistentSubmitLanes(), _creditChipSubmittable: [],
      _snapshotFence: { latestSnapshot: () => null },
      _queueHiddenSubtreeFreeze() {},
      _frameMembrane: { origin: { x: 0, z: 0 } },
      _entityViewCullBounds: () => ({ x: state.tick * 3, z: 0, halfX: 230, halfZ: 120,
        glassHalfX: 230, glassHalfZ: 120 }),
      viewport: { width: 1280, height: 720 },
    });
    const shipId = 25;
    for (let id = 1; id <= shipId; ++id) {
      const actor = { id, occupantGeneration: id, type: 'asteroid', alive: true,
        pos: { x: id * 18, z: 0 }, radius: 12, data: {}, flags: {} };
      entities.set(id, actor);
      const mesh = new THREE.Group();
      mesh.visible = false;
      mesh.userData.combatActorEpoch = 1;
      mesh.userData.presentationOccupantGeneration = id;
      mesh.userData.updateAuthoredMotion = () => authored++;
      if (id === shipId) {
        Object.assign(actor, { type: 'ship', bank: 0.25, pos: { x: 40, z: 0 } });
        const hull = new THREE.Group();
        mesh.add(hull);
        mesh.userData.hull = hull;
        // Model an additive cosmetic channel that reads the bank written by the pose pass.
        mesh.userData.updateAuthoredMotion = () => { hull.rotation.x += 0.125; };
      }
      meshes.set(id, mesh);
      scene.add(mesh);
      world.bindMesh(world.allocateEntity(actor), mesh, actor, actor.radius);
    }
    const frames = [];
    const shipPoseFrames = [];
    for (let tick = 1; tick <= 20; ++tick) {
      state.tick = tick;
      if (tick < 16) {
        for (const actor of entities.values()) {
          if (actor.id !== shipId) actor.pos.x += actor.id % 3;
        }
      }
      if (tick === 10) entities.get(1).radius = 24;
      meshes.get(1).userData.pipelinesPending = tick === 14;
      syncRepresentativeCombatActors(state, owner);
      owner.syncEntityViews(1);
      frames.push([...meshes.values()].map(mesh => [mesh.visible, mesh.position.x]));
      const ship = meshes.get(shipId);
      shipPoseFrames.push([ship.visible, ship.userData.hull.rotation.x, ship.userData.sfPoseWriteSeq]);
    }
    return { frames, shipPoseFrames, authored, refreshes,
      resizedRadius: world.radii[world.handleForEntityId(1).slot] };
  }
  const baseline = run(false);
  const retained = run(true);
  assert.deepEqual(retained.frames, baseline.frames);
  assert.equal(retained.authored, baseline.authored);
  assert.ok(baseline.authored > 0);
  assert.ok(retained.frames.flat().some(([visible]) => !visible), 'the matching frames exercise culling');
  assert.ok(retained.frames.flat().some(([visible]) => visible), 'visible actors still submit');
  assert.equal(retained.resizedRadius, baseline.resizedRadius);
  assert.equal(retained.resizedRadius, 24);
  assert.equal(retained.refreshes, 25 * 20 + 1, 'only a changed cull radius needs the second refresh');
  assert.ok(baseline.refreshes > retained.refreshes);
  assert.deepEqual(retained.shipPoseFrames, baseline.shipPoseFrames);
  assert.ok(retained.shipPoseFrames.every(([visible, bank, seq], index) =>
    visible && bank === 0.375 && seq === index + 1), 'each stationary ship frame resets base bank before animation');
  t.diagnostic(`world slot refreshes ${baseline.refreshes} → ${retained.refreshes}`);
});

test('a table-driven hulk turns between ticks and settles exactly despite a lagging facade', t => {
  const world = createPresentationWorld();
  const { display, publish } = displayFixture(world);
  t.after(() => display.dispose());
  const body = { id: 5, type: 'asteroid', occupantGeneration: 5, alive: true, radius: 8,
    pos: { x: 0, y: 0, z: 0 }, flags: {}, data: {} };
  const mesh = new THREE.Group();
  const scene = new THREE.Scene();
  scene.add(mesh);
  const handle = world.allocateEntity(body);
  world.bindMesh(handle, mesh, body, body.radius);
  const state = { mode: 'flight', run: { kind: 'survival' }, simTime: 0, tick: 0,
    entities: new Map([[body.id, body]]), render: {} };
  const owner = Object.assign(Object.create(render), {
    state, scene, _meshes: new Map([[body.id, mesh]]), _presentationWorld: world, _snapshotFence: display,
    _presentationQueries: createPresentationQueries(world), _presentationQueryOptions: {},
    _entityFrame: createRenderEntityFrame(), _entityViewDiagnostics: {}, _hlodDiagnostics: {},
    _persistentSubmitLanes: createPersistentSubmitLanes(), _creditChipSubmittable: [],
    _frameMembrane: { origin: { x: 0, z: 0 } }, _queueHiddenSubtreeFreeze() {},
    _entityViewCullBounds: () => ({ x: 0, z: 0, halfX: 240, halfZ: 120, glassHalfX: 240, glassHalfZ: 120 }),
    viewport: { width: 1280, height: 720 },
  });
  const commit = (tick, x, q) => {
    state.tick = tick;
    state.simTime = tick / 60;
    publish([{ ...body, pos: { ...body.pos, x }, quat: { x: q, y: 0, z: 0, w: Math.sqrt(1 - q * q) } }], state.simTime);
  };
  const draw = time => {
    const alpha = display.sample(time / 60);
    owner._snapshotPresentationAlpha = alpha;
    owner._snapshotPresentationSequence = display.sequence;
    owner.syncEntityViews(alpha);
  };
  commit(1, 0, 0);
  commit(2, 12, 0);
  draw(1.5);
  assert.ok(Math.abs(mesh.position.x - 6) < 1e-8);
  draw(1.75);
  assert.ok(Math.abs(mesh.position.x - 9) < 1e-8);
  commit(3, 12, 0);
  draw(2.25);
  assert.equal(mesh.position.x, 12);
  commit(4, 12, 0.6);
  draw(3.25);
  const quarter = mesh.quaternion.x;
  draw(3.75);
  assert.ok(quarter > 0 && mesh.quaternion.x > quarter && mesh.quaternion.x < 0.6);
  commit(5, 12, 0.6);
  draw(4.25);
  assert.ok(Math.abs(mesh.quaternion.x - 0.6) < 1e-8);
  assert.equal(world.x[world.getSlotForEntityId(body.id)], 12, 'the culling grid keeps the accepted body');
  const stamp = mesh.userData.sfPoseWriteSeq;
  draw(4.75);
  assert.equal(mesh.userData.sfPoseWriteSeq, stamp, 'settled roots stop composing');
});

test('packet mesh admission uses the drawn recipe and loses authority when its life retires', (t) => {
  const actor = { id: 9, type: 'ship', occupantGeneration: 7, alive: true, data: { defId: 'ship_wasp' } };
  const stale = { ...actor, data: { defId: 'wrong-facade-recipe' } };
  const view = {
    active: true,
    epoch: 1,
    entities: new Map([[actor.id, actor]]),
    owns(id, life) { return this.entities.get(id)?.occupantGeneration === life; },
  };
  const state = { entities: new Map([[actor.id, stale]]), render: { combatActors: view } };
  const oldWindow = globalThis.window;
  globalThis.window = { SF: { state } };
  t.after(() => {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  });
  const boundary = new THREE.Group();
  Object.assign(boundary.userData, {
    combatActorEpoch: 1, presentationEntityId: 9, presentationEntityType: 'ship',
    presentationOccupantGeneration: 7,
  });
  assert.equal(boundaryLiveEntity(boundary, stale), actor);
  const pending = residencyOptionsForBoundary(actor, boundary, null);
  assert.equal(pending.isResidencyOwnerActive(), true);
  view.entities.set(actor.id, { ...actor, occupantGeneration: 8 });
  assert.equal(pending.isResidencyOwnerActive(), false);
  view.epoch = 2;
  view.entities.set(actor.id, actor);
  assert.equal(pending.isResidencyOwnerActive(), false);
});

test('a same-life packet cargo recipe change queues one replacement and keeps the current binding', () => {
  const cargo = { id: 12, type: 'container', occupantGeneration: 41, alive: true,
    radius: 3, pos: { x: 20, z: 40 }, flags: {}, data: {} };
  const initialRecipe = representativeCombatRecipeForEntity(cargo);
  const view = { active: true, epoch: 1, entities: new Map([[cargo.id, cargo]]),
    owns: (id, life) => id === cargo.id && life === cargo.occupantGeneration };
  const state = { mode: 'flight', entities: new Map(), render: { combatActors: view } };
  const world = createPresentationWorld();
  const mesh = new THREE.Group();
  Object.assign(mesh.userData, { presentationEntityId: cargo.id, presentationEntityType: 'container',
    presentationOccupantGeneration: cargo.occupantGeneration, combatActorEpoch: 1,
    sfStableEntityKey: 'wr:old-save-cargo', combatCargoRecipe: initialRecipe.key, combatCargoRadius: 3 });
  cargo.visualRecipe = initialRecipe;
  const handle = world.allocateEntity(cargo);
  world.bindMesh(handle, mesh, cargo, cargo.radius);
  const owner = Object.assign(Object.create(render), { state, _presentationWorld: world,
    _presentationHandleScratch: {}, _meshes: new Map([[cargo.id, mesh]]),
    _meshBuildQueue: [], _meshBuildQueuedIds: new Set() });

  syncRepresentativeCombatActors(state, owner);
  assert.deepEqual(owner._meshBuildQueue, []);
  cargo.radius = 4;
  cargo.appearanceRevision = 1;
  syncRepresentativeCombatActors(state, owner);
  syncRepresentativeCombatActors(state, owner);
  assert.deepEqual(owner._meshBuildQueue, [cargo.id]);
  assert.equal(world.meshRefs[handle.slot], mesh);
  assert.equal(owner._meshes.get(cargo.id), mesh);

  mesh.userData.sfStableEntityKey = null;
  state.entities.set(cargo.id, { ...cargo, occupantGeneration: 42, data: { worldRecordId: 'next-cargo' } });
  syncRepresentativeCombatActors(state, owner);
  assert.equal(mesh.userData.sfStableEntityKey, null);
  state.entities.set(cargo.id, { ...cargo, data: { worldRecordId: 'same-cargo' } });
  syncRepresentativeCombatActors(state, owner);
  assert.equal(mesh.userData.sfStableEntityKey, 'wr:same-cargo');
});
