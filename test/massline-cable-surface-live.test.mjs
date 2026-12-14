import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createAttachmentService } from '../src/combat/attachments.js';
import { serializeCombatState } from '../src/combat/persistence.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { modelTruthRopeEnd, modelTruthRowForEntity } from '../src/data/modelTruth.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { beginFrameRecord, sealFrameRecord } from '../src/render/presentedFrameRecord.js';
import { createDisplaySample } from '../src/render/snapshotFence.js';
import { vfx } from '../src/render/vfx.js';
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';
import { save } from '../src/save/saveSystem.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const dt = 1 / 60;

function latch() {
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
  state.spatialHash = { queryRadius(x, z, r, out) { out.push(ship, rock); } };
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
  system.update(dt, state);
  state.input.actions.tetherFire = false;
  system.update(dt, state);
  assert.equal(state.player.tether.targetId, rock.id);
  return { state, ship, rock, bus, helpers };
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

// Read the centre of the first/last vertex pair actually submitted, in world units.
function drawnEnd(mesh, last, origin) {
  const geo = mesh.geometry;
  assert.ok(mesh.visible && mesh.parent && geo.drawRange.count > 0);
  const i = geo.drawRange.start + (last ? geo.drawRange.count - 2 : 0);
  const p = geo.attributes.position;
  assert.equal(geo.attributes.aAlong.getX(geo.index.getX(i)), last ? 1 : 0);
  assert.equal(geo.attributes.aAlong.getX(geo.index.getX(i + 1)), last ? 1 : 0);
  return new THREE.Vector3().fromBufferAttribute(p, geo.index.getX(i))
    .lerp(new THREE.Vector3().fromBufferAttribute(p, geo.index.getX(i + 1)), 0.5)
    .applyMatrix4(mesh.matrixWorld).add(new THREE.Vector3(origin.x, 0, origin.z));
}

test('six seconds of a latched swing stay bolted to the displayed tow fitting and stone through a jump and Continue', t => {
  const { state, ship, rock, bus, helpers } = latch();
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
  const row = modelTruthRowForEntity(rock);
  const scale = rock.radius / row.gameplay.entityRadius;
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
    state.render.interpolationAlpha = alpha;
    const frame = beginFrameRecord(state, alpha, display, elapsed, dt);
    camera.lookAt(ship.pos.x - frame.origin.x, 0, ship.pos.z - frame.origin.z);
    camera.updateMatrixWorld();
    sealFrameRecord(state, camera);
    fx.update(elapsed);
    const cable = fx._tetherCable;
    assert.ok(cable.wasActive && cable.mesh.visible, 'latched frame ' + i);
    const vertices = cable.mesh.geometry.attributes.position;
    const left = new THREE.Vector3().fromBufferAttribute(vertices, 0);
    const right = new THREE.Vector3().fromBufferAttribute(vertices, 1);
    const across = right.clone().sub(left);
    const ray = camera.position.clone().sub(left.lerp(right, 0.5)).normalize();
    assert.ok(Math.abs(across.length() - 2 * cable.profile.coreHalfWidth) < 0.001);
    assert.ok(Math.abs(across.dot(ray)) < 0.001, 'the ribbon faces the eye even in Chase');
    const a = frame.presented(ship.id, {}), b = frame.presented(rock.id, {});
    const socket = modelTruthRopeEnd({ ...ship, pos: a, rot: a.rot });
    const tow = new THREE.Vector3(socket.x, socket.y, socket.z);
    const bite = new THREE.Vector3(row.bounds.min[0], 0, row.bounds.center[2]).multiplyScalar(scale)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), -b.rot).add(new THREE.Vector3(b.x, 0, b.z));
    for (const mesh of [cable.mesh, cable.glow]) {
      const da = drawnEnd(mesh, false, frame.origin).distanceTo(tow);
      const db = drawnEnd(mesh, true, frame.origin).distanceTo(bite);
      assert.ok(da <= 2 && db <= 2, 'frame ' + i + ' ship ' + da + ' rock ' + db);
      maxShip = Math.max(maxShip, da); maxRock = Math.max(maxRock, db);
    }
  }
  t.diagnostic('360/360 drawn, max distance in WU, ship ' + maxShip + ', rock ' + maxRock);

  // A pool-owned rock can leave a posed root in the scene after losing its
  // display row. Bridge three frames, then use today's committed body.
  const gap = createDisplaySample();
  t.after(() => gap.dispose());
  const view = state.render.combatLine, mesh = fx._tetherCable.mesh;
  const origin = state.world.frameOrigin;
  const last = drawnEnd(mesh, true, origin);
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
    const end = drawnEnd(mesh, true, origin);
    const want = i <= 3 ? last : view.tether.targetAnchor;
    assert.ok(end.distanceTo(want) <= 2, 'missing display frame ' + i);
  }
  const beforeCut = drawnEnd(mesh, false, origin);
  state.player.tether.active = false;
  writer.writeTick(state, ++state.tick, state.simTime += dt, state.tick * dt * 1000);
  view.applyTable(reader.latest({}).slot, 2);
  fx.update(dt);
  assert.ok(!fx._tetherCable.wasActive && fx._tetherCable.fade < 1);
  assert.ok(drawnEnd(mesh, false, origin).distanceTo(beforeCut) <= 2, 'release stays at the stern');
});
