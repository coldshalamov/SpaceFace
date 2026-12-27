import { createSurfaceResolver, resolveSurfaceDescriptor } from '../src/render/materials/registry.js';
// ROCK-04 — every rock substance shared ONE material in the live scene, so all rocks drew
// whichever triplanar family was admitted first.
//
// `installTriplanarRock` whitewashes `material.color` to 1,1,1 because the generated set supplies
// the albedo. partsLibrary's shared-material pool keys on `materialShareSignature`, which read
// that (now identical) colour — so `place_rock_junk_monolith`'s stone and
// `place_rock_crystal_monolith`'s stone collapsed onto one cached material. In Swarm round 10 a
// scrap monolith was measured wearing `spacefaceTriplanarRock: "crystal"`, i.e. ROCK-03's raised
// limb had never reached the dark rocks at all.
//
// This test installs two different families on geometry that is otherwise identical and fails if
// the shared pool hands them the same material.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { installTriplanarRock } from '../src/render/rockTriplanar.js';
import { sharedMaterialForProbe, resetSharedMaterialsForProbe } from '../src/render/partsLibrary.js';

function stoneMaterial(name, color = 0x11201a) {
  return new THREE.MeshStandardMaterial({ name, color: new THREE.Color(color), roughness: 0.92, metalness: 0 });
}

test('two rock substances never share one triplanar material', () => {
  resetSharedMaterialsForProbe();
  const junk = stoneMaterial('Material_Stone');
  const crystal = stoneMaterial('Material_Stone');
  assert.equal(installTriplanarRock(junk, 'junk'), true);
  assert.equal(installTriplanarRock(crystal, 'crystal'), true);
  // The trap: both now read white, because the generated albedo replaces the authored colour.
  assert.equal(junk.color.getHex(), crystal.color.getHex());

  const palette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
  const sharedJunk = sharedMaterialForProbe(junk, { tint: 'none' }, palette);
  const sharedCrystal = sharedMaterialForProbe(crystal, { tint: 'none' }, palette);
  assert.notEqual(resolveSurfaceDescriptor(sharedJunk), resolveSurfaceDescriptor(sharedCrystal));
  assert.notEqual(sharedJunk, sharedCrystal, 'each substance keeps its own material');
  assert.equal(sharedJunk.userData.spacefaceTriplanarRock, 'junk');
  assert.equal(sharedCrystal.userData.spacefaceTriplanarRock, 'crystal');
});

test('the same substance still collapses to one shared material', () => {
  resetSharedMaterialsForProbe();
  const a = stoneMaterial('Material_Stone');
  const b = stoneMaterial('Material_Stone_deep');
  installTriplanarRock(a, 'junk');
  installTriplanarRock(b, 'junk');
  const palette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
  const sharedA = sharedMaterialForProbe(a, { tint: 'none' }, palette);
  const sharedB = sharedMaterialForProbe(b, { tint: 'none' }, palette);
  const descriptor = resolveSurfaceDescriptor(a);
  assert.equal(descriptor, resolveSurfaceDescriptor(b));
  assert.equal(descriptor.family, 'junk');
  assert.ok(Object.isFrozen(descriptor) && Object.isFrozen(descriptor.maps));
  assert.ok(Object.isFrozen(descriptor.stone) && Object.isFrozen(descriptor.stone.flat));
  assert.throws(() => { descriptor.stone.flat[0] = 1; }, TypeError);
  assert.equal(sharedA, sharedB, 'Stone and Stone_deep of one family one draw is the point of the pool');
});

test('a never-ready rock is an opaque solid with no limb path, and the lit edge is in the spec', async () => {
  const mod = await import('../src/render/rockTriplanar.js');
  const m = new THREE.MeshStandardMaterial({ color: 0x11201a, transparent: true, depthWrite: false });
  assert.equal(mod.installTriplanarRock(m, 'silicate'), true);
  assert.equal(m.transparent, false, 'a rock is never see-through');
  assert.equal(m.depthWrite, true);
  const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <emissivemap_fragment>\n#include <normal_fragment_maps>' };
  m.onBeforeCompile(shader, {});
  assert.equal('sfTpLimb' in shader.uniforms, false, 'limb uniform deleted');
  assert.equal(/Limb/i.test(shader.fragmentShader), false, 'limb branch deleted');
  assert.equal(shader.uniforms.sfTpOn.value, 0, 'maps not ready');
  assert.match(shader.fragmentShader, /diffuseColor\.a = 1\.0/);
  for (const fam of ['silicate', 'metal']) {
    const spec = mod.ROCK_TRIPLANAR_FAMILIES[fam];
    // The ore scan has a darker toe so its fracture grain survives in shade.
    // Keep the same warm rim while the two pigments retain distinct floors.
    assert.equal(spec.floor, fam === 'metal' ? 0.044 : 0.10);
    const rock = new THREE.MeshStandardMaterial(), bound = { ...THREE.ShaderLib.physical, uniforms: {} };
    assert.ok(mod.installTriplanarRock(rock, fam));
    rock.onBeforeCompile(bound, {});
    assert.equal(bound.uniforms.sfTpFloor.value, spec.floor);
    rock.dispose();
    assert.deepEqual(spec.rim, [0.35, 0.2, 0.08]);
  }
});

test('cloned rock maps share only with identical sampling', () => {
  resetSharedMaterialsForProbe();
  const map = new THREE.Texture();
  const build = edit => {
    const body = stoneMaterial('Material_Stone');
    body.aoMap = map.clone();
    edit?.(body.aoMap);
    installTriplanarRock(body, 'ice');
    return sharedMaterialForProbe(body, {}, {});
  };
  const first = build();
  assert.equal(first, build());
  const descriptor = resolveSurfaceDescriptor(first);
  assert.equal(descriptor.stone.frost, 0.10);
  for (const edit of [
    t => { t.channel = 1; }, t => { t.offset.x = 0.5; },
    t => { t.minFilter = THREE.NearestFilter; }, t => { t.wrapS = THREE.RepeatWrapping; },
  ]) {
    const other = build(edit);
    assert.notEqual(other, first);
    assert.notEqual(resolveSurfaceDescriptor(other), descriptor);
  }
});

test('one fitting reuses the geology copy and separates hot slag from plain stone', () => {
  resetSharedMaterialsForProbe();
  const a = stoneMaterial('Material_Stone'), b = stoneMaterial('Material_Stone');
  for (const body of [a, b]) installTriplanarRock(body, 'junk');
  const copies = new Set();
  const fit = createSurfaceResolver(copies);
  const geometry = new THREE.BoxGeometry();
  const first = fit(a, geometry), second = fit(b, geometry);
  assert.equal(first.material.source, second.material.source);
  assert.equal(first.material.descriptor, second.material.descriptor);
  assert.equal(copies.size, 1);
  const hot = sharedMaterialForProbe(a, {}, { swarmPebbleHotSlag: true });
  const plain = sharedMaterialForProbe(a, {}, {});
  assert.notEqual(hot, plain);
  assert.notEqual(resolveSurfaceDescriptor(hot), resolveSurfaceDescriptor(plain));
  const compile = material => {
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    material.onBeforeCompile(shader, {});
    return shader.uniforms;
  };
  assert.ok(compile(hot).sfTpEmber.value > 0);
  assert.equal(compile(plain).sfTpEmber.value, 0);
});

test('Stone and Stone_deep with different authored colours keep their own tint (DRAW-19 split semantics)', () => {
  resetSharedMaterialsForProbe();
  const plain = stoneMaterial('Material_Stone', 0x6b665e);
  const deep = stoneMaterial('Material_Stone_deep', 0x3a352c);
  installTriplanarRock(plain, 'junk');
  installTriplanarRock(deep, 'junk');
  const palette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
  const sharedPlain = sharedMaterialForProbe(plain, { tint: 'none' }, palette);
  const sharedDeep = sharedMaterialForProbe(deep, { tint: 'none' }, palette);
  assert.notEqual(resolveSurfaceDescriptor(plain), resolveSurfaceDescriptor(deep),
    'DRAW-19: differing authored flat colour is a different surface identity, not one collapse');
  assert.notDeepEqual(resolveSurfaceDescriptor(plain).stone.flat, resolveSurfaceDescriptor(deep).stone.flat,
    'each authored tint survives whitewashing in its own descriptor');
  assert.notEqual(sharedPlain, sharedDeep, 'each authored tint keeps its own pooled material');
});

test('canopy-tagged and untagged glass on one base pool separately (DRAW-19 I2)', () => {
  resetSharedMaterialsForProbe();
  const base = new THREE.MeshPhysicalMaterial({
    name: 'Material_Glass_Panel', color: 0x384549, roughness: 0.17, metalness: 0.25,
    transmission: 0.6, transparent: true, opacity: 0.9, depthWrite: false,
  });
  const palette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
  const canopy = sharedMaterialForProbe(base, { canopy: true }, palette);
  const plain = sharedMaterialForProbe(base, {}, palette);
  assert.notEqual(canopy, plain, 'canopy policy (single-pass) must not be inherited by the untagged pool entry');
  assert.equal(sharedMaterialForProbe(base, { canopy: true }, palette), canopy, 'repeated canopy calls reuse one pooled clone');
  assert.equal(sharedMaterialForProbe(base, {}, palette), plain, 'repeated untagged calls reuse one pooled clone');
});
