import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene } from 'three';

import { createPresentationJournal } from '../src/core/presentationJournal.js';
import { hasExplicitAuthoredGeologyPresentation } from '../src/core/presentationAdmission.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { FOUNDRY_ARENA_ID } from '../src/data/survivalArenas.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { createPersistentSubmitLanes } from '../src/render/persistentSubmitLanes.js';
import { createPresentationPublisher } from '../src/render/presentationPublisher.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { presentationMeshMatchesEntity, render } from '../src/render/renderer.js';
import { structuralActorIsSuperseded, syncRepresentativeCombatActors } from '../src/render/representativeCombatActors.js';
import { COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketWriter } from '../src/runtime/combatDrawPacket.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { foundryFieldGeologyStockRecipe } from '../src/runtime/foundryVisualReservePlan.js';
import { createRepresentativeCombatActorWriter, REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';
import { createSimHost } from '../src/runtime/laneSimulationService.js';
import { adventureRockRecipe } from '../src/runtime/adventureRockRecipes.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmPlaySetup, SWARM_DEFAULT_HULL_ID } from '../src/ui/crucibleLaunch.js';
import { applyAsteroidFieldPresentationDelta, insertAsteroidFieldRock, promoteAsteroidFieldRock } from '../src/world/asteroidField.js';

function packetFixture(defId = 'ship_kestrel') {
  const ship = (fittings = []) => makeShipEntitySpec(defId, {
    isPlayer: true, factionId: 'faction_free', appearance: defaultShipAppearance(defId),
    fittings, legacyWeaponFallback: false,
  });
  const source = {
    ...ship(),
    id: 1, occupantGeneration: 1, alive: true, flags: {}, vel: { x: 0, y: 0, z: 0 },
  };
  const { id } = source;
  const native = { tick: 1, entities: new Map([[id, source]]), entityList: [source] };
  const append = createRepresentativeCombatActorWriter();
  const writer = createCombatDrawPacketWriter(null, { capacity: 4, attachmentCapacity: 0, cueCapacity: 0 });
  const frameView = createCommittedCombatFrameView();
  const reader = frameView.createReader(() => 1);
  const view = frameView.actors;
  function publishPacket() {
    const { tick } = native;
    assert.ok(writer.write({
      epoch: 1, schema: COMBAT_DRAW_PACKET_SCHEMA, contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE,
      admissionGeneration: 1, coverageTick: tick, gameplayCommit: tick, physicsCommit: tick,
      timeOrigin: 10000, monotonicMs: tick * 17, simTime: tick / 60, playerId: id,
      resolvedInputSequence: 0, outcomeSequence: 0,
    }, columns => ({ rowCount: append(native, columns, 0) })));
    append.confirmPublication();
    assert.equal(writer.returnCredit(reader.acceptTransfer(writer.takeTransfer())), true);
    assert.equal(frameView.applyAccepted(reader.read(), 1), true);
  }

  const state = {
    mode: 'flight', playerId: id, entities: new Map(), entityList: [], world: {},
    render: { combatActors: {
      entities: view.byId, owns: view.owns, handedBack: view.handedBack,
      get active() { return view.active; }, get epoch() { return view.epoch; },
      get handbackPoses() { return view.handbackPoses; },
    } },
  };
  const world = createPresentationWorld();
  const mesh = new Group();
  const scene = new Scene();
  scene.add(mesh);
  mesh.userData.presentationOccupantGeneration = source.occupantGeneration;
  const owner = Object.assign(Object.create(render), {
    state, scene, renderer: {}, _presentationWorld: world, _presentationHandleScratch: {}, _meshesVersion: 0,
    _frameMembrane: { origin: { x: 0, y: 0, z: 0 } }, _shadowPolicyOptions: () => ({}),
    _meshes: new Map([[id, mesh]]), _persistentSubmitLanes: createPersistentSubmitLanes(),
    _queueHiddenSubtreeFreeze() {},
  });
  publishPacket();
  const packetActor = view.byId.get(id);
  mesh.userData.presentationShipRecipeKey = packetActor.visualRecipe.key;
  return { id, native, source, state, scene, mesh, world, owner, view, packetActor, ship, publishPacket };
}

test('packet-first hull keeps its exact binding through delayed SPAWN and remap until handback', () => {
  const { id, native, source, state, mesh, world, owner, view, packetActor, publishPacket } = packetFixture();
  const journal = createPresentationJournal(32);
  const publisher = createPresentationPublisher(world, state, { journal });
  let bindCount = 0;
  let shipRebuilds = 0;
  owner._queueHiddenSubtreeFreeze = () => { bindCount++; };
  owner.rebuildShipMesh = () => { shipRebuilds++; };
  syncRepresentativeCombatActors(state, owner);
  assert.equal(bindCount, 1);
  const initialSlot = world.handleForEntityId(id);
  assert.equal(world.boundEntityRefs[initialSlot.slot], packetActor);

  const structural = { ...source, data: { ...source.data } };
  state.entities.set(id, structural);
  state.entityList.push(structural);
  journal.recordSpawn(1, structural);
  publisher.consume(null, { atomic: true });
  assert.equal(publisher.getLastAppliedSequence(), journal.getWriteSequence());
  syncRepresentativeCombatActors(state, owner);
  assert.deepEqual(world.handleForEntityId(id), initialSlot);

  journal.rebuildFrom([structural], 2);
  const frame = {
    journal, journalStart: journal.getLastRebuildStart(), journalEnd: journal.getLastRebuildEnd(),
    journalFullRebuild: true, journalRebuildGeneration: 1, journalValid: true,
  };
  const publication = publisher.consume(frame, { atomic: true });
  assert.equal(publication.remapped, true);
  assert.equal(publication.spawnedCount, 1);
  assert.equal(publisher.getLastAppliedSequence(), frame.journalEnd);
  const remappedSlot = world.handleForEntityId(id);
  assert.notEqual(remappedSlot.generation, initialSlot.generation);
  const beforeRemapBind = bindCount;
  syncRepresentativeCombatActors(state, owner);
  assert.equal(bindCount, beforeRemapBind + 1, 'the packet must bind the remapped slot once');

  mesh.userData._appliedLodLevel = 'lod1';
  owner._bindPublishedPresentationMeshes(publication);
  for (const _ of owner._rebindPresentationMeshesSteps()) { /* drain */ }
  assert.equal(bindCount, beforeRemapBind + 1, 'the compatibility binders retain the current packet root');
  assert.deepEqual(world.handleForEntityId(id), remappedSlot);
  assert.equal(world.meshRefs[remappedSlot.slot], mesh);
  assert.equal(world.boundEntityRefs[remappedSlot.slot], packetActor);
  assert.equal(packetActor.view.root, mesh);
  assert.equal(mesh.userData._appliedLodLevel, 'lod1');

  const replacementHull = new Group();
  mesh.add(replacementHull);
  mesh.userData.hull = replacementHull;
  owner._bindPublishedPresentationMeshes(publication);
  assert.equal(bindCount, beforeRemapBind + 2, 'an authored-root identity change needs a fresh bind');
  assert.equal(mesh.userData._appliedLodLevel, undefined);

  owner._meshReleasePending = new Set([mesh]);
  owner._bindPublishedPresentationMeshes(publication);
  assert.equal(bindCount, beforeRemapBind + 3, 'an outstanding release needs a fresh bind');
  assert.equal(owner._meshReleasePending.has(mesh), false);

  source.data.appearance = { ...source.data.appearance, hullColor: '#aa1177' };
  structural.data = { ...source.data };
  native.tick++;
  publishPacket();
  syncRepresentativeCombatActors(state, owner);
  assert.equal(view.owns(id, source.occupantGeneration), false);
  assert.equal(shipRebuilds, 1);
  assert.equal(structural.view.root, mesh);
  assert.equal(packetActor.view, null);
  assert.equal(mesh.userData.combatActorEpoch, undefined);
  const beforeStructuralBind = bindCount;
  for (const _ of owner._rebindPresentationMeshesSteps()) { /* drain */ }
  assert.equal(bindCount, beforeStructuralBind + 1, 'compatibility still binds a structural owner');
});

test('a Swarm ship with a packet recipe waits for packet ownership from birth; one without stays on the mirror', () => {
  const state = {
    run: { kind: 'survival' },
    render: { combatActors: { active: true, entities: new Map(), owns: () => false, handedBack: () => false } },
  };
  // A freight stowaway (team 2, not a hostile) has the Swarm Wasp recipe: the worker fills a packet
  // row for it, so the legacy mesh queue must not race it with a direct hull.
  const stowaway = {
    id: 91, type: 'ship', team: 2, occupantGeneration: 1, alive: true,
    data: { defId: 'ship_wasp', pl61Stowaway: true, ridingContainerId: 7 },
  };
  assert.equal(structuralActorIsSuperseded(state, stowaway), true,
    'a Swarm ship with a representative recipe is packet-owned before its first row arrives');
  // A hull the packet path cannot draw (no recipe: e.g. a champion or a scripted boss) is drawn by the
  // structural mirror; superseding it would leave it invisible.
  const unrepresentable = { id: 92, type: 'ship', team: 1, occupantGeneration: 1, alive: true, data: {} };
  assert.equal(structuralActorIsSuperseded(state, unrepresentable), false,
    'a hostile with no packet recipe is never hidden from the mirror');
  assert.equal(structuralActorIsSuperseded({ ...state, run: { kind: 'adventure' } }, stowaway), false,
    'the birth rule is Swarm-only');
});

test('a retained structural hull binds to the accepted actor without replacing its mesh', () => {
  const { id, source, state, scene, mesh, world, owner, packetActor } = packetFixture();
  const actors = state.render.combatActors;
  state.render.combatActors = null;
  const structural = { ...source };
  state.entities.set(id, structural);
  state.entityList.push(structural);
  const slot = world.allocateEntity(structural).slot;
  assert.equal(owner._bindPresentationMesh(structural, mesh), true);
  assert.equal(world.boundEntityRefs[slot], structural);

  state.render.combatActors = actors;
  owner._detachDestroyedEntityMesh = () => assert.fail('the resident hull was detached');
  owner.rebuildShipMesh = () => assert.fail('the resident hull was rebuilt');
  syncRepresentativeCombatActors(state, owner);

  assert.equal(world.entityRefs[slot], packetActor);
  assert.equal(world.boundEntityRefs[slot], packetActor, 'the exact bind takes ownership of the retained mesh');
  assert.equal(world.meshRefs[slot], mesh);
  assert.equal(packetActor.view.root, mesh);
  assert.equal(mesh.parent, scene);
});

test('a packet promotion keeps its resident authored field rock ahead of the structural reply', async () => {
  const { native, state, scene, world, owner, view, publishPacket } = packetFixture();
  const lane = createSimHost();
  try {
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
    const initial = await lane.init({ profile: 'production', seed: 73311, scenarioContract });
    const recipe = adventureRockRecipe(1120000031);
    const radius = 28.97818414758208;
    const spec = {
      id: 87, pos: { x: 120, z: 30 }, radius,
      data: { ...recipe.data, placeTargetRadius: radius, fieldId: 'authored-test', oreHP: 80 },
    };
    const nativeRock = insertAsteroidFieldRock(lane.host.state, spec);
    const reply = await lane.tick({ tick: 1, steps: 0, ackEnd: initial.initRebuild?.end ?? 0 });
    const projection = reply.auxUpserts.find(row => row.id === nativeRock.id);
    assert.ok(projection);
    applyAsteroidFieldPresentationDelta(state, [projection]);
    const dormant = state.world.asteroidField.byId.get(nativeRock.id);
    assert.equal(hasExplicitAuthoredGeologyPresentation(dormant), true);
    const mesh = new Group();
    mesh.userData = {
      sfAdmittedOnce: true, authoredAssetState: 'authored', authoredGeologySkin: true,
      placeId: recipe.data.placeId, placeTargetRadius: radius,
      geologyTypeId: recipe.data.typeId, geologyTint: recipe.data.tint ?? null,
    };
    scene.add(mesh);
    owner._meshes.set(dormant.id, mesh);
    const previous = world.allocateEntity(dormant);
    assert.equal(owner._bindPresentationMesh(dormant, mesh), true);
    const live = promoteAsteroidFieldRock(lane.host.state, nativeRock.id, {
      spawnEntity: lane.host.runtime.spawn,
    }, 'ram');
    assert.ok(live);
    native.entities.set(live.id, live);
    native.entityList.push(live);
    native.tick++;
    publishPacket();
    const actor = view.byId.get(live.id);
    assert.ok(projection.fieldRockLife > 0);
    assert.equal(actor.fieldRockSourceLife, projection.fieldRockLife);
    assert.equal(actor.visualRecipe.key, recipe.key);
    const replacementLife = projection.fieldRockLife + 1;
    applyAsteroidFieldPresentationDelta(state, [{ ...projection, fieldRockLife: replacementLife }]);
    assert.equal(dormant.mesh, mesh, 'the projection reused the row and its mesh pointer');
    assert.equal(presentationMeshMatchesEntity(dormant, mesh, state), false);
    assert.equal(owner._canKeepPromotedFieldMesh({ ...actor, fieldRockSourceLife: replacementLife }, mesh), false);
    applyAsteroidFieldPresentationDelta(state, [projection]);
    assert.equal(owner._canKeepPromotedFieldMesh({ ...actor, radius: radius + 1 }, mesh), false);
    state.world.enterSerial = 1;
    assert.equal(owner._canKeepPromotedFieldMesh(actor, mesh), false);
    delete state.world.enterSerial;
    owner._contextLost = true;
    assert.equal(owner._canKeepPromotedFieldMesh(actor, mesh), false);
    owner._contextLost = false;
    owner._detachDestroyedEntityMesh = () => assert.fail('the resident rock was detached');
    syncRepresentativeCombatActors(state, owner);
    const current = world.handleForEntityId(live.id);
    assert.notEqual(current.generation, previous.generation);
    assert.equal(world.meshRefs[current.slot], mesh);
    assert.equal(world.boundEntityRefs[current.slot], actor);
    assert.equal(mesh.userData.presentationOccupantGeneration, live.occupantGeneration);
    assert.equal(mesh.visible, true);
    assert.equal(mesh.parent, scene);
    // A withheld dormant removal also cannot write an older pose into the now-live root.
    assert.equal(owner._syncWorldPresentationTableMeshes(), 0);

    // The next-wave reserve sees the accepted packet before the same dormant removal.
    state.run = { kind: 'survival', ruleset: SWARM_RULESET, arenaId: FOUNDRY_ARENA_ID, phase: 'draft', wave: 11 };
    state.entities.set(state.playerId, view.byId.get(state.playerId));
    assert.equal(foundryFieldGeologyStockRecipe(dormant)?.data.placeId, recipe.data.placeId);
    const wave = planWave({ arenaId: FOUNDRY_ARENA_ID, seed: 73311, wave: 12, mode: SWARM_RULESET });
    let reserveRows = null;
    owner._prepareFlightStockReserve = async (rows, mayStart, plannedWave, mayFinish) => {
      reserveRows = rows;
      assert.equal(mayStart(), true);
      assert.equal(mayFinish(), false);
      Object.assign(state.run, { phase: 'active', wave: plannedWave });
      assert.equal(mayStart(), true, 'active-wave refill keeps building in fixed slices');
      assert.equal(mayFinish(), true);
      state.run.wave++;
      assert.equal(mayFinish(), false, 'a late root from the previous wave is no longer admitted');
      return { missing: 0 };
    };
    await owner._warmFoundryNextWave(wave);
    assert.notEqual(reserveRows, null);
    const stock = reserveRows.find(row => row.exemplar.data.placeId === recipe.data.placeId);
    assert.equal(stock.fieldCount, 0, 'the stale dormant copy does not also consume a stock root');
    assert.equal(stock.residentCount, 0, 'the live packet already owns the kept root');
  } finally {
    lane.shutdown();
  }
});

test('a committed same-life Swarm refit publishes only its exact prepared loadout without a structural row', async () => {
  const { id, native, source, state, scene, mesh, world, owner, view, packetActor, ship, publishPacket }
    = packetFixture(SWARM_DEFAULT_HULL_ID);
  const { slotIndex, defId } = swarmPlaySetup({ seed: 7153, arenaId: 'helios_core' }).retryOpeningEquipment.gun;
  const fittings = [];
  fittings[slotIndex] = defId;
  const outgoingRecipe = packetActor.visualRecipe.key;
  mesh.userData.authoredAssetState = 'authored';
  mesh.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial()));
  const candidates = [];
  owner.vf = { build(snapshot) {
    assert.equal(snapshot.data.fittings[slotIndex], defId);
    assert.equal(snapshot.data.weapons[0].defId, defId);
    const replacement = new Group();
    replacement.userData.presentationShipRecipeKey = snapshot.visualRecipe.key;
    const mount = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    mount.name = snapshot.data.weapons[0].defId;
    replacement.add(mount);
    replacement.userData.requestAuthoredUpgrade = async (_renderer, _scene, options) => {
      assert.equal(options.admissionEntity, snapshot);
      assert.equal(options.deferBoundaryPublication, true);
      assert.equal(replacement.visible, false);
      replacement.userData.authoredAssetState = 'authored-prepared';
      replacement.userData.__publishPreparedAuthoredBoundary = () => {
        replacement.userData.authoredAssetState = 'authored';
        return true;
      };
    };
    candidates.push(replacement);
    return replacement;
  } };
  const touches = [];
  state.render.compileObjectPipelines = async () => ({ ready: true });
  state.render.touchSubjectExactTarget = (replacement, { isActive }) => new Promise(resolve => {
    assert.equal(replacement.userData.authoredAssetState, 'authored');
    assert.equal(replacement.visible, false);
    touches.push({ isActive, resolve });
  });
  const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  const commitFit = (next) => {
    Object.assign(source, ship(next));
    source.pos.y = 4;
    native.tick++;
    publishPacket();
    assert.equal(view.byId.get(id), packetActor);
    syncRepresentativeCombatActors(state, owner);
  };
  const assertOutgoingDraw = () => {
    assert.equal(state.entities.size, 0);
    assert.equal(packetActor.mesh, mesh);
    assert.equal(mesh.userData.boundCombatActorRecipeKey, outgoingRecipe);
    assert.equal(mesh.parent, scene);
    assert.equal(mesh.visible, true);
  };
  syncRepresentativeCombatActors(state, owner);
  const slot = world.getSlotForEntityId(id);
  commitFit(fittings);
  const first = owner._appearanceReplacements.get(id).completion;
  assert.equal(owner.rebuildShipMesh(id), first, 'a repeated reconcile joins the same recipe');
  await flush();
  assert.equal(touches.length, 1);
  assertOutgoingDraw();
  touches[0].resolve({ ok: false });
  assert.equal((await first).status, 'retained');
  await flush();
  assertOutgoingDraw();
  assert.equal(candidates[0].parent, null);

  assert.equal(owner._retryAppearanceReplacement(packetActor, mesh, Infinity), true);
  const cancelled = owner._appearanceReplacements.get(id).completion;
  await flush();
  assert.equal(touches.length, 2);
  commitFit([]);
  assert.equal(touches[1].isActive(), false);
  touches[1].resolve({ ok: true });
  assert.equal((await cancelled).status, 'retained');
  await flush();
  assert.equal(candidates[1].parent, null);
  assertOutgoingDraw();

  commitFit(fittings);
  const latest = owner._appearanceReplacements.get(id).completion;
  await flush();
  assert.equal(touches.length, 3);
  assertOutgoingDraw();
  touches[2].resolve({ ok: true });
  assert.equal((await latest).status, 'committed');
  const fitted = candidates[2];
  assert.equal(world.meshRefs[slot], fitted);
  assert.equal(packetActor.view.root, fitted);
  assert.equal(fitted.getObjectByName(defId)?.name, defId);
  assert.equal(fitted.userData.boundCombatActorRecipeKey, packetActor.visualRecipe.key);
  assert.equal(fitted.position.y, 4);
  assert.equal(fitted.visible, true);
  assert.equal(mesh.parent, null);
});
