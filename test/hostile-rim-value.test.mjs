import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installIllustratedSurface, hostileRimParams } from '../src/render/illustratedSurface.js';

test('only flagged hostile hulls get the value floor and rim, by weight class', () => {
  assert.deepEqual(hostileRimParams({}), { floor: 0, rim: 0 });
  assert.deepEqual(hostileRimParams(undefined), { floor: 0, rim: 0 });
  assert.equal(hostileRimParams({ sfHostile: true, sfHostileWeight: 'light' }).rim, 0.35);
  assert.equal(hostileRimParams({ sfHostile: true, sfHostileWeight: 'medium' }).rim, 0.30);
  assert.equal(hostileRimParams({ sfHostile: true, sfHostileWeight: 'heavy' }).rim, 0.22);
  assert.equal(hostileRimParams({ sfHostile: true, sfHostileWeight: 'boss' }).rim, 0.22);
  assert.equal(hostileRimParams({ sfHostile: true }).floor, 0.14);
});

test('the shader hook reads the hostile flag live and leaves other materials at zero', () => {
  const mk = () => {
    const m = new THREE.MeshStandardMaterial({ color: 0x101820 });
    installIllustratedSurface(m);
    return m;
  };
  const friendly = mk();
  const foe = mk();
  foe.userData.sfHostile = true;
  foe.userData.sfHostileWeight = 'light';
  const compile = (m) => {
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader,
    };
    m.onBeforeCompile(shader, {});
    return shader;
  };
  const a = compile(friendly), b = compile(foe);
  assert.equal(a.uniforms.sfAlbedoFloor.value, 0);
  assert.equal(a.uniforms.sfHostileRim.value.w, 0);
  assert.equal(b.uniforms.sfAlbedoFloor.value, 0.14);
  assert.ok(Math.abs(b.uniforms.sfHostileRim.value.w - 0.35) < 1e-9);
  assert.ok(b.fragmentShader.includes('sfHostileRim') && b.fragmentShader.includes('sfAlbedoFloor'));
  friendly.userData.sfHostile = true;
  assert.equal(a.uniforms.sfAlbedoFloor.value, 0.14, 'flag set after compile still lands');
});
