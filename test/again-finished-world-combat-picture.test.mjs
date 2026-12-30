// Swarm Again launches the next run while the worker still holds the finished arena. The worker
// must keep that world's admission on every commit until the new boot prepares the next pilot.
// The opening is staged at
// game:scenePrepared, before the boot reply resolves, so it met those rows: the finished actors still
// held ids 1 and 340.., the cast enqueue skipped every mounted id, and the required-ship check failed
// ("opening ship 342 has no bound mesh") on the second or third Again. This drives the real worker
// publisher (wholeSimBrowserWorker.js), the real main lane (simLaneMain.js), the renderer's real
// opening boundary and required-ship check and the real
// representative ledger through three Again launches; only the mirrored structural cast (what the
// newGameBoot reply applies) and the renderer's per-root build/retire bodies are stand-ins.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { makeSwarmStockVisualSpec } from '../src/runtime/representativeCombatActors.js';
import { syncRepresentativeCombatActors }
  from '../src/render/representativeCombatActors.js';
import { openingAuthoredRoot, installOpeningCast, resolveWorldPresentationEntity } from '../src/render/renderer.js';
import { resolveWorldPresentationEntity as resolveStructuralPresentationEntity } from '../src/world/presentationSources.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';

// Load the real worker publishers without starting a clock or a physics world.
async function workerFixture(t) {
  const previous = globalThis.self;
  globalThis.self = { postMessage() {} };
  t.after(() => { if (previous === undefined) delete globalThis.self; else globalThis.self = previous; });
  const url = new URL('../src/core/wholeSimBrowserWorker.js?again-finished-world', import.meta.url);
  const hook = registerHooks({ load(moduleUrl, context, next) {
    const loaded = next(moduleUrl, context);
    if (moduleUrl !== url.href) return loaded;
    return { ...loaded, source: Buffer.from(loaded.source).toString() + `
export function connect(table, eventRing, send) {
  simulation = { host: { tableVitals: null, pendingEvents: [] } };
  localClock.enabled = true;
  localClock.stopped = false;
  localClock.lifecycleGeneration = 0;
  combatDrawTransport = true;
  appendCombatActorRows = createRepresentativeCombatActorWriter();
  const transport = configureLeanTransport({ renderTable: table, eventRing });
  posePort = { postMessage: send };
  return { leanTransport: transport, combatDrawPackets: COMBAT_DRAW_PACKET_SCHEMA };
}
export function publish(state, journal) {
  publishCombatDraw(state, { gameplay: state.tick, physics: state.tick, resolvedInputSequence: state.tick }, null, journal);
  onSimStep(state, journal);
}
// The clock control and command handlers both carry main's admission through this.
export const admit = acceptDrawAdmission;
export const prepared = ensureCombatDrawWorld;
` };
  } });
  try { return await import(url.href); } finally { hook.deregister(); }
}

// One Swarm arena as the worker holds it: the pilot at id 1 and three wasps at 340..342.
function arena(firstLife) {
  const player = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free',
      appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: firstLife, alive: true, vel: { x: 0, z: 0 },
  };
  const wasps = [340, 341, 342].map((id, i) => ({ ...makeSwarmStockVisualSpec('wasp_swarmer'), id,
    occupantGeneration: firstLife + 1 + i, alive: true, pos: { x: 40 + 10 * i, z: -20 }, vel: { x: 0, z: 0 } }));
  const entities = new Map([player, ...wasps].map(e => [e.id, e]));
  const state = { playerId: 1, tick: 1, simTime: 1 / 60, entities, player: {}, combat: { attachments: { byId: {} } },
    world: { currentSectorId: 'swarm_foundry', enterSerial: firstLife } };
  const journal = { activePoseEntities: () => entities.values(), getActiveGeneration: () => 1 };
  return { state, journal, cast: [player, ...wasps] };
}

// The renderer's opening owner as it ships: the source of beginOpeningLoadingAdmission and
// prepareRequiredOpeningShipMeshes, bound to a root owner whose build and retire bodies stand in for
// the GPU work (they keep the same id/life bookkeeping the real ones keep).
function openingOwner(state) {
  const scene = new THREE.Scene();
  const builtLives = [];
  const root = (entity) => {
    const mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()));
    Object.assign(mesh.userData, { authoredAssetState: 'authored', presentationEntityId: entity.id,
      presentationEntityType: entity.type, presentationOccupantGeneration: entity.occupantGeneration });
    return mesh;
  };
  const owner = { state, scene, _meshes: new Map(), _meshBuildQueuedIds: new Set(), _meshBuildQueue: [],
    _meshBuildQueueHead: 0, _sessionLiveSectorCookedId: 'swarm_foundry', _presentationWorld: null,
    _frameMembrane: { toLocal(pos, out) { out.x = pos.x; out.z = pos.z; return out; } },
    mount(entity, mesh) {
      const old = this._meshes.get(entity.id);
      if (old && old !== mesh) scene.remove(old);
      this._meshes.set(entity.id, mesh);
      scene.add(mesh);
      entity.mesh = mesh;
      entity.view = { root: mesh };
    },
    _detachDestroyedEntityMesh(id, mesh) {
      assert.equal(this._meshes.get(id), mesh);
      mesh.removeFromParent();
      this._meshes.delete(id);
    },
    _bindPresentationMesh(entity, mesh) {
      assert.equal(mesh.userData.presentationOccupantGeneration, entity.occupantGeneration);
      entity.mesh = mesh;
      entity.view = { root: mesh };
      return true;
    },
    // The build drain over the opening's own queue: a mounted id is already served.
    *_drainMeshBuildQueueSteps(budget, { openingQueue }) {
      assert.equal(budget, Infinity);
      for (const id of openingQueue) {
        const entity = resolveWorldPresentationEntity(state, id);
        if (!entity || entity.alive === false || this._meshes.get(id)) continue;
        this.mount(entity, root(entity));
        builtLives.push([id, entity.occupantGeneration]);
        yield;
      }
    },
    _ensureRepresentativeActor(actor) {
      const mounted = this._meshes.get(actor.id);
      if (mounted?.userData.presentationOccupantGeneration === actor.occupantGeneration) {
        actor.mesh = mounted;
        mounted.userData.combatActorEpoch = state.render.combatActors.epoch;
        return;
      }
      const mesh = root(actor);
      mesh.userData.combatActorEpoch = state.render.combatActors.epoch;
      this.mount(actor, mesh);
    },
    // A finished life's root leaves its id; the reborn occupant queues its own build.
    _retireRepresentativeActor(actor) {
      const mesh = this._meshes.get(actor.id);
      if (mesh?.userData.presentationOccupantGeneration === actor.occupantGeneration) {
        scene.remove(mesh);
        this._meshes.delete(actor.id);
      }
      const replacement = resolveStructuralPresentationEntity(state, actor.id);
      if (replacement && !this._meshes.get(actor.id) && !this._meshBuildQueuedIds.has(actor.id)) {
        this._meshBuildQueuedIds.add(actor.id);
        this._meshBuildQueue.push(actor.id);
      }
    },
    _handBackRepresentativeActor(actor) { this._retireRepresentativeActor(actor); },
  };
  installOpeningCast(owner, { obj: {} }, () => true);
  return { owner, builtLives };
}

test('Again replaces a mounted Wasp left by structural staging before its first combat picture', async () => {
  const first = arena(1);
  const state = { ...first.state, entityList: first.cast, mode: 'loading', run: { kind: 'survival' },
    contextRestoreSeq: 0, render: { admissionRunGeneration: 1 } };
  const { owner, builtLives } = openingOwner(state);
  const open = async () => {
    await state.render.beginOpeningLoadingAdmission();
    await state.render.prepareRequiredOpeningShipMeshes({ isActive: () => true });
  };
  await open();
  const oldRoot = owner._meshes.get(342);
  assert.equal(oldRoot.parent, owner.scene);
  // A rapid retirement can leave a staged structural root outside the actor retirement ledger.
  // A refreshed mirror of the same life can instead bind the exact staged hull.
  const next = arena(403);
  state.render.admissionRunGeneration++;
  state.world = next.state.world;
  const retained = owner._meshes.get(341);
  state.entities.set(341, arena(1).state.entities.get(341));
  state.entities.set(342, next.state.entities.get(342));
  state.entityList = [...state.entities.values()];
  builtLives.length = 0;
  await open();
  assert.equal(oldRoot.parent, null);
  assert.equal(state.entities.get(341).view.root, retained);
  assert.deepEqual(builtLives, [[342, next.state.entities.get(342).occupantGeneration]]);
  const wasp = state.entities.get(342);
  assert.equal(owner._meshes.get(342), wasp.view.root);
  assert.equal(wasp.mesh.parent, owner.scene);
});

test('three Agains in a row: each opening stages its own cast, never the finished arena\'s rows', async t => {
  const worker = await workerFixture(t);
  const posts = [];
  let receive;
  const view = { entities: new Map(), entityList: [], settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {}, meta: { seed: 1 }, input: {}, ui: { screenStack: [] }, run: { kind: 'survival' },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, contextRestoreSeq: 0, playerId: 1,
    world: { currentSectorId: 'swarm_foundry', enterSerial: 0 },
    camera: { zoom: 144, liveZoom: 528, fov: 50, aspect: 1.88, tilt: 60 } };
  const lane = createSimLaneRuntime({ state: view, registry: {}, bus: createBus(), clockMode: 'worker-local',
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    channelFactory: () => ({ post: m => posts.push(m), onMessage(h) { receive = h; }, terminate() {} }),
  });
  t.after(() => lane.close());
  receive({ kind: 'ready', seq: posts[0].seq, ...worker.connect(posts[0].renderTable, posts[0].eventRing, msg => receive(msg)) });
  const actors = () => view.render.combatActors;
  const { owner, builtLives } = openingOwner(view);
  // One presented frame: the lane projects its picture, the renderer syncs the representative ledger.
  const frame = () => { lane.runner.prepareWithoutAdvance(); syncRepresentativeCombatActors(view, owner); };
  // What the newGameBoot reply leaves on main: the new run's structural cast, no roots yet.
  const mirror = (world, serial) => {
    view.entities.clear();
    for (const entity of world.cast) {
      view.entities.set(entity.id, { id: entity.id, type: 'ship', alive: true, isPlayer: entity.isPlayer === true,
        occupantGeneration: entity.occupantGeneration, data: entity.data, pos: { ...entity.pos } });
    }
    view.entityList = [...view.entities.values()];
    view.world = { currentSectorId: 'swarm_foundry', enterSerial: serial };
    return view.entityList;
  };

  let finished = arena(1);
  mirror(finished, 0);
  worker.publish(finished.state, finished.journal);
  frame();
  assert.equal(actors().active, true, 'the first run draws from its combat picture');
  for (const id of [1, 340, 341, 342]) {
    assert.equal(owner._meshes.get(id)?.userData.presentationOccupantGeneration, view.entities.get(id).occupantGeneration,
      `the finished run's actor ${id} holds its id with a root`);
  }

  for (const [cycle, firstLife] of [[1, 403], [2, 805], [3, 1207]]) {
    // Again: Launch takes a new admission and the veil goes up.
    view.render.admissionRunGeneration = cycle;
    view.mode = 'loading';
    // Clock control already knows the new admission. The finished arena even changes
    // epoch before boot, but cannot claim the next world's admission.
    worker.admit({ admissionGeneration: cycle });
    finished.state.world.enterSerial++;
    finished.state.tick++;
    worker.publish(finished.state, finished.journal);
    // Cycle 1 presents that commit before the new world lands; the later cycles still hold it unread.
    if (cycle === 1) {
      frame();
      assert.equal(actors().active, false, 'a late commit is dropped before the new roster even exists');
      assert.equal(actors().entities.has(342), false);
    }
    const next = arena(firstLife);
    const cast = mirror(next, cycle);

    // game:scenePrepared: the opening boundary stages the cast before the boot reply resolves.
    builtLives.length = 0;
    const staging = view.render.beginOpeningLoadingAdmission();
    // Join the real opening queue before its first asynchronous drain can install a root.
    const checking = view.render.prepareRequiredOpeningShipMeshes({ isActive: () => true });
    await Promise.all([staging, checking]);
    assert.equal(actors().active, false, `cycle ${cycle}: no finished picture stands in for the cast`);
    assert.deepEqual(builtLives.map(([id]) => id).sort((a, b) => a - b), [1, 340, 341, 342],
      `cycle ${cycle}: the opening builds every cast member, none skipped as already mounted`);
    for (const [id, life] of builtLives) {
      assert.equal(life, view.entities.get(id).occupantGeneration, `cycle ${cycle}: ${id} built at its new life`);
    }

    // Loading frames run, and the finished arena commits once more: still refused.
    finished.state.tick++;
    worker.publish(finished.state, finished.journal);
    frame();
    assert.equal(actors().active, false);
    // The readiness gate's required-ship check passes on the cast's own roots.
    await view.render.prepareRequiredOpeningShipMeshes({ isActive: () => true });
    for (const entity of cast) {
      assert.equal(openingAuthoredRoot(owner, entity), entity.mesh, `cycle ${cycle}: ${entity.id} resolves its own root`);
    }

    // The new world's first commit lands above what was retired, and the fight draws again.
    view.mode = 'flight';
    worker.prepared(next.state, cycle);
    worker.publish(next.state, next.journal);
    frame();
    assert.equal(actors().active, true, `cycle ${cycle}: the new run's first commit is accepted`);
    assert.equal(actors().entities.get(1).occupantGeneration, firstLife);
    assert.equal(actors().entities.get(342).occupantGeneration, firstLife + 3);
    assert.equal(actors().retireFinishedWorld(), false, 'a picture of the current world is kept');
    assert.equal(actors().active, true);
    for (const id of [1, 340, 341, 342]) {
      assert.equal(owner._meshes.get(id)?.userData.presentationOccupantGeneration, firstLife + (id === 1 ? 0 : id - 339),
        `cycle ${cycle}: ${id} draws its new life`);
    }
    finished = next;
  }
});

test('retired admission and lifecycle bumps reject non-combat publishes, late frame ticks, and gen-0 views', async (t) => {
  const { createRenderTableWriter } = await import('../src/core/renderTable.js');
  const { buildSimInitParts } = await import('../src/runtime/simWorkerChannel.js');
  const { COMBAT_DRAW_PACKET_SCHEMA } = await import('../src/runtime/combatDrawPacket.js');
  const { createRepresentativeCombatActorWriter } = await import('../src/runtime/representativeCombatActors.js');
  const { createProjectileDrawWriter } = await import('../src/runtime/projectileDrawFrames.js');
  const parts = buildSimInitParts();
  const posts = [];
  let receive;
  const state = {
    entities: new Map(), entityList: [], settings: { controls: { mouse: {} } }, mode: 'flight',
    render: { admissionRunGeneration: 1 }, meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, playerId: 1, world: { currentSectorId: 's1' },
  };
  const lane = createSimLaneRuntime({
    state, registry: {}, bus: createBus(), clockMode: 'worker-local',
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    channelFactory: () => ({ simInitParts: parts, post: m => posts.push(m), onMessage: h => { receive = h; }, terminate() {} }),
  });
  t.after(() => lane.close());
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: { enabled: true, renderTable: true, renderRoster: true }, combatDrawPackets: COMBAT_DRAW_PACKET_SCHEMA });

  const player = { ...arena(41).cast[0], pos: { x: 999, y: 0, z: 0 }, rot: 0, pitch: 0, bank: 0, hull: 100, hullMax: 100, shield: 50, shieldMax: 50 };
  const bolt = { id: 24, occupantGeneration: 1, alive: true, type: 'projectile', pos: { x: 50, y: 0, z: 0 }, vel: { x: 10, y: 0, z: 0 }, rot: 0, radius: 0.5, team: 1, weaponId: 'cannon_light', ownerId: 1 };
  const src = { playerId: 1, entities: new Map([[1, player]]), entityList: [player], entityIndex: { ready: true, projectiles: [bolt] }, tick: 600, simTime: 10, combat: { attachments: { byId: {} }, beams: [] }, player: {} };
  state.entities.set(1, { id: 1, type: 'ship', alive: true, isPlayer: true, occupantGeneration: 41, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } });
  const writer = createRenderTableWriter(parts.renderTableDescriptor, {
    actors: createRepresentativeCombatActorWriter(), groups: { projectiles: createProjectileDrawWriter() },
  });
  const stamp = (tick, seq, epoch, adm) => ({ epoch, sequence: seq, admissionGeneration: adm, gameplayCommit: tick, physicsCommit: tick, resolvedInputSequence: 0, stepCount: tick, timeOrigin: 0, monotonicMs: tick * 16.67, outcomeSequence: 0 });

  writer.writeTick(src, 600, 10, 0, null, { lifecycleGeneration: 0, stepCount: 600, appliedCommandSequence: 0 }, null, stamp(600, 1, 1, 1));
  lane.runner.prepareWithoutAdvance();
  state.render.admissionRunGeneration = 2;
  state.entities.get(1).pos.x = 0;
  state.tick = 0;
  lane.runner.prepareWithoutAdvance();

  writer.writeTick(src, 601, 601 / 60, 0, null, { lifecycleGeneration: 0, stepCount: 601, appliedCommandSequence: 0 }, null, stamp(601, 2, 1, 1));
  assert.equal(lane.runner.readFrameTicks({}).count, 0);
  writer.writeTick(src, 602, 602 / 60, 0, null, { lifecycleGeneration: 0, stepCount: 602, appliedCommandSequence: 0 }, null, null);
  assert.equal(lane.runner.readFrameTicks({}).count, 0);
  lane.runner.prepareWithoutAdvance();
  assert.equal(lane.getDiagnostics().poseTable.active, false);
  assert.equal(state.weaponVfxProjectiles.length, 0);
  assert.equal(state.entities.get(1).pos.x, 0);
  assert.equal(state.tick, 0);

  player.pos.x = 123;
  writer.writeTick(src, 10, 10 / 60, 0, null, { lifecycleGeneration: 0, stepCount: 10, appliedCommandSequence: 0 }, null, stamp(10, 1, 2, 2));
  assert.equal(lane.runner.readFrameTicks({}).count, 1);
  lane.runner.prepareWithoutAdvance();
  player.pos.x = 125;
  writer.writeTick(src, 10, 10 / 60, 0, null, { lifecycleGeneration: 0, stepCount: 10, appliedCommandSequence: 0 }, null, null);
  lane.runner.prepareWithoutAdvance();
  assert.equal(state.entities.get(1).pos.x, 125);

  lane.runner.setLifecycleGeneration(1);
  assert.equal(state.render.combatActors.active, false);
  assert.equal(state.render.combatBeams.active, false);
  assert.equal(state.render.combatLine.managed, false);
  writer.writeTick(src, 11, 11 / 60, 0, null, { lifecycleGeneration: 0, stepCount: 11, appliedCommandSequence: 0 }, null, stamp(11, 2, 2, 2));
  lane.runner.prepareWithoutAdvance();
  assert.equal(state.render.combatActors.active, false);
  assert.equal(state.tick, 10);

  writer.writeTick(src, 12, 12 / 60, 0, null, { lifecycleGeneration: 1, stepCount: 12, appliedCommandSequence: 0 }, null, stamp(12, 3, 2, 2));
  lane.runner.prepareWithoutAdvance();
  lane.runner.freezeForCandidate();
  state.render.admissionRunGeneration = 3;
  lane.runner.resumeFromCandidate();
  assert.equal(lane.getDiagnostics().poseTable.active, false);
});
