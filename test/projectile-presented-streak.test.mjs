import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { WeaponVfxPresenter, resolveWeaponRecipe } from '../src/render/weapons/index.js';
import {
  COMBAT_DRAW_ROW as ROW,
  COMBAT_DRAW_PACKET_SCHEMA,
  createCombatDrawPacketWriter,
} from '../src/runtime/combatDrawPacket.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';
import {
  createProjectileDrawView,
  createProjectileDrawWriter,
  PROJECTILE_DRAW_SCOPE,
} from '../src/runtime/projectileDrawFrames.js';

function presenterHarness() {
  const scene = new THREE.Scene();
  const state = {
    weaponVfxProjectiles: [],
    entities: new Map(),
    settings: { video: {}, accessibility: {} },
  };
  const presenter = new WeaponVfxPresenter({ scene, state });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, 80, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return { scene, state, presenter, camera };
}

function committedPulse(x, { speed = 320, travel = 100 } = {}) {
  return {
    type: 'projectile', alive: true, id: 17, occupantGeneration: 1, worldEpoch: 1, team: 0,
    pos: { x, y: 0, z: 0 }, prevPos: { x: x - 2, y: 0, z: 0 }, latestPos: { x, y: 0, z: 0 },
    vel: { x: speed, y: 0, z: 0 }, radius: 0.5, travelDistance: travel,
    visualRecipe: resolveWeaponRecipe('wpn_pulse_laser_m'),
  };
}

function boltAttributes(scene) {
  const mesh = scene.getObjectByName('SF_WeaponEnergyBolts');
  assert.ok(mesh, 'energy bolt pool mesh exists');
  return {
    mesh,
    head: mesh.geometry.getAttribute('aBoltPos'),
    tail: mesh.geometry.getAttribute('aBoltPrev'),
    size: mesh.geometry.getAttribute('aBoltSize'),
  };
}

test('committed bolts use their presented position once and keep a fixed velocity streak', () => {
  const { scene, state, presenter, camera } = presenterHarness();
  const shot = committedPulse(40);
  state.weaponVfxProjectiles = [shot];
  const recipe = shot.visualRecipe;
  const expectedLength = speedLength(recipe, 320);

  for (const alpha of [0, 0.37, 1]) {
    presenter.update(1 / 60, { state, camera, interpolationAlpha: alpha, viewportHeight: 720 });
    const { mesh, head, tail, size } = boltAttributes(scene);
    assert.equal(mesh.count, 1);
    assert.equal(head.getX(0), 40, 'committed head does not receive a second interpolation');
    const streak = Math.hypot(head.getX(0) - tail.getX(0), head.getZ(0) - tail.getZ(0));
    assert.ok(Math.abs(streak - expectedLength) < 1e-5,
      `alpha ${alpha}: streak ${streak}, expected ${expectedLength}`);
    assert.equal(size.getX(0), 0, 'energy streak length comes from the presented tail, not frame smear');
  }
});

test('a fresh bolt streak is clamped to the distance travelled since spawn', () => {
  const { scene, state, presenter, camera } = presenterHarness();
  const shot = committedPulse(1.5, { travel: 1.5 });
  state.weaponVfxProjectiles = [shot];
  presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 720 });
  const { head, tail } = boltAttributes(scene);
  assert.equal(head.getX(0), 1.5);
  assert.ok(Math.abs(tail.getX(0)) < 1e-5,
    `tail clamps at the muzzle/spawn point, got ${tail.getX(0)}`);
  assert.ok(tail.getX(0) >= -1e-5, 'tail never extends behind the muzzle');

  shot.travelDistance = 0;
  shot.pos.x = shot.latestPos.x = 0;
  presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 720 });
  assert.equal(tail.getX(0), head.getX(0), 'zero travel leaves a zero-length streak');
});

test('a coalesced tick 10 to 13 packet plays continuous bounded projectile motion', () => {
  const view = createProjectileDrawView();
  const fill = createProjectileDrawWriter();
  const columns = { rows: new Float64Array(ROW.STRIDE), capacity: 1 };
  const shot = {
    type: 'projectile', alive: true, id: 21, occupantGeneration: 1, team: 0, radius: 0.5,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 60, y: 0, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_m', damageType: 'energy' },
  };
  const source = { tick: 10, entityList: [shot] };
  const publish = (tick, x) => {
    source.tick = tick;
    shot.pos.x = x;
    const counts = fill(source, columns);
    assert.equal(counts.rowCount, 1);
    assert.equal(view.apply({
      ...columns, ...counts, scope: PROJECTILE_DRAW_SCOPE,
      epoch: 1, sequence: tick, coverageTick: tick,
    }), true);
  };

  publish(10, 0);
  publish(13, 180);
  const entity = view.entities[0];
  assert.equal(entity.prevPos.x, 0, 'the coalesced packet keeps interpolation alive');
  assert.equal(entity.latestPos.x, 180);

  const positions = [];
  for (const alpha of [0, 1 / 3, 2 / 3, 1]) {
    view.presentSample(alpha, 0);
    positions.push(entity.pos.x);
  }
  assert.deepEqual(positions, [0, 60, 120, 180]);
  for (let i = 1; i < positions.length; i++) {
    assert.equal(positions[i] - positions[i - 1], 60, 'head advances evenly through the coalesced span');
  }

  view.presentSample(1, 0.2);
  assert.equal(entity.pos.x, 181, 'extrapolation uses the last velocity but is bounded to one tick');
});

function speedLength(recipe, speed) {
  return speed * recipe.flight.dashLength / 320;
}
