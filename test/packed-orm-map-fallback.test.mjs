import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installHullBreach } from '../src/render/ships/hullBreach.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { cloneMaterialPreservingShaderHooks } from '../src/render/materialClone.js';
import { installAuthoredPackedOrmOnPrimitives } from '../src/render/packedOrmShader.js';

function compileSource(material) {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.physical.vertexShader,
    fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  };
  material.onBeforeCompile(shader, {});
  return shader.fragmentShader;
}

test('a packed skin and its torn plate share light but keep damage and private draw hooks local', () => {
  const texture = new THREE.Texture();
  function make(privateDraw) {
    const mat = new THREE.MeshStandardMaterial({ roughnessMap: texture, metalnessMap: texture, aoMap: texture });
    installIllustratedSurface(mat);
    const pass = mat.onBeforeCompile.sfPassUniforms;
    if (privateDraw) mat.onBeforeRender = () => {};
    installAuthoredPackedOrmOnPrimitives([{ material: mat }]);
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), mat);
    mesh.name = 'LOD0_Armor';
    group.add(mesh);
    const tear = installHullBreach(group, 'ship_kestrel', [], 0);
    return { pass, skin: mat, plate: mesh.material, tear };
  }
  const { pass, skin, plate, tear } = make(false);
  assert.ok(pass?.sfLookAlbedoGamma);
  assert.notEqual(skin, plate);
  assert.equal(skin.onBeforeCompile.sfPassUniforms, pass);
  assert.equal(plate.onBeforeCompile.sfPassUniforms, pass);
  assert.equal(plate.onBeforeCompile.sfFlightBeforeRender, plate.onBeforeRender);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  plate.onBeforeCompile(shader, {});
  tear(2);
  assert.equal(shader.uniforms.sfBreakTier.value, 2);
  assert.equal(shader.uniforms.sfLookAlbedoGamma, pass.sfLookAlbedoGamma);
  assert.equal(pass.sfBreakTier, undefined);
  assert.equal(pass.sfPlowRim, undefined);
  const custom = make(true);
  assert.equal(custom.skin.onBeforeCompile.sfPassUniforms, undefined);
  assert.equal(custom.plate.onBeforeCompile.sfPassUniforms, undefined);
});

test('a private material without every ORM map falls back without losing its other shader hook', () => {
  const texture = new THREE.Texture();
  const source = new THREE.MeshPhysicalMaterial({ roughnessMap: texture, metalnessMap: texture, aoMap: texture });
  installIllustratedSurface(source);
  installAuthoredPackedOrmOnPrimitives([{ material: source }]);
  assert.match(compileSource(source), /sfPackedOrmTexel\.b/);

  for (const missing of [['roughnessMap'], ['metalnessMap'], ['aoMap'], ['roughnessMap', 'metalnessMap', 'aoMap']]) {
    const material = cloneMaterialPreservingShaderHooks(source);
    for (const slot of missing) material[slot] = null;
    const shader = compileSource(material);
    assert.doesNotMatch(shader, /sfPackedOrmTexel/, missing.join(', '));
    for (const chunk of ['roughnessmap_fragment', 'metalnessmap_fragment', 'aomap_fragment']) {
      assert.ok(shader.includes(`#include <${chunk}>`), `${missing.join(', ')} keeps ${chunk}`);
    }
    assert.match(shader, /sfPaintLuma/, 'the illustrated surface shader remains installed');
  }

  assert.match(compileSource(source), /sfPackedOrmTexel\.b/, 'the source retains the one-sample path');
});
