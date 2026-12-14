import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { collectEntityVitals } from '../scripts/lib/simWorkerHost.mjs';
import { createReadModel, applyEntityVitals } from '../src/sim/runtime/simReadModel.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { normalizeActivity } from '../src/ai/doctrine.js';
import { MOTHLIGHT, MOTH_ENEMY } from '../src/data/mothlight.js';
import { mothlight, mothlightPresentation } from '../src/systems/mothlight.js';
import { createMothlightVisualDriver, MOTHLIGHT_MOTION_NODES } from '../src/render/mothlightVisuals.js';
import { scissorwake, scissorwakePresentation } from '../src/systems/scissorwake.js';
import { SCISSORWAKE } from '../src/data/scissorwake.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { applySpecialistCounterplay } from '../src/ai/specialistCounterplay.js';
import { createScissorwakeVisualDriver, SCISSORWAKE_MOTION_NODES, SCISSORWAKE_ASSET_ID } from '../src/render/scissorwakeVisuals.js';
import { secondRinse, secondRinsePresentation } from '../src/systems/secondRinse.js';
import { SECOND_RINSE, localToWorld, blueSheetLocal } from '../src/data/secondRinse.js';
import { createSecondRinseVisualDriver } from '../src/render/secondRinseVisuals.js';
import { redKite, redKiteCourierSpec, redKitePresentation } from '../src/systems/redKite.js';
import { RED_KITE, RED_KITE_START } from '../src/data/redKite.js';
import { redKiteGateFrame } from '../src/characters/redKiteRules.js';
import { createRedKiteVisualDriver, RED_KITE_MOTION_NODES } from '../src/render/redKiteVisuals.js';
import { makeShipEntitySpec, ships } from '../src/systems/ships.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { towlineTable, towlineCrewPresentation } from '../src/systems/towlineTable.js';
import { TOWLINE_TABLE, TOWLINE_MEMBERS } from '../src/data/towlineTable.js';
import { createTowlineTableVisualDriver, TOWLINE_MOTION_NODES } from '../src/render/towlineTableVisuals.js';
import { readFileSync } from 'node:fs';
import { setPresentationAdmission, PRESENTATION_ADMISSION } from '../src/core/presentationAdmission.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { BORROWED_VOICE } from '../src/data/borrowedVoice.js';
import { borrowedVoice, borrowedVoicePresentation } from '../src/systems/borrowedVoice.js';
import { createBorrowedVoiceVisualDriver, BORROWED_VOICE_FAN_NODES,
  BORROWED_VOICE_RECEIVER_NODE } from '../src/render/borrowedVoiceVisuals.js';

const dt = 1 / 60;
const roundTrip = value => JSON.parse(JSON.stringify(value));

function worker(t, owner, native = null) {
  const physics = { name: 'physics', init() { this._sg02 = native; } };
  const sim = createSimulation({ seed: 10, systems: [physics, owner] });
  t.after(() => { sim.dispose(); native?.dispose?.(); });
  const state = sim.state;
  Object.assign(state, { mode: 'flight', tick: 120, simTime: 2 });
  state.settings.gameplay.physicsBackend = native ? 'rapier-dynamic' : 'legacy';
  return { sim, state, system: sim.registry.get(owner.name) };
}

// Only spawn identity and pose are seeded here. In particular an ordinary page
// entity has no native physics body, worker owner, or encounter memory.
function page(t, workerState) {
  const model = createReadModel(), shadow = new Map(), scene = new THREE.Scene();
  const state = { mode: 'flight', entities: model.entities, render: { scene },
    world: { currentSectorId: workerState.world.currentSectorId, frameOrigin: { x: 0, z: 0 } } };
  function mount(source, names, metadata, createDriver, prepare = null) {
    const root = new THREE.Group();
    Object.assign(root.userData, metadata);
    for (const name of names) { const node = new THREE.Group(); node.name = name; root.add(node); }
    prepare?.(root);
    scene.add(root);
    const { id, type, alive, occupantGeneration, data, pos, rot, vel, radius } = source;
    const live = { id, type, alive, occupantGeneration, data: roundTrip(data), pos: { ...pos },
      rot, vel: { ...vel }, radius, mesh: root };
    model.entities.set(id, live);
    const driver = createDriver(root, live);
    assert.ok(driver, 'the authored driver mounted');
    t.after(() => driver.dispose());
    return { root, live, draw() { driver.update(live, state.simTime, {}, state); } };
  }
  function clock(ahead = 0) {
    state.tick = workerState.tick + ahead;
    state.simTime = workerState.simTime + ahead * dt;
  }
  function publish() {
    clock();
    applyEntityVitals(model, roundTrip(collectEntityVitals(workerState, shadow)));
  }
  // Capture the retiring vitals while the actor still has a receiver. A dead
  // row is discarded by the game and no longer accepts driver updates.
  function publishBeforeRemoval(system) {
    const helpers = system.helpers;
    system.helpers = { ...helpers, removeEntity(...args) { publish(); return helpers.removeEntity(...args); } };
  }
  return { state, mount, clock, publish, publishBeforeRemoval };
}

function checkFrame(source, view, field, mirror, read, maxAge = 3) {
  const raw = source[field];
  assert.ok(typeof raw === 'string' && raw.length <= 4096);
  assert.equal(view.live[field], raw);
  assert.equal(Object.prototype.propertyIsEnumerable.call(source, field), false, 'omitted by the entity save walk');
  const { state, clock } = mirror;
  clock(maxAge);
  const current = read(state, view.live);
  assert.equal(current.tick, state.tick);
  if ('simTime' in current) assert.equal(current.simTime, state.simTime);
  clock(maxAge + 1);
  assert.equal(read(state, view.live), null, 'stale');
  clock(-1);
  assert.equal(read(state, view.live), null, 'from the future');
  clock();
  assert.equal(read(state, { ...view.live, occupantGeneration: source.occupantGeneration + 1 }), null);
  assert.equal(read(state, { ...view.live, id: source.id + 1 }), null);
}

test('worker Mothlight lights the false lamp and opens the real iris on the page, then goes quiet', async t => {
  const native = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const { sim, state, system } = worker(t, mothlight, native);
  state.world.currentSectorId = MOTHLIGHT.sectorId;
  const player = sim.spawn({ type: 'ship', team: 0, hull: 1000, mass: 40, radius: 4, pos: { x: 400, z: 0 },
    physicsBody: { schemaVersion: 1, shape: 'ball', dynamic: true, radius: 4, mass: 40, inertiaY: 80 }, data: {} });
  state.playerId = player.id; player.isPlayer = true;
  const spec = makeEnemySpawnSpec(MOTHLIGHT.enemyId, 5, { x: 0, z: 0 });
  Object.assign(spec.data.ai, { activity: normalizeActivity({ kind: 'attack_run', startedTick: 0 }),
    roe: 'weapons_free', motive: 'industrial_interdiction', engagementTrigger: 'mothlight_lane',
    zoneId: 'visual:mothlight', approachTelegraph: MOTH_ENEMY.telegraph.line, noFireResponseWindowS: 1 });
  spec.data.encounter = { id: 'visual:mothlight' };
  const tender = sim.spawn(spec), row = system.bind(tender, 'visual');
  const untilCharged = phase => {
    for (let i = 0; i < 300; i++) {
      native.syncFromEntities(state.entityList); native.step(dt, state.tick);
      state.tick++; state.simTime = state.tick * dt;
      system.update(dt, state);
      if (row.phase === phase && state.tick - row.phaseStartTick >= MOTHLIGHT.chargeTicks / 2) return;
    }
    assert.fail(`Mothlight stayed in ${row.phase}`);
  };
  const mirror = page(t, state);
  const main = mirror.mount(tender, MOTHLIGHT_MOTION_NODES, { mothlightAuthoredSource: {
    assetId: 'SF_SHIP_MOTHLIGHT_TENDER', file: 'assets/ships/release/parts/wholeships/mothlight.glb' } },
  createMothlightVisualDriver);
  untilCharged('false_charge');
  const lamp = system._find(row.key, row.falseLampId);
  const glow = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ emissiveIntensity: 6 }));
  glow.material.name = 'Material_Emissive_Amber';
  const light = mirror.mount(lamp, [], { mothlightAuthoredSource: {
    assetId: 'SF_PROP_MOTHLIGHT_LAMP', file: 'assets/ships/release/parts/wholeships/mothlight_lamp.glb' } },
  createMothlightVisualDriver, root => root.add(glow));
  mirror.publish();
  checkFrame(lamp, light, 'mothlightMotionFrame', mirror, mothlightPresentation);
  light.draw(); main.draw();
  assert.ok(glow.material.emissiveIntensity > 0 && glow.material.emissiveIntensity < 6);
  const iris = main.root.getObjectByName('MOTION_MOTHLIGHT_IRIS_1');
  assert.equal(iris.rotation.y, 0);
  untilCharged('true_charge');
  mirror.publish();
  checkFrame(tender, main, 'mothlightMotionFrame', mirror, mothlightPresentation);
  light.draw(); main.draw();
  assert.equal(glow.material.emissiveIntensity, 0);
  assert.ok(iris.rotation.y > .1);
  sim.bus.emit('entity:killed', { id: tender.id, killerId: player.id, type: tender.type, pos: tender.pos });
  mirror.publish(); main.draw();
  assert.equal(main.live.mothlightMotionFrame, null);
  assert.equal(iris.rotation.y, 0);
  glow.geometry.dispose(); glow.material.dispose();
});

test('worker Scissorwake winds the spool and opens the page blades after introduction, then clears', t => {
  const native = { tick: 771, _simTick: 120, records: new Map() };
  const { sim, state, system } = worker(t, scissorwake, native);
  system.deserialize({ introduced: true });
  const player = sim.spawn({ type: 'ship', mass: 28, radius: 8, hull: 100, pos: { x: 0, z: 0 }, data: {} });
  const anchor = sim.spawn({ type: 'asteroid', mass: 640, radius: 8, hull: 100, pos: { x: 120, z: 0 }, data: {} });
  const cutter = sim.spawn(makeEnemySpawnSpec(SCISSORWAKE.enemyId, 5, { x: 60, z: 70 }));
  state.playerId = player.id; player.isPlayer = true; ensureCombatState(state);
  const attachments = createAttachmentService({ state, bus: sim.bus, catalog: createCombatCatalog(),
    helpers: { combatPhysics: { createAttachment: spec => ({ id: spec.attachmentId }), cutAttachment: () => true } } });
  const line = attachments.create({ defId: 'tether_standard', ownerId: player.id, targetId: anchor.id,
    sourceWorld: { x: 0, z: 0 }, targetWorld: { x: 120, z: 0 } });
  assert.ok(line.ok);
  const mirror = page(t, state);
  const view = mirror.mount(cutter, SCISSORWAKE_MOTION_NODES, { scissorwakeAuthoredSource: {
    assetId: SCISSORWAKE_ASSET_ID, file: 'assets/ships/release/parts/wholeships/scissorwake.glb' } },
  createScissorwakeVisualDriver);
  const attackLine = { origin: { x: 60, z: 70 }, dir: { x: 0, z: -1 },
    range: SCISSORWAKE.passRangeWu, halfWidth: SCISSORWAKE.bladeRadiusWu };
  sim.bus.emit('ai:doctrinePhase', { doctrineId: SCISSORWAKE.doctrineId, entityId: cutter.id,
    phase: 'spool_cue', tick: state.tick, targetId: player.id, attackLine });
  applySpecialistCounterplay({ state, specialist: cutter, enemyId: SCISSORWAKE.enemyId,
    tick: state.tick, doctrinePhase: 'spool_cue', attachments,
    doctrine: { phaseStartedTick: state.tick, cutterAttachmentId: line.attachment.id, attackLine } });
  state.tick += SCISSORWAKE.windupTicks / 2; state.simTime = state.tick * dt;
  native._simTick = state.tick;
  native.records.set(cutter.id, { entity: cutter, body: { handle: 42 }, _postStepReadTick: native.tick,
    proxyId: cutter.physicsBody.collisionProxyManifest.id, revision: cutter.physicsBody.revision });
  system.update(dt, state); mirror.publish();
  checkFrame(cutter, view, 'scissorwakeMotionFrame', mirror, scissorwakePresentation);
  view.draw();
  const blade = view.root.getObjectByName('MOTION_SCISSORWAKE_BLADE_PORT');
  const spool = view.root.getObjectByName('MOTION_SCISSORWAKE_SPOOL');
  assert.ok(blade.rotation.y > .1 && Math.abs(spool.rotation.z) > .1);
  system.newGame();
  mirror.publish(); view.draw();
  assert.equal(view.live.scissorwakeMotionFrame, null);
  assert.equal(blade.rotation.y, 0);
  assert.equal(Math.abs(spool.rotation.z), 0);
});

test('worker Second Rinse claps crooked on contact, turns between ticks and resets on sector exit', t => {
  const { sim, state, system } = worker(t, secondRinse);
  state.world.currentSectorId = SECOND_RINSE.sectorId;
  const player = sim.spawn({ type: 'ship', radius: 8, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const skiff = system.place();
  const mirror = page(t, state);
  const view = mirror.mount(skiff, [], {}, createSecondRinseVisualDriver);
  const blue = view.root.getObjectByName('second-rinse-blue-sheet');
  const step = point => {
    Object.assign(player.pos, localToWorld(skiff.pos, skiff.rot, point));
    state.tick += 6; state.simTime = state.tick * dt;
    system.update(6 * dt, state); mirror.publish();
  };
  step({ x: 0, z: 110 });
  view.draw();
  const rest = blue.rotation.x;
  const corners = blueSheetLocal(state.simTime + 6 * dt, 'open');
  step({ x: (corners[0].x + corners[2].x) / 2, z: (corners[0].z + corners[2].z) / 2 });
  assert.equal(state.secondRinse.flag, 'crooked');
  checkFrame(skiff, view, 'secondRinseMotionFrame', mirror, secondRinsePresentation, 8);
  assert.equal(secondRinsePresentation(mirror.state, view.live).clapAt, state.simTime);
  mirror.clock(5); view.draw();
  assert.ok(blue.rotation.x > rest && blue.rotation.x < rest + .6, 'the clap is in progress');
  mirror.publishBeforeRemoval(system);
  sim.bus.emit('sector:exit', { sectorId: SECOND_RINSE.sectorId });
  view.draw();
  assert.equal(view.live.secondRinseMotionFrame, null);
  assert.equal(blue.rotation.x, rest);
});

test('worker Red Kite banks on applied torque and opens both clamps on an accepted gate', t => {
  const native = { tick: 1, _simTick: 120, records: new Map() };
  const { sim, state, system } = worker(t, redKite, native);
  sim.registry.get('physics')._diag = { backend: 'rapier-dynamic', sg02Ready: true };
  state.world.currentSectorId = RED_KITE.sectorId;
  system.deserialize({ ...system.serialize(), lineUsed: true });
  const player = sim.spawn({ type: 'ship', radius: 8, pos: RED_KITE_START, data: { shipId: 'ship_hornet' } });
  state.playerId = player.id;
  const courier = sim.spawn(redKiteCourierSpec());
  const record = { entity: courier, body: { handle: 42 }, effectiveInertiaY: courier.flightModel.inertia,
    appliedForce: { x: 0, y: 0, z: 0 }, appliedTorque: { y: courier.flightModel.inertia * RED_KITE.yawAccel } };
  native.records.set(courier.id, record);
  const mirror = page(t, state);
  const view = mirror.mount(courier, RED_KITE_MOTION_NODES, { redKiteAuthoredSource: {
    assetId: RED_KITE.assetId, file: 'assets/ships/release/parts/wholeships/red_kite.glb' } },
  createRedKiteVisualDriver);
  const step = ticks => {
    state.tick += ticks; state.simTime = state.tick * dt;
    native._simTick = state.tick; record._postStepReadTick = ++native.tick;
    system.update(dt, state); mirror.publish(); view.draw();
  };
  step(1);
  const start = system.start();
  assert.ok(start.ok, start.reason);
  step(RED_KITE.countdownTicks);
  const flap = view.root.getObjectByName('MOTION_RED_KITE_FLAP');
  assert.ok(flap.rotation.x > 0);
  const gate = redKiteGateFrame(0);
  for (const offset of [-10, 10]) {
    courier.pos.set(gate.pos.x + gate.nx * offset, 0, gate.pos.z + gate.nz * offset);
    step(1);
  }
  checkFrame(courier, view, 'redKiteMotionFrame', mirror, redKitePresentation);
  assert.equal(redKitePresentation(mirror.state, view.live).handoffReceipt.gateIndex, 0);
  step(21);
  const port = view.root.getObjectByName('MOTION_RED_KITE_CLAMP_PORT');
  const starboard = view.root.getObjectByName('MOTION_RED_KITE_CLAMP_STARBOARD');
  assert.ok(port.rotation.x < 0 && starboard.rotation.x > 0);
  sim.bus.emit('sector:exit', { sectorId: RED_KITE.sectorId });
  mirror.publish(); view.draw();
  assert.equal(view.live.redKiteMotionFrame, null);
  assert.equal(Math.abs(flap.rotation.x) + Math.abs(port.rotation.x) + Math.abs(starboard.rotation.x), 0);
});

test('worker Towline Table closes Mara’s jaws on a live joint and parks them on crew loss', t => {
  const handles = new Map(), native = { tick: 900, _simTick: 120, records: new Map() };
  const physics = { name: 'physics', init() {
    this._sg02 = native; this._diag = { backend: 'rapier-dynamic', sg02Ready: true };
  } };
  const sim = createSimulation({ seed: 806, systems: [ships, spawnBudget, physics, npcJobsRuntime, towlineTable],
    helpers: { combatPhysics: {
      createAttachment({ attachmentId }) {
        const handle = { id: attachmentId }; handles.set(attachmentId, handle); return handle;
      },
      cutAttachment: ({ attachmentId }) => handles.delete(attachmentId),
      getAttachmentTelemetry: ({ attachmentId }) => handles.get(attachmentId) || null,
    } } });
  t.after(() => sim.dispose());
  const state = sim.state, system = sim.registry.get('towlineTable');
  Object.assign(state, { mode: 'flight', tick: 120, simTime: 2 });
  state.world.currentSectorId = TOWLINE_TABLE.sectorId;
  sim.registry.get('ships').newGame();
  state.missions = { completedLog: [{ type: 'salvage_retrieval', success: 1, count: 1, totalCr: 0 }] };
  state.playerId = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, pos: { x: 0, z: 330 }, fittings: [] })).id;
  sim.spawn({ type: 'station', team: 2, pos: { x: 0, z: 0 }, radius: 40, mass: 1e9, hull: 1e9,
    physicsBody: { schemaVersion: 1, dynamic: false, shape: 'ball', radius: 40, mass: 1e9 },
    data: { stationId: TOWLINE_TABLE.stationId, dockRadius: 110 } });
  system.update(dt, state);
  const member = TOWLINE_MEMBERS.find(m => m.id === 'mara');
  const crew = system._find(member.id), load = system._find(member.id, 'cleanup');
  const mirror = page(t, state);
  const view = mirror.mount(crew, TOWLINE_MOTION_NODES.mara, { towlineAuthoredSource: {
    assetId: member.assetId, file: 'assets/ships/release/parts/wholeships/towline_mara.glb' } },
  createTowlineTableVisualDriver);
  for (const entity of state.entityList) {
    native.records.set(entity.id, { entity, body: { handle: entity.id + 10 }, _postStepReadTick: native.tick,
      proxyId: entity.physicsBody?.collisionProxyManifest?.id, revision: entity.physicsBody?.revision || 0 });
  }
  const result = getCombatKernel(system.ctx).attachments.create({ defId: 'attachment_massline',
    ownerId: crew.id, targetId: load.id, sourceWorld: crew.pos, targetWorld: load.pos });
  assert.ok(result.ok, result.reason);
  state.tick++; state.simTime = state.tick * dt;
  system.update(dt, state); mirror.publish();
  checkFrame(crew, view, 'towlineMotionFrame', mirror, towlineCrewPresentation);
  const frame = towlineCrewPresentation(mirror.state, view.live);
  assert.equal(frame.attachmentId, result.attachment.id);
  assert.deepEqual(frame.lineEndpoints.target, { x: load.pos.x, z: load.pos.z });
  mirror.clock(2); view.draw();
  const jaw = view.root.getObjectByName('MOTION_TOWLINE_JAW_PORT');
  assert.ok(jaw.rotation.y > 0);
  sim.bus.emit('entity:killed', { id: crew.id, type: crew.type, pos: crew.pos, killerId: state.playerId });
  mirror.publish(); view.draw();
  assert.equal(view.live.towlineMotionFrame, null);
  assert.equal(jaw.rotation.y, 0);
});

test('worker Borrowed Voice moves both receiver and ring between signal samples and parks on loss', t => {
  const native = { tick: 880, _simTick: 120, records: new Map() };
  const { sim, state, system } = worker(t, borrowedVoice, native);
  state.world.currentSectorId = BORROWED_VOICE.sectorId;
  state.world.alienEcology = { revelation: BORROWED_VOICE.revelation };
  const center = sectorLocalToGlobalForSector(BORROWED_VOICE.center, BORROWED_VOICE.sectorId);
  state.playerId = sim.spawn({ type: 'ship', radius: 1, mass: 12, hull: 100,
    pos: { x: center.x + 3, z: center.z - 6 }, data: {} }).id;
  system.update(dt, state);
  const ring = system._find('ring'), recorder = system._find('a');
  recorder.pos.set(ring.pos.x + 7, 0, ring.pos.z); recorder.rot = Math.PI;
  for (const entity of state.entityList) {
    if (entity.data?.persistenceOwner !== BORROWED_VOICE.owner) continue;
    setPresentationAdmission(entity, PRESENTATION_ADMISSION.ready);
    native.records.set(entity.id, { entity, body: { handle: entity.id + 40 }, _postStepReadTick: native.tick,
      proxyId: entity.physicsBody.collisionProxyManifest?.id, revision: entity.physicsBody.revision });
  }
  const mirror = page(t, state);
  function instrument(key, source, name) {
    const path = new URL(`../assets/ships/motions/borrowed-voice-${key}.motion.json`, import.meta.url);
    const bank = JSON.parse(readFileSync(path, 'utf8'));
    const view = mirror.mount(source, bank.bindings.map(b => b.node), { borrowedVoiceAuthoredSource: {
      assetId: source.data.authoredAssetId, file: `assets/ships/release/parts/wholeships/borrowed_voice_${key}.glb` } },
    createBorrowedVoiceVisualDriver, root => {
      for (const { node, restPose } of bank.bindings) {
        const pivot = root.getObjectByName(node);
        pivot.position.fromArray(restPose.translation); pivot.quaternion.fromArray(restPose.rotation);
      }
    });
    const pivot = view.root.getObjectByName(name);
    return { ...view, pivot, rest: pivot.quaternion.clone(), source };
  }
  const views = [instrument('a', recorder, BORROWED_VOICE_RECEIVER_NODE),
    instrument('ring', ring, BORROWED_VOICE_FAN_NODES[0])];
  state.tick += Math.ceil(BORROWED_VOICE.sampleSeconds / dt);
  native._simTick = state.tick;
  state.simTime = state.tick * dt; system.update(dt, state);
  state.tick++; state.simTime = state.tick * dt; system.update(dt, state);
  mirror.publish();
  for (const view of views) {
    checkFrame(view.source, view, 'borrowedVoiceMotionFrame', mirror, borrowedVoicePresentation);
    assert.ok(borrowedVoicePresentation(mirror.state, view.live).quality > .9);
    mirror.clock(2); view.draw();
    assert.ok(view.pivot.quaternion.angleTo(view.rest) > .01);
    sim.bus.emit('entity:killed', { id: view.source.id, type: view.source.type, pos: view.source.pos, killerId: state.playerId });
    mirror.publish(); view.draw();
    assert.equal(view.live.borrowedVoiceMotionFrame, null);
    assert.ok(view.pivot.quaternion.angleTo(view.rest) < 1e-6);
  }
});
