import { impulseCharges } from '../src/systems/impulseCharges.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { clearShieldContacts, shieldStrikeRecord } from '../src/render/weapons/shieldContacts.js';
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createAttachmentService } from '../src/combat/attachments.js';
import { serializeCombatState } from '../src/combat/persistence.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { beginFrameRecord, sealFrameRecord } from '../src/render/presentedFrameRecord.js';
import { createDisplaySample } from '../src/render/snapshotFence.js';
import { vfx } from '../src/render/vfx.js';
import { createCommittedLineView, fillCommittedLine, visualLineMount } from '../src/runtime/combatLineFrames.js';
import { save } from '../src/save/saveSystem.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const dt = 1 / 60;

function latch(before = null) {
  const state = createGameState(47);
  const ship = { id: 1, occupantGeneration: 1, type: 'ship', alive: true, radius: 14,
    pos: { x: 0, z: 0 }, rot: 0, vel: { x: 0, z: 0 }, mass: 28, flags: {}, data: { defId: 'ship_wasp' } };
  const rock = { id: 2, occupantGeneration: 2, type: 'asteroid', alive: true, radius: 18,
    pos: { x: 150, z: 0 }, rot: 0.5, vel: { x: 0, z: 0 }, mass: 640, collides: true,
    flags: { persistent: true }, data: { typeId: 'ast_common_rock' } };
  state.playerId = ship.id;
  state.mode = 'flight';
  state.entityList.push(ship, rock);
  for (const body of state.entityList) state.entities.set(body.id, body);
  buildStepSpatialQuery(state);
  state.input.aimWorld = { ...rock.pos };
  state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
  const bus = createBus();
  const helpers = { player: () => ship, combatPhysics: {
    createAttachment: input => ({ id: input.attachmentId }), getAttachmentTelemetry: () => null,
  } };
  ensureCombatState(state);
  const catalog = createCombatCatalog();
  const attachments = createAttachmentService({ state, catalog, helpers, bus });
  const registry = { get: name => name === 'actions' || name === 'combat' ? { kernel: { attachments, catalog } } : null };
  const system = Object.create(tetherGameplay);
  system.init({ state, bus, helpers, registry });
  before?.({ state, ship, rock, bus, helpers });
  system.update(dt, state);
  state.input.actions.tetherFire = false;
  system.update(dt, state);
  assert.equal(state.player.tether.targetId, rock.id);
  return { state, ship, rock, bus, helpers, attachments, system };
}

function reload(state, rock) {
  const data = structuredClone({ tether: state.player.tether, combat: serializeCombatState(state) });
  const oldId = rock.id;
  state.entities.delete(oldId);
  rock.id += 10;
  rock.occupantGeneration++;
  state.entities.set(rock.id, rock);
  const remap = new Map([[String(oldId), rock.id]]);
  const saver = Object.assign(Object.create(save), { state });
  state.player.tether = data.tether;
  saver._restoreCombat(data.combat, remap);
  saver._restorePlayerTetherReference(data.combat, remap);
  assert.equal(state.player.tether.targetId, rock.id);
}

// Read the centre of the cord's first/last vertex pair actually submitted, in world units.
// The grains and the bite follow the cord in the same draw.
function drawnEnd({ mesh, centerline }, last, origin) {
  const geo = mesh.geometry;
  assert.ok(mesh.visible && mesh.parent && geo.drawRange.start === 0 && geo.drawRange.count > centerline.segments * 6);
  const i = last ? centerline.segments * 6 - 2 : 0;
  const p = geo.attributes.position;
  assert.equal(geo.attributes.aAlong.getX(geo.index.getX(i)), last ? 1 : 0);
  assert.equal(geo.attributes.aAlong.getX(geo.index.getX(i + 1)), last ? 1 : 0);
  return new THREE.Vector3().fromBufferAttribute(p, geo.index.getX(i))
    .lerp(new THREE.Vector3().fromBufferAttribute(p, geo.index.getX(i + 1)), 0.5)
    .applyMatrix4(mesh.matrixWorld).add(new THREE.Vector3(origin.x, 0, origin.z));
}

test('six seconds of a latched swing stay bolted to the displayed winch and stone through a jump and Continue', t => {
  const { state, ship, rock, bus, helpers } = latch();
  // Caught a second ago, so the hook has long landed.
  state.combat.attachments.byId[state.player.tether.attachmentId].createdTick = -60;
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 5000);
  camera.position.set(0, 250, 0);
  state.render = { scene: new THREE.Scene(), camera, viewport: { height: 1080 }, combatLine: createCommittedLineView() };
  const fx = Object.create(vfx);
  fx.init({ state, bus, helpers });
  const table = createRenderTable({ capacity: 16, shared: false });
  const reader = createRenderTableReader(table);
  const writer = createRenderTableWriter(table, { groups: { tether: fillCommittedLine } });
  const world = createPresentationWorld(), display = createDisplaySample();
  t.after(() => { display.dispose(); fx.destroy(); });
  let maxShip = 0, maxRock = 0;
  for (let i = 0; i < 360; i++) {
    if (i === 120) {
      state.world.frameOrigin = { x: 500, z: -400 };
      state.world.frameOriginSeq++;
      camera.position.set(-450, 20, 600);
    }
    if (i === 240) reload(state, rock);
    const epoch = i < 240 ? 1 : 2;
    const time = i * dt;
    state.simTime = time;
    state.tick = i;
    ship.pos.x = 5 * i; ship.pos.z = Math.sin(time) * 35;
    ship.rot = time * 2;
    rock.pos.x = ship.pos.x + 150 * Math.cos(time * 2);
    rock.pos.z = ship.pos.z + 150 * Math.sin(time * 2);
    rock.rot = time * 5 + 0.5;
    writer.writeTick(state, i, time, i * 1000 * dt);
    const { snapshot } = reader.read(i);
    world.updateFromEntities(state.entityList);
    world.applySharedPoseTable(snapshot, true, reader);
    display.publish(world, time, epoch, { active: true, tableReader: reader, snapshot });
    const view = state.render.combatLine;
    assert.ok(view.applyTable(reader.latest({}).slot, epoch) && view.tether?.active);
    const elapsed = i === 0 || i === 120 || i === 240 ? 0 : dt;
    const alpha = display.sample(Math.max(0, time - dt * 0.75));
    const frame = beginFrameRecord(state, alpha, display);
    camera.lookAt(ship.pos.x - frame.origin.x, 0, ship.pos.z - frame.origin.z);
    camera.updateMatrixWorld();
    sealFrameRecord(state, camera);
    fx.update(elapsed);
    const cable = fx._tetherCable;
    assert.ok(cable.wasActive && cable.mesh.visible, 'latched frame ' + i);
    const vertices = cable.mesh.geometry.attributes.position;
    const widthAt = station => {
      const left = new THREE.Vector3().fromBufferAttribute(vertices, station * 2);
      const right = new THREE.Vector3().fromBufferAttribute(vertices, station * 2 + 1);
      const across = right.clone().sub(left);
      const ray = camera.position.clone().sub(left.lerp(right, 0.5));
      assert.ok(Math.abs(across.dot(ray.clone().normalize())) < 0.001, 'the ribbon faces the eye even in Chase');
      return { world: across.length(), angular: across.length() / ray.length() };
    };
    const { segments } = cable.centerline;
    assert.ok(Math.abs(widthAt(segments >> 1).world - 2 * cable.profile.coreHalfWidth) < 0.001);
    const ends = [widthAt(0).angular, widthAt(segments).angular];
    assert.ok(Math.max(...ends) / Math.min(...ends) < 1.7,
      'the near end stays about as fine on screen as the far one, even in Chase');
    const a = frame.presented(ship.id, {}), b = frame.presented(rock.id, {});
    const mouth = visualLineMount(ship, null, true);
    const tow = new THREE.Vector3(mouth.x, mouth.y, mouth.z)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), -a.rot).add(new THREE.Vector3(a.x, 0, a.z));
    const joint = state.combat.attachments.byId[state.player.tether.attachmentId];
    const bite = new THREE.Vector3(joint.targetAnchorLocal.x, 0, joint.targetAnchorLocal.z)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), -b.rot).add(new THREE.Vector3(b.x, 0, b.z));
    const da = drawnEnd(cable, false, frame.origin).distanceTo(tow);
    const db = drawnEnd(cable, true, frame.origin).distanceTo(bite);
    assert.ok(da <= 0.01 && db <= 0.01, 'frame ' + i + ' ship ' + da + ' rock ' + db);
    maxShip = Math.max(maxShip, da); maxRock = Math.max(maxRock, db);
  }
  t.diagnostic('360/360 drawn, max distance in WU, ship ' + maxShip + ', rock ' + maxRock);

  // A pool-owned rock can leave a posed root in the scene after losing its
  // display row. Bridge three frames, then use today's committed body.
  const gap = createDisplaySample();
  t.after(() => gap.dispose());
  const view = state.render.combatLine, line = fx._tetherCable;
  const origin = state.world.frameOrigin;
  const last = drawnEnd(line, true, origin);
  rock.mesh = new THREE.Group();
  state.render.scene.add(rock.mesh);
  Object.assign(rock.mesh.userData, { presentationEntityId: rock.id,
    presentationOccupantGeneration: rock.occupantGeneration, sfPoseWriteSeq: 1 });
  for (let i = 1; i <= 4; i++) {
    ship.pos.x += 10; rock.pos.x += 10;
    writer.writeTick(state, ++state.tick, state.simTime += dt, state.tick * dt * 1000);
    view.applyTable(reader.latest({}).slot, 2);
    beginFrameRecord(state, 1, gap, 0, dt);
    fx.update(0);
    const end = drawnEnd(line, true, origin);
    const want = i <= 3 ? last : view.tether.targetAnchor;
    assert.ok(end.distanceTo(want) <= 2, 'missing display frame ' + i);
  }
  const beforeCut = drawnEnd(line, false, origin);
  state.player.tether.active = false;
  writer.writeTick(state, ++state.tick, state.simTime += dt, state.tick * dt * 1000);
  view.applyTable(reader.latest({}).slot, 2);
  fx.update(dt);
  assert.ok(!line.wasActive && line.mesh.visible, 'the tail is on its way home');
  assert.ok(drawnEnd({ mesh: line.mesh, centerline: line.running }, false, origin).distanceTo(beforeCut) <= 2, 'release stays at the winch');
});


function flight(t, settings = {}) {
  const fx = Object.create(vfx), events = [];
  const h = latch(({ state, bus, helpers }) => {
    // Complete the fixture's joint port so the real attachment service can cut.
    helpers.combatPhysics.cutAttachment = input => input.attachmentId === input.physicsHandle.id;
    state.simTime = 1;
    state.tick = 60;
    state.settings = { video: {}, accessibility: {}, ...settings };
    state.render = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(50, 1, .1, 5000) };
    for (const name of ['attached', 'latched', 'broken', 'released', 'releaseRated', 'latchDenied']) {
      bus.on('tether:' + name, () => events.push(name));
    }
    fx.init({ state, bus, helpers });
    t.after(() => fx.destroy());
  });
  const { state, system, rock, ship } = h;
  function step(cut = false) {
    state.tick++;
    state.simTime += dt;
    state.input.actions.tetherCut = cut;
    system.update(dt, state);
    state.input.actions.tetherCut = false;
    fx._updateTetherCable(dt);
  }
  function swing() {
    const radius = state.player.tether.restLength + 24;
    for (let i = 1; i <= 32; i++) {
      const a = i * dt;
      rock.pos.x = ship.pos.x + radius * Math.cos(a);
      rock.pos.z = ship.pos.z + radius * Math.sin(a);
      rock.vel.x = -radius * Math.sin(a);
      rock.vel.z = radius * Math.cos(a);
      rock.rot += dt;
      step();
    }
    assert.equal(state.player.tether.phase, 'loaded');
  }
  return { ...h, fx, events, step, swing };
}

test('a loaded cut hands the stuck charge and one wake to the first shield contact', t => {
  const { state, bus, fx, events, ship, rock, swing, step } = flight(t, { video: { particleQuality: 'low' } });
  const bomb = { id: 9, type: 'charge', alive: true, radius: 1, rot: 0,
    pos: { x: rock.pos.x + rock.radius, z: rock.pos.z }, vel: { x: 0, z: 0 },
    data: { ownerId: ship.id, chargeId: 'charge_standard', spawnedAt: 0 } };
  state.entities.set(bomb.id, bomb);
  state.entityList.push(bomb);
  buildStepSpatialQuery(state);
  const charges = Object.assign(Object.create(impulseCharges), { state, bus, _stickScratch: [] });
  charges._tryStick(bomb, bomb.data, state);
  swing();
  charges._tickCharges(dt, state);
  const cable = fx._tetherCable, origin = { x: 0, z: 0 };
  const ends = [false, true].map(last => drawnEnd(cable, last, origin));
  step(true);
  const wake = fx._apexFlare, chain = fx._masslineChainReadout.record;
  assert.deepEqual(events, ['attached', 'latched', 'broken', 'released', 'releaseRated']);
  assert.equal(wake.ending, 'loaded');
  assert.ok(!cable.wasActive && wake.active && wake.chain === chain);
  for (const [i, end] of ends.entries()) {
    assert.ok(Math.hypot(wake.ends[i].x - end.x, wake.ends[i].y - end.y, wake.ends[i].z - end.z) < .001,
      'the flash starts on the drawn end');
  }
  assert.equal(bomb.data.hostId, rock.id);
  assert.ok(bomb.data.armed);
  fx._t += .08;
  fx._updateApexFlare(.08);
  assert.equal(wake.axis, Math.atan2(rock.vel.z, rock.vel.x));
  assert.ok(wake.slot.recipe.color.equals(cable.mesh.material.uniforms.uRopeColor.value[0]));
  const paths = wake.mesh.geometry.getAttribute('iPath');
  assert.equal(Array.from({ length: wake.mesh.count }, (_, i) => paths.getX(i)).filter(kind => kind === 4).length, 2);
  assert.ok(wake.mesh.count <= wake.batch.capacity);
  assert.equal(chain.nodeCount, 1);
  const victim = { ...ship, id: 21, team: 1, occupantGeneration: 7,
    vel: { x: 0, z: 0 }, data: { combatProfileId: 'combat_profile_standard_ship' },
    hull: 100, hullMax: 100, shield: 10000, shieldMax: 10000, flags: {} };
  const normal = { x: Math.cos(wake.axis), z: Math.sin(wake.axis) };
  const pos = { x: rock.pos.x + normal.x * rock.radius, z: rock.pos.z + normal.z * rock.radius };
  victim.pos = { x: pos.x + normal.x * victim.radius, z: pos.z + normal.z * victim.radius };
  state.entities.set(victim.id, victim);
  state.entityList.push(victim);
  clearShieldContacts(victim.id);
  const combatSystem = Object.create(combat), consequences = Object.create(collisionConsequences);
  combatSystem.init({ state, bus, helpers: {}, registry: { get: () => null } });
  consequences.init({ state, bus, helpers: {}, registry: { get: id => id === 'combat' ? combatSystem : null } });
  t.after(() => { consequences.destroy?.(); combatSystem.destroy?.(); clearShieldContacts(victim.id); });
  const solver = Object.assign(Object.create(physics), { bus, _sg02ImpactOptionsScratch: {}, _pairMaterialScratch: {} });
  solver._emitOneSg02Impact(state, { aId: rock.id, bId: victim.id, aGeneration: rock.occupantGeneration,
    bGeneration: victim.occupantGeneration, causalActorId: rock.id, impulse: 5000,
    preSolveClosingSpeed: Math.hypot(rock.vel.x, rock.vel.z), pos, normal }, consequences);
  fx._updateApexFlare(dt);
  assert.equal(shieldStrikeRecord(victim.id)?.cursor, 1);
  assert.equal(chain.nodeCount, 2);
  assert.ok(Math.hypot(chain.xs[1] - pos.x, chain.zs[1] - pos.z) < .001);
  assert.ok(!wake.active && !wake.mesh.visible && chain.thrownId == null);
});

test('a hot tow shows the real burn boundary through a worker handoff, slack, a cut and a cold re-grab', t => {
  const { state, fx, ship, rock } = flight(t, { accessibility: { motionReduce: true, flashReduce: true } });
  const table = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(table, { groups: { tether: fillCommittedLine } });
  const reader = createRenderTableReader(table);
  const view = createCommittedLineView();
  const read = (gap, committed, cracked = true) => {
    Object.assign(rock, { type: 'prop', hull: cracked ? 9978 : 10000, hullMax: 10000 });
    rock.data.hazardTotem = 'fire';
    rock.pos.x = ship.pos.x + gap;
    state.render.combatLine = committed ? view : null;
    if (committed) {
      writer.writeTick(state, ++state.tick, state.simTime += dt, state.tick * dt * 1000);
      view.applyTable(reader.latest({}).slot, 1);
      // The slower page mirror still has an asteroid. The delivered line wins.
      rock.type = 'asteroid';
      delete rock.data.hazardTotem;
    }
    fx._updateTetherCable(dt);
    return fx._tetherCable.mesh.material.uniforms.uRopeHeat.value.toArray();
  };
  const cool = read(160, false, false);
  assert.ok(Math.abs(cool[0] - 28 / 160) < 1e-6 && cool[1] === 0);
  assert.deepEqual(read(160, true), [cool[0], 1]);
  state.player.tether.restLength = 240;
  assert.ok(read(132, true)[0] > 0, 'a little cold line remains at the safe edge');
  assert.deepEqual(read(131, true), [0, 1], 'slack cannot shield a close pilot');
  state.player.tether.active = false;
  writer.writeTick(state, ++state.tick, state.simTime += dt, state.tick * dt * 1000);
  view.applyTable(reader.latest({}).slot, 1);
  fx._updateTetherCable(dt);
  assert.equal(view.tether, null);
  state.player.tether.active = true;
  writer.writeTick(state, ++state.tick, state.simTime += dt, state.tick * dt * 1000);
  view.applyTable(reader.latest({}).slot, 1);
  fx._updateTetherCable(dt);
  assert.deepEqual(fx._tetherCable.mesh.material.uniforms.uRopeHeat.value.toArray(), [-1, 0]);
});

test('the travelling highlight is driven by the live stored swing, and stops on a release', t => {
  const { state, fx, step } = flight(t);
  step();
  const cable = fx._tetherCable, flow = cable.mesh.material.uniforms.uRopeFlow.value;
  const start = flow.x;
  state.player.tether.strainGlow = 0.74;
  fx._updateTetherCable(dt);
  assert.equal(flow.y, 0, 'the plain cable has no companion to conduct the pulse');
  state.player.pointerBond.awake = true;
  fx._updateTetherCable(dt);
  assert.equal(flow.y, 0.74);
  assert.ok(flow.x > start);
  state.player.tether.strainGlow = 0;
  fx._updateTetherCable(dt);
  assert.equal(flow.y, 0, 'the wavefront immediately follows a loss of charge');
  state.player.tether.strainGlow = 1;
  fx._updateTetherCable(dt);
  assert.equal(flow.y, 1);
  step(true);
  assert.ok(cable.mesh.visible && !cable.wasActive);
  assert.equal(flow.y, 0, 'the tail on its way home carries no charge');
});

test('a held Rope follows the current pilot without borrowing a build or moving under reduced motion', t => {
  const { state, fx, step } = flight(t, { video: { motionReduce: true } });
  const rope = fx._tetherCable.ropeFrame;
  const reel = 'rigger_long_reel_rank';
  state.player.pilot = { nodes: ['rigger_long_reel', 'rigger_crane'], fitted: { [reel]: 1 } };
  step();
  assert.equal(rope.reelRank, 0, 'the sleeping companion leaves a bare cable');
  state.player.pointerBond.awake = true;
  fx._updateTetherCable(dt);
  assert.deepEqual([rope.reelRank, rope.crane], [2, true], 'legacy reach is a floor');
  state.player.pilot.fitted[reel] = 3;
  fx._updateTetherCable(dt);
  assert.equal(rope.reelRank, 3);
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active',
    pilot: { nodes: [reel, 'rigger_hummingbird', 'rigger_cheese_wire'] } };
  state.player.tether.phase = 'slack';
  fx._updateTetherCable(dt);
  assert.deepEqual([rope.reelRank, rope.crane, rope.hummingbird, rope.wire, rope.cutting],
    [1, false, true, true, false]);
  state.player.tether.phase = 'loaded';
  fx._updateTetherCable(dt);
  assert.ok(rope.cutting);
  assert.deepEqual([rope.drift, rope.travel], [0, 0]);
  state.run.pilot.nodes.length = 0;
  fx._updateTetherCable(dt);
  assert.deepEqual([rope.reelRank, rope.hummingbird, rope.wire, rope.cutting], [0, false, false, false]);
});

test('slack opens the hook, then an empty cast cannot manufacture another throw', t => {
  const { state, fx, rock, step, events } = flight(t);
  rock.pos.x = state.player.tether.restLength * .7;
  step();
  const nick = fx._tetherCable.mesh.material.uniforms.uRopeNick;
  assert.equal(nick.value[0], -1, 'a slack catch has no load for a light to announce');
  step(true);
  assert.equal(fx._apexFlare.ending, 'detach');
  assert.equal(fx._masslineChainReadout.record.active, false);
  rock.pos.x = 100000;
  buildStepSpatialQuery(state);
  state.input.actions.tetherFire = true;
  step();
  assert.equal(events.at(-1), 'latchDenied');
  assert.equal(events.filter(e => e === 'released').length, 1);
  assert.ok(!fx._tetherCable.wasActive && fx._apexFlare.ending === 'detach');
});

test('an authority snap leaves six broken tips and no flying chain', t => {
  const { state, fx, attachments, ship, swing } = flight(t);
  swing();
  assert.ok(Number.isFinite(fx._tetherCable.nickAge), 'the load coming on sent a nick of light down the line');
  attachments.cut(state.player.tether.attachmentId, ship.id, 'overload');
  fx._t += .04;
  fx._updateApexFlare(.04);
  assert.equal(fx._apexFlare.ending, 'snap');
  assert.equal(fx._apexFlare.mesh.count, 6);
  assert.ok(!fx._tetherCable.mesh.visible && !fx._masslineChainReadout.record.active);
});

for (const mode of ['recapture', 'reuse', 'delete', 'restart', 'expiry']) {
  test('a loaded wake loses ownership on ' + mode, t => {
    const { state, fx, bus, rock, ship, attachments, swing, step } = flight(t);
    swing();
    step(true);
    assert.ok(fx._apexFlare.active && fx._masslineChainReadout.record.active);
    if (mode === 'expiry') {
      state.tick = rock.carry.expiresTick;
      fx._t += 4;
    }
    if (mode === 'reuse') rock.occupantGeneration++;
    if (mode === 'delete') state.entities.delete(rock.id);
    if (mode === 'restart') bus.emit('game:newGame', {});
    if (mode === 'recapture') {
      assert.ok(attachments.create({ defId: 'tether_standard', ownerId: ship.id, targetId: rock.id }).ok);
    }
    fx._updateApexFlare(dt);
    assert.ok(!fx._apexFlare.active && !fx._masslineChainReadout.record.active);
  });
}

for (const [name, settings, motion, flash] of [
  ['motion', { video: { motionReduce: true } }, 0, 1],
  ['flash', { accessibility: { flashReduce: true } }, 1, .56],
]) {
  test('a loaded release retains the bite and strain shape with reduced ' + name, t => {
    const { fx, state, rock, step, swing } = flight(t, settings);
    state.player.pointerBond.awake = true;
    const cable = fx._tetherCable;
    rock.pos.x = state.player.tether.restLength * .6;
    for (let i = 0; i < 40; i++) step();
    assert.ok(Math.abs(cable.bow) > 6, 'slack hangs in an arc');
    const grains = cable.ropeFrame.travel;
    swing();
    assert.ok(cable.mesh.visible && Math.abs(cable.bow) < 1.2, `load pulls it straight (${cable.bow})`);
    assert.equal(cable.ropeFrame.travel > grains, !!motion, 'the loose grains hang still when motion is reduced');
    assert.equal(cable.mesh.material.uniforms.uRopeNick.value[0], -1, 'no light runs down it in either mode');
    assert.equal(cable.mesh.material.uniforms.uRopeFlow.value.y, 0, 'no travelling crest either');
    step(true);
    fx._t += .06;
    fx._updateApexFlare(.06);
    const wake = fx._apexFlare, u = wake.batch.material.uniforms;
    assert.ok(wake.mesh.count > 0 && wake.mesh.count <= wake.batch.capacity);
    const paths = wake.mesh.geometry.getAttribute('iPath');
    for (let i = 0; i < wake.mesh.count; ++i) assert.notEqual(paths.getX(i), 4, 'no recoil flash');
    assert.deepEqual([wake.ending, u.uMotion.value, u.uFlash.value], ['loaded', motion, flash]);
  });
}
