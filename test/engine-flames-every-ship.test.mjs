// Every drawn ship gets its engine flame, however many there are, from the same draws.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { FamilyProductionFleet } from '../src/render/thruster/systems/familyFleet.js';
import { listThrusterRecipePacks } from '../src/render/thruster/recipes/registry.js';

const A11Y = { reducedMotion: false, reducedFlash: false, lowQuality: false, qualityTier: 'high' };

test('two hundred thrusting ships all light, with no more draws than ten', () => {
  const scene = new THREE.Scene();
  const fleet = new FamilyProductionFleet(THREE, {});
  fleet.attachToScene(scene);
  const profileId = listThrusterRecipePacks()[0].profileId;
  const fly = (count) => {
    fleet.beginFrame(A11Y);
    fleet.beginAdmitPhase();
    for (let id = 1; id <= count; id++) {
      const ship = fleet.retainShip(id, profileId, false) || fleet.admitShip(id, profileId, false);
      assert.ok(ship, `ship ${id} has a slot`);
      fleet.setShipSockets(ship, [{ x: id, y: 0, z: 0, ax: -1, ay: 0, az: 0 }], 1);
      fleet.setShipDrive(ship, { drive: 0.8, throttle: 0.8 });
    }
    return fleet.endFrame(1 / 60);
  };
  const draws = () => {
    let n = 0;
    scene.traverseVisible((o) => { if (o.isMesh && o.count > 0) n++; });
    return n;
  };
  try {
    fly(10);
    fly(10);
    const few = draws();
    const diag = fly(200);
    fly(200);
    assert.equal(diag.saturated, 0);
    assert.equal(diag.socketsWritten, 200);
    const { pool } = fleet.familyPlume(profileId);
    const lit = new Set(pool.slots.filter((s) => s.alive).map((s) => s.offset[0] | 0));
    assert.ok(lit.size >= 199, `flames stand at ${lit.size} places`);
    assert.ok(few > 0);
    assert.equal(draws(), few);
  } finally {
    fleet.dispose();
  }
});

// A crowd that outgrows a family's buffers: the bigger plume takes a while to compile, and the
// flames already burning must not go out while it does.
test('flames keep burning while a bigger plume compiles, then every ship has one', async () => {
  const scene = new THREE.Scene();
  let done;
  const fleet = new FamilyProductionFleet(THREE, {
    admitSubjectPipelines: () => new Promise((resolve) => { done = resolve; }),
  });
  fleet.attachToScene(scene);
  const profileId = listThrusterRecipePacks()[0].profileId;
  const fly = (count) => {
    fleet.beginFrame(A11Y);
    for (let id = 1; id <= count; id++) fleet.retainShip(id, profileId, false);
    fleet.beginAdmitPhase();
    for (let id = 1; id <= count; id++) {
      const ship = fleet.acquireShip(id, profileId, false);
      fleet.setShipSockets(ship, [{ x: id, y: 0, z: 0, ax: -1, ay: 0, az: 0 }], 1);
      fleet.setShipDrive(ship, { drive: 0.8, throttle: 0.8 });
    }
    fleet.endFrame(1 / 60);
  };
  const lit = () => {
    const plume = fleet.familyPlume(profileId);
    const { pool } = plume;
    assert.ok(scene.children.includes(plume.group) && plume.group.visible, 'the drawing plume is in the scene');
    return new Set(pool.slots.filter((s) => s.alive).map((s) => s.offset[0] | 0)).size;
  };
  try {
    fly(10);
    const small = fleet.familyPlume(profileId);
    fly(200);
    fly(200);
    assert.ok(fleet.familyPlume(profileId) === small, 'the old plume draws until the new one is ready');
    assert.ok(lit() >= 9, 'the flames it had still burn');
    done();
    await Promise.resolve();
    fly(200);
    assert.ok(fleet.familyPlume(profileId) !== small);
    assert.ok(lit() >= 199, `flames stand at ${lit()} places`);
  } finally {
    fleet.dispose();
  }
});
