import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SAUCER_DRIVE, SAUCER_ID } from '../src/data/saucer.js';
import { installSaucerDrive } from '../src/render/ships/saucerDrive.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { vfx } from '../src/render/vfx.js';

function fixture(t, shared) {
  const root = new THREE.Group(), hull = new THREE.Group(), body = new THREE.Group();
  root.add(hull);
  hull.add(body);
  body.name = 'MOTION_HULL_CORE';
  const source = shared || new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  if (!shared) installIllustratedSurface(source);
  const lens = new THREE.Mesh(new THREE.BufferGeometry(), source);
  lens.name = 'LOD0_MOTION_HULL_CORE_Hull';
  const rim = new THREE.Mesh(lens.geometry, source);
  rim.name = 'LOD0_MOTION_HULL_CORE_Lights_Cyan';
  body.add(lens, rim);
  const entity = { id: 1, isPlayer: true, data: { defId: SAUCER_ID }, type: 'ship',
    alive: true, flags: {}, boost: {}, rot: 0, vel: { x: 0, z: 0 } };
  let motionTicks = 0;
  root.userData.updateAuthoredMotion = () => { motionTicks++; };
  const owned = [];
  installSaucerDrive(root, hull, entity, owned);
  installSaucerDrive(root, hull, entity, owned);
  const field = body.getObjectByName('Saucer pressure field');
  assert.equal(body.children.length, 3);
  assert.equal(field.material.forceSinglePass, true);
  assert.ok(field.geometry.index.count / 3 <= 600);
  assert.deepEqual(owned, [lens.material, rim.material, field.material]);
  t.after(() => {
    for (const mat of owned) mat.dispose();
    if (!shared) { source.map.dispose(); source.dispose(); }
    lens.geometry.dispose();
  });
  const tick = (now, a11y) => root.userData.updateAuthoredMotion(entity, now, a11y);
  return { entity, source, field, lens, rim, tick, ticks: () => motionTicks, ...field.material.uniforms };
}

test('one shared caustic mesh and independent, headlight-responsive paint on each disc', t => {
  const a = fixture(t), b = fixture(t, a.source);
  assert.equal(a.field.geometry, b.field.geometry);
  assert.notEqual(a.lens.material, b.lens.material);
  assert.equal(a.lens.material.map, a.source.map);
  assert.notEqual(a.lens.material.customProgramCacheKey(), a.source.customProgramCacheKey());
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  a.lens.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vDiscPanel = position\.xz/);
  assert.match(shader.fragmentShader, /getSpotLightInfo\(/, 'preserve the illustrated headlight pass');
  assert.match(shader.fragmentShader, /sfDiscLine\(arch/);
  assert.equal(shader.uniforms.uDiscLoad, a.uDiscLoad);
  assert.notEqual(shader.uniforms.uDiscLoad, b.uDiscLoad);
  assert.equal(a.uDiscLife.value.w, 1, 'preview phase follows the turntable until the live clock arrives');
});

test('the broken lens and its pressure field share a reversible port-aft failure', t => {
  const { tick, entity, lens, uDiscScar } = fixture(t);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  lens.material.onBeforeCompile(shader);
  assert.ok(shader.uniforms.uDiscScar === uDiscScar);
  entity.hullMax = 100;
  for (const [health, tier] of [[100, 0], [59, 1], [25, 2], [8, 3], [100, 0]]) {
    entity.hull = health;
    tick(1, { reducedMotion: true, reducedFlash: true });
    assert.equal(uDiscScar.value, tier / 3);
  }
});

test('drift and impulse follow world motion independently of facing, with a held clock and reduced cues', t => {
  const { tick, ticks, entity, field, uDiscLoad, uDiscLife, rim } = fixture(t);
  tick(10);
  const idle = rim.material.emissiveIntensity;
  entity.rot = Math.PI / 2;
  entity.vel.x = SAUCER_DRIVE.cruiseSpeed;
  tick(10.02);
  assert.ok(Math.abs(uDiscLoad.value.x) < 1e-6);
  assert.equal(uDiscLoad.value.y, -1, 'world +X loads local port on a +Z facing');
  assert.equal(uDiscLoad.value.w, 1);
  const held = uDiscLife.value.clone();
  tick(10.02);
  assert.deepEqual(uDiscLife.value, held);
  tick(10.11);
  assert.ok(uDiscLoad.value.w < 0.6);
  entity.flags.boosting = true;
  tick(10.14);
  assert.equal(uDiscLife.value.y, 1);
  assert.equal(uDiscLoad.value.w, 1);
  const burn = rim.material.emissiveIntensity;
  const phase = uDiscLife.value.x;
  tick(10.21, { reducedFlash: true, reducedMotion: true });
  assert.equal(uDiscLife.value.x, phase);
  assert.equal(uDiscLoad.value.w, 0);
  assert.ok(idle < rim.material.emissiveIntensity && rim.material.emissiveIntensity < burn);
  entity.alive = false;
  tick(10.25);
  assert.equal(field.visible, false);
  assert.equal(ticks(), 7, 'the authored pivots still advance exactly once per call');
});

test('switching to the disc clears conventional drives without firing another rear or braking jet', () => {
  const ship = { id: 4, data: { defId: SAUCER_ID }, alive: true, type: 'ship', flags: { boosting: true } };
  const row = { entity: ship, player: true, alive: true, drive: { drive: 1, boost: 1, reverse: 1 } };
  const table = { rowFor: () => row, fleetRows: [row] };
  const stream = { group: { visible: true }, reset() { this.group.visible = false; } };
  let retired = 0;
  const host = Object.assign(Object.create(vfx), {
    state: { playerId: 4, settings: {}, entities: new Map([[4, ship]]) }, _scene: new THREE.Scene(),
    _productionThrusterA11y: {}, _fleetThrusterA11y: {}, _ensurePresentedSockets: () => table,
    _energy: { plasmaStream: stream, fleet: {
      beginFrame() {}, beginAdmitPhase() {}, endFrame() { return { shipsActive: 0 }; },
      admitShip: () => assert.fail('a field drive has no engine slots'),
    } },
    _releasePlayerPlumeEventLight: () => { retired++; },
    _spawnSprite: () => assert.fail('a field drive has no conventional ignition flare'),
    _updateRetroVolume: () => assert.fail('do not fire backward jets on a disc'),
  });
  host._updateEnergyPlume(1 / 60);
  host._onBoost({ shipId: 4 }, true);
  host._onDash({ shipId: 4 });
  assert.equal(stream.group.visible, false);
  assert.equal(retired, 1);
  assert.ok(!host._plumeDashPending);
});
