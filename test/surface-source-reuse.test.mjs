import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshStandardMaterial, ShaderLib, Texture } from 'three';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { installSingleSamplePackedOrmShader } from '../src/render/packedOrmShader.js';
import { NOCTURNE_PROBE_UNIFORMS } from '../src/render/nocturne/probes.js';
import { SHADE_REGION_UNIFORMS } from '../src/render/nocturne/shadeRegions.js';

function hull(predecessor, vault = false) {
  const map = new Texture();
  const material = new MeshStandardMaterial({ roughnessMap: map, metalnessMap: map, aoMap: map });
  if (vault) material.userData.spacefaceSourceAsset = 'place_landmark_wreck_cathedral';
  if (predecessor) material.onBeforeCompile = predecessor;
  installIllustratedSurface(material);
  installSingleSamplePackedOrmShader(material);
  return material;
}

function compile(material, renderer) {
  const { vertexShader, fragmentShader } = ShaderLib.standard;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader, renderer);
  return shader;
}

test('identical Forge shader text keeps live per-hull bindings and shared pass references', () => {
  let calls = 0;
  function previous(shader, renderer) {
    shader.uniforms.previous = { value: this.id + renderer.offset };
    calls++;
  }
  const a = hull(previous), b = hull(previous);
  a.userData.spacefaceIllustratedPigment = { color: '#ffaa22', strength: 0.62 };
  b.userData.spacefaceHullWear = { texture: new Texture(), strength: 0.5 };
  const first = compile(a, { offset: 1 }), second = compile(b, { offset: 2 });
  assert.equal(calls, 2);
  assert.equal(first.vertexShader, second.vertexShader);
  assert.equal(first.fragmentShader, second.fragmentShader);
  const u = first.uniforms, v = second.uniforms;
  assert.equal(u.previous.value, a.id + 1);
  assert.equal(v.previous.value, b.id + 2);
  assert.equal(u.sfPaintStrength.value, 0.62);
  assert.equal(v.sfPaintStrength.value, 0);
  assert.equal(v.sfWearMap.value, b.userData.spacefaceHullWear.texture);
  assert.notEqual(u.sfWearMap.value, v.sfWearMap.value);
  b.envMapIntensity = 0.25;
  b.userData.sfHostile = true;
  b.onBeforeRender(null, {}, null, null, { userData: { powerPlowRim: 0.7, cryoFrost: 0.3 } });
  assert.equal(v.sfAuthoredEnv.value, 0.25);
  assert.equal(u.sfAuthoredEnv.value, 1);
  assert.ok(v.sfHostileRim.value.w > 0 && u.sfHostileRim.value.w === 0);
  assert.deepEqual([u.sfPlowRim.value, u.sfFrost.value, v.sfPlowRim.value, v.sfFrost.value], [0, 0, 0.7, 0.3]);
  for (const bindings of [NOCTURNE_PROBE_UNIFORMS, SHADE_REGION_UNIFORMS]) {
    for (const [key, value] of Object.entries(bindings)) {
      assert.equal(u[key], value);
      assert.equal(v[key], value);
    }
  }
});

test('upstream text, triplanar detail and the Ceres receiver remain independent on repeated compiles', () => {
  const material = hull((shader, options) => {
    if (options.vertex) shader.vertexShader += '\n// rig offset';
    if (options.fragment) shader.fragmentShader += '\n// finish variant';
    if (options.stone) shader.uniforms.sfTpAlbedo = { value: null };
    if (options.broken) shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', '');
  });
  const stock = compile(material, {});
  const rig = compile(material, { vertex: true });
  assert.ok(rig.vertexShader.endsWith('// rig offset'));
  assert.equal(rig.fragmentShader, stock.fragmentShader);
  const finish = compile(material, { fragment: true });
  assert.ok(finish.fragmentShader.endsWith('// finish variant'));
  assert.equal(finish.vertexShader, stock.vertexShader);
  const stone = compile(material, { stone: true });
  assert.ok(stock.uniforms.sfWearMap && !stone.uniforms.sfWearMap);
  assert.doesNotMatch(stone.fragmentShader, /sfWearMap/);
  const vault = hull(null, true);
  const receiver = compile(vault);
  assert.match(receiver.fragmentShader, /sfVaultLight/);
  assert.ok(receiver.uniforms.sfVaultLight);
  assert.equal(compile(vault).uniforms.sfVaultLight, receiver.uniforms.sfVaultLight);
  assert.throws(() => compile(material, { broken: true }), /missing #include <aomap_fragment>/);
  const back = compile(material, {});
  assert.equal(back.vertexShader, stock.vertexShader);
  assert.equal(back.fragmentShader, stock.fragmentShader);
  assert.equal(back.uniforms.sfVaultLight, undefined);
});
