import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { WeaponVfxPresenter, resolveWeaponRecipe } from '../src/render/weapons/index.js';

test('a projectile ribbon head is re-seated at the presented position every rendered frame', () => {
  const scene = new THREE.Scene();
  const state = {
    weaponVfxProjectiles: [], entities: new Map(), settings: { video: {}, accessibility: {} },
  };
  const presenter = new WeaponVfxPresenter({ scene, state });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, 80, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const shot = {
    type: 'projectile', alive: true, id: 31, occupantGeneration: 1, worldEpoch: 1, team: 0,
    pos: { x: 0, y: 0, z: 0 }, prevPos: { x: -1, y: 0, z: 0 }, latestPos: { x: 0, y: 0, z: 0 },
    vel: { x: 320, y: 0, z: 0 }, radius: 0.5, travelDistance: 100,
    visualRecipe: resolveWeaponRecipe('wpn_pulse_laser_m'),
  };
  state.weaponVfxProjectiles = [shot];

  const presented = [0, 0.9, 2.1, 3.8, 6.4];
  for (let frame = 0; frame < presented.length; frame++) {
    shot.pos.x = shot.latestPos.x = presented[frame];
    presenter.update(1 / 144, { state, camera, interpolationAlpha: frame % 2 ? 0.25 : 0.75, viewportHeight: 720 });
    const slot = presenter.ribbons.byEntity.get(shot.id);
    assert.ok(Number.isInteger(slot), 'pulse owns a ribbon wake');
    const base = slot * presenter.ribbons.segments * 3;
    assert.ok(Math.abs(presenter.ribbons.hist[base] - presented[frame]) < 1e-6,
      `frame ${frame}: ribbon head ${presenter.ribbons.hist[base]} != presented ${presented[frame]}`);
  }
  presenter.dispose();
});
