import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { makeEntity } from '../src/core/entity.js';
import { packNozzleCommand, readNozzleCommand } from '../src/core/flight/nozzleCommand.js';
import { writePhysicsControl } from '../src/core/physicsAuthority.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { applyRenderTableRow } from '../src/sim/runtime/simFacade.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { sideJetDemand } from '../src/render/vfx/sideJets.js';
import { attachRetroMounts } from '../src/render/thruster/retroMounts.js';
import { releaseMuleLift, updateMuleLift } from '../src/render/ships/muleLift.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';

function craft(defId = 'ship_mule') {
  return makeEntity({ id: 1, alive: true, type: 'ship', data: { defId }, radius: 10, mass: 24,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 100, hullMax: 100,
    physicsBody: { schemaVersion: 1, radius: 10, mass: 24, inertiaY: 48, dynamic: true, revision: 0 } });
}

test('the full-force Hornet and hard Shiv carve survive the same word as a fine drift trim', () => {
  for (const lateral of [0, .25, 63.75, 64, 65, 160, 192, 280, 686]) for (const sign of [-1, 1]) {
    const value = lateral * sign;
    const word = packNozzleCommand({ lateral: value, main: 160, yaw: -12, manual: { lateral: value },
      pilotBrake: true }, 'drive_gravimetric_s');
    const a = readNozzleCommand(word, 0);
    assert.equal(a.main, 160);
    assert.equal(a.yaw, -12);
    assert.equal(a.pilotBrake, true);
    assert.ok(Math.abs(a.lateral - value) <= (lateral <= 192 ? 0 : 2.5));
  }
});

test('last native command follows the matching life through the render slot, including zero and arrest', async () => {
  const ship = craft(), row = craft();
  ship._flightFrame = { driveId: 'drive_reaction_m', manualLocal: { lateral: 68 }, acceleration: { z: 68 } };
  const state = { tick: 0, entities: new Map([[1, ship]]), playerId: 1, input: { moveX: -1 } };
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const table = createRenderTable({ capacity: 2 });
  const writer = createRenderTableWriter(table), reader = createRenderTableReader(table);
  const step = () => {
    owner.step(1 / 60, ++state.tick);
    writer.writeTick(state, state.tick, state.tick / 60, 1000);
    const { slot } = reader.latest();
    assert.ok(applyRenderTableRow(row, slot.rows, 0));
    assert.equal(row.hull, 100);
    return row._nozzleControl;
  };
  const command = (z, yaw, source = 'player-flight-v3', mode = 'assisted') =>
    writePhysicsControl(ship, { source, mode, force: { x: 0, z: z * 24 }, torque: { y: yaw * 48 } });
  try {
    owner.syncFromEntities([ship]);
    command(68, 0);
    assert.equal(sideJetDemand(step(), 68, -1), 1);
    assert.equal(row._nozzleControl.driveId, 'drive_reaction_m');
    command(68, 0);
    command(-34, 0, 'sg06-ai-maneuver');
    assert.equal(step().lateral, -34);
    command(0, 0);
    assert.equal(sideJetDemand(step(), 68, 1), 0);
    command(68, 0);
    command(0, 0, 'hitstun_free', 'tumbling');
    assert.equal(step().disabled, true);
    command(0, -8, 'hitstun', 'tumbling');
    assert.equal(step().yaw, -8);
    assert.equal(row._nozzleControl.arrest, true);
    assert.equal(row._nozzleControl.lateral, 0);
    assert.equal(step().disabled, true);
    row.occupantGeneration = 99;
    assert.equal(applyRenderTableRow(row, reader.latest().slot.rows, 0), false);
  } finally { owner.dispose(); }
});

test('pressure shoes share a fixed metal mesh and have outward sockets on the measured flanks', () => {
  const hull = new THREE.Group();
  hull.add(new THREE.Mesh(new THREE.BoxGeometry(1.6, .3, .8)));
  const assembly = attachRetroMounts(hull, { isPlayer: true, data: { defId: 'ship_kestrel' } });
  assert.ok(assembly.getObjectByName('Pressure_Shoes').isMesh);
  for (const end of ['Bow', 'Stern']) for (const side of [-1, 1]) {
    const socket = assembly.getObjectByName('SOCKET_RCS_' + end + (side < 0 ? '_Port' : '_Starboard'));
    assert.equal(socket.userData.forward[2], side);
    assert.ok(Math.abs(socket.position.z - .416 * side) < 1e-6);
  }
});

test('Mule lift hardware stows outside Foundry, turns only under power and releases on reuse', () => {
  const ship = craft(), tracker = createShipMicroMotionTracker();
  const root = new THREE.Group(), hull = root.userData.hull = new THREE.Group();
  root.add(hull);
  ship.vel.x = 150;
  ship._nozzleControl = { main: 80, lateral: 0, yaw: 0, reverse: 0 };
  let t = 0;
  const present = (arenaId, playerId = 1) => tracker.updateCraftMicroMotion(ship, root, t += 1 / 60, 1 / 60, { arenaId, playerId });
  present(null);
  const shaft = hull.getObjectByName('Mule_Lift_Shaft'), hot = shaft.children[0];
  assert.equal(shaft.rotation.z, -Math.PI / 2);
  assert.equal(hot.visible, false);
  present(FOUNDRY_ARENA_ID);
  assert.equal(hot.visible, true);
  assert.ok(Math.abs(shaft.rotation.z + 28 * Math.PI / 180) < 1e-6);
  ship._nozzleControl.main = 0;
  present(FOUNDRY_ARENA_ID);
  assert.ok(shaft.rotation.z < -.4);
  for (let i = 0; i < 65; i++) present(FOUNDRY_ARENA_ID);
  assert.ok(Math.abs(shaft.rotation.z) < .001);
  ship._nozzleControl.disabled = true;
  present(FOUNDRY_ARENA_ID);
  assert.equal(hot.visible, false);
  present(FOUNDRY_ARENA_ID, 7);
  assert.equal(hull.getObjectByName('Mule_Lift_Shaft'), undefined);
});

test('Mule lift follows the moving core and clears the ventral plate throughout its sweep', () => {
  const hull = new THREE.Group(), kit = new THREE.Group(), core = new THREE.Group();
  core.name = 'MOTION_HULL_CORE';
  kit.scale.setScalar(1.72 / 17.387744);
  hull.add(kit);
  kit.add(core);
  const rec = {};
  updateMuleLift(rec, hull, craft(), {}, 1 / 60);
  const { fixed, shaft, hot } = rec.lift;
  assert.equal(fixed.parent.id, core.id);
  const plateY = -kit.scale.x; // The authored ventral plate is one source unit below the origin.
  hull.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  let seated = 0;
  const brackets = fixed.geometry.attributes.position;
  for (let i = 0; i < brackets.count; i++) {
    point.fromBufferAttribute(brackets, i).applyMatrix4(fixed.matrixWorld);
    if (point.y > plateY) {
      assert.ok(point.x > .14 && point.x < .34 && Math.abs(point.z) > .14 && Math.abs(point.z) < .30);
      seated++;
    }
  }
  assert.ok(seated > 0);
  for (let angle = -90; angle <= 0; angle++) {
    shaft.rotation.z = THREE.MathUtils.degToRad(angle);
    hull.updateMatrixWorld(true);
    for (const mesh of [shaft, hot]) {
      const positions = mesh.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
        assert.ok(point.y < plateY && point.y > -.19, 'lift must fit between the plate and clearance limit');
      }
    }
  }
  releaseMuleLift(rec);
  assert.equal(core.children.length, 0);
});

test('the contacted shoulder dips with the lever while accepted player zero stays quiet', () => {
  const ship = craft(), tracker = createShipMicroMotionTracker(), root = new THREE.Group();
  root.add(root.userData.hull = new THREE.Group());
  tracker.updateCraftMicroMotion(ship, root, 1, 1 / 60, { playerId: 1 });
  const rec = tracker.peekRecord(1);
  const hit = (z, dv) => tracker.onImpact({ bId: 1, normal: { x: 1, z: 0 }, dp: 2400,
    pos: { x: -10, z }, appliedPlayerDeltaV: dv });
  hit(6, 0);
  assert.equal(rec.flinchVelPitch, 0);
  hit(0, 28);
  assert.equal(rec.flinchVelRoll, 0);
  hit(6, 28);
  assert.ok(rec.flinchVelRoll > 0);
  hit(-6, 28);
  assert.equal(rec.flinchVelRoll, 0);
  for (let i = 0; i < 30; i++) hit(-6, 40);
  assert.equal(rec.flinchVelRoll, -8);
  assert.equal(rec.impactVelYaw, 0);
});
