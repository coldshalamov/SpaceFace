import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { fittedGunSocketName } from '../src/data/playerGunMounts.js';
import { PersistentCombatBeamPool } from '../src/render/combat/persistentBeams.js';
import { fittedMuzzlePose } from '../src/render/weapons/clearedSocket.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';
import { WEAPON_SOCKET_NAME } from '../src/render/weapons/recipes.js';

const local = (x, z, out) => Object.assign(out, { x: x - 2000, z: z + 4000 });
function fixture() {
  const owner = { id: 7, prevPos: { x: 1998, y: 8, z: -4002 }, pos: { x: 2002, y: 12, z: -3998 } };
  const mesh = new THREE.Group();
  mesh.position.y = 10;
  const state = { playerId: 7, entities: new Map([[7, owner]]),
    render: { frameRecord: { fallbackAlpha: 0.5 }, meshes: new Map([[7, mesh]]) } };
  const tip = Object.freeze({ x: 2012, y: 14, z: -4006 });
  const helpers = { socketWorldPose: (_, name) => name === fittedGunSocketName(1) ? tip : null };
  return { state, helpers, mesh };
}

test('a clipped wing flash follows the displayed hull inside its fitted barrel at a floating origin', t => {
  const { state, helpers, mesh } = fixture();
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene(), state, helpers, toLocalXZ: local });
  t.after(() => presenter.dispose());
  const fire = { ownerId: 7, weaponId: 'wpn_pulse_laser_s', hardpointIdx: 1, muzzleFraction: 0.75 };
  presenter.handleFire(fire, { x: 2011, y: 15, z: -4002.5 }, 0);
  presenter.discharges.update(0, presenter._dischargePoseResolver, presenter._a11y());
  const source = presenter.discharges.slots.find(s => s.alive);
  assert.deepEqual([source.x, source.y, source.z], [9, 13, -4.5]);
  mesh.position.x += 3;
  mesh.rotation.y = Math.PI / 2;
  presenter.discharges.update(0.01, presenter._dischargePoseResolver, presenter._a11y());
  assert.ok(Math.hypot(source.x + 1.5, source.y - 13, source.z + 9) < 1e-5);
});

test('a cleared launch keeps its receipt when only the generic nose is loaded', t => {
  const { state, helpers } = fixture();
  helpers.socketWorldPose = (_, name) => name === WEAPON_SOCKET_NAME ? { x: 2012, y: 14, z: -4006 } : null;
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene(), state, helpers, toLocalXZ: local });
  t.after(() => presenter.dispose());
  const fire = { ownerId: 7, weaponId: 'wpn_pulse_laser_s', hardpointIdx: 1, muzzleFraction: 0.99 };
  presenter.handleFire(fire, { x: 2011.875, y: 13.875, z: -4006 }, 0);
  presenter.discharges.update(0, presenter._dischargePoseResolver, presenter._a11y());
  const source = presenter.discharges.slots.find(s => s.alive);
  assert.deepEqual([source.x, source.y, source.z], [11.875, 13.875, -6]);
});

test('a held beam clears steel, can retract fully, then recovers its own tip without moving the contact', t => {
  const { state, helpers } = fixture();
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 1 });
  t.after(() => pool.dispose());
  const scratch = { x: 0, y: 0, z: 0, rot: 0 };
  const resolve = e => fittedMuzzlePose(state, helpers, e.ownerId, e.slotIdx, e.muzzleFraction, scratch);
  const receipt = { beamKey: '7:1', ownerId: 7, hardpointIdx: 1, weaponId: 'beam',
    from: { x: 2011, y: 15, z: -4002.5 }, to: { x: 2050, y: 20, z: -4010 } };
  for (const [time, fraction, expected] of [
    [1, 0.75, [9, 13, -4.5]], [1.01, 0, [0, 10, 0]], [1.02, undefined, [12, 14, -6]],
  ]) {
    pool.upsert({ ...receipt, muzzleFraction: fraction }, time);
    pool.update(time, local, null, 0, resolve);
    const e = pool._entries[0];
    assert.deepEqual([e.quadAx, e.quadY, e.quadAz], expected);
    assert.deepEqual([e.quadBx, e.quadToY, e.quadBz], [50, 20, -10]);
  }
});
