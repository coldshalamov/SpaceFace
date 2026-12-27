import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx, createPowerFxPrecompileGroup } from '../src/render/vfx/kit/powerFx.js';
import { PLOW_LOOK, sustainPlowPower, writePlowGrip, writePlowBowMount } from '../src/render/vfx/kit/powerPlow.js';
import { sheetSpec } from '../src/render/vfx/kit/forceSheets.js';
import { applyPowerLight } from '../src/render/vfx/kit/powerVisualShared.js';
import { installPlowRimMaterial, markPlowRim, PLOW_RIM_STRENGTH } from '../src/render/forceLanguage/plowRim.js';
import { installIllustratedSurface, ILLUSTRATED_SURFACE_KEY } from '../src/render/illustratedSurface.js';
import { cloneMaterialPreservingShaderHooks } from '../src/render/materialClone.js';

function fixture(count) {
  const scene = new THREE.Scene(), lights = new Map(), distortions = [];
  const player = { id: 1, type: 'ship', alive: true, radius: 12, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const rocks = Array.from({ length: count }, (_, i) => ({ id: i + 2, type: 'asteroid', alive: true,
    radius: 8, pos: { x: 70 + Math.floor(i / 5) * 16, y: 0, z: (i % 5 - 2) * 16 }, vel: { x: 0, z: 0 }, data: {} }));
  const list = [player, ...rocks], meshes = new Map();
  for (const rock of rocks) { const root = new THREE.Mesh(new THREE.IcosahedronGeometry(1), new THREE.MeshStandardMaterial()); meshes.set(rock.id, root); scene.add(root); }
  const state = { tick: 0, simTime: 0, playerId: 1, entityList: list, entities: new Map(list.map(e => [e.id, e])),
    fields: { active: [{ id: 'plow', ownerId: 1, kind: 'cone', center: player.pos, dir: { x: 1, z: 0 }, halfAngleRad: .56, radius: 260 }],
      plow: { held: rocks.map(body => ({ id: body.id, f: body.pos.x, l: body.pos.z })) } }, settings: {}, render: { meshes } };
  const fx = new PowerFx(scene, { distortion(spec) { distortions.push({ ...spec }); },
    setPowerLight(key, spec) { let light = lights.get(key); if (!light) { light = new THREE.PointLight(); lights.set(key, light); scene.add(light); } applyPowerLight(light, spec); return true; },
    releasePowerLight(key) { lights.get(key)?.removeFromParent(); lights.delete(key); } });
  const step = tick => { state.tick = tick; state.simTime = tick / 60; fx.update(1 / 60, state); };
  return { scene, lights, distortions, rocks, state, fx, step };
}

function visibleSheetDraws(root) {
  const draws = [];
  root.traverseVisible(mesh => {
    if (mesh.material?.name === 'SF_Kit_ForceSheets' && mesh.geometry?.instanceCount > 0) draws.push(mesh);
  });
  return draws.sort((a, b) => a.renderOrder - b.renderOrder || a.id - b.id);
}

test('an environmental cone leaves the bow dark until the player casts Plow', () => {
  const f = fixture(0);
  const [playerCone] = f.state.fields.active;
  const intake = { ...playerCone, id: 'environment_helios_helios_claim_cracker_intake', ownerId: null,
    center: { x: 720, z: -402 }, dir: { x: 0, z: -1 }, radius: 100 };
  try {
    f.state.fields.active = [intake];
    f.step(0);
    assert.equal(f.fx.sheets.sustainedCursor, 0);
    assert.equal(f.lights.size, 0);
    assert.equal(f.distortions.length, 0);

    f.state.fields.active.push(playerCone);
    f.step(1);
    assert.equal(f.fx.sheets.sustainedCursor, 3);
    assert.equal(f.lights.size, 1);
    assert.equal(f.distortions[0].x, playerCone.center.x);
    assert.equal(f.distortions[0].z, playerCone.center.z);
  } finally {
    f.fx.dispose();
  }
});

test('Plow keeps just two long rails at either density and seats a curved grip on every load', () => {
  for (const count of [1, 50]) {
    const f = fixture(count), before = JSON.stringify(f.state.entityList);
    f.step(0); f.step(1);
    const mockRenderer = { compile(scene) { let draws = 0; scene.traverse(node => { if (node.isMesh && node.geometry) { assert.ok(node.material); draws++; } }); return draws; } };
    assert.ok(mockRenderer.compile(f.scene) >= count);
    assert.equal(f.fx.stats.plowHeldBodies, count);
    const spans = 4 + count * 4;
    assert.equal(f.fx.stats.plowArcSegments, spans);
    assert.equal(f.fx.sheets.sustainedCursor, spans + 3, 'two bow prongs and an open leading edge around the cargo');
    const draws = visibleSheetDraws(f.scene);
    assert.deepEqual(draws.map(({ geometry }) => [geometry.instanceCount, geometry.index.count / 3]),
      [[2, 384], [spans, 4], [1, 384]], 'draw the detailed prongs, four-triangle cables, and detailed wall in order');
    const ribbon = draws[1];
    const style = ribbon.geometry.getAttribute('fF');
    const start = ribbon.geometry.getAttribute('fA'), end = ribbon.geometry.getAttribute('fB');
    for (let i = 0; i < spans; i++) {
      const rail = i < 4, segment = rail ? i % 2 : i % 4;
      assert.equal(style.getZ(i), (rail ? -5 : -1) - segment, 'the phase resets at each new rail or grip');
      if (segment) {
        assert.equal(start.getX(i), end.getX(i - 1));
        assert.equal(start.getY(i), end.getY(i - 1));
        assert.equal(start.getZ(i), end.getZ(i - 1));
      }
      if (rail) {
        assert.ok(start.getZ(i) * end.getZ(i) > 0, 'each rail stays on its own side of the bow');
        assert.ok(style.getX(i) < 0.5);
        if (segment) assert.ok(Math.abs(Math.hypot(end.getX(i), end.getZ(i)) - 260) < 0.001);
      } else {
        const body = f.rocks[(i - 4) >> 2];
        for (const point of [start, end]) {
          const d = Math.hypot(point.getX(i) - body.pos.x, point.getZ(i) - body.pos.z);
          assert.ok(d > body.radius && d < body.radius * 1.3, 'grips never fan back out to the bow or rim');
        }
      }
    }
    ribbon.onBeforeRender({ getCurrentViewport(out) { out.set(0, 0, 960, 540); } });
    assert.equal(ribbon.material.uniforms.uRasterHeight.value, 540);
    assert.equal(ribbon.material, f.fx.sheets.material, 'the ribbon shares the force shader and blend state');
    assert.deepEqual(Array.from(ribbon.geometry.getAttribute('position').array), [
      0, -1, 0, 0, 0, 0, 0, 1, 0,
      1, -1, 0, 1, 0, 0, 1, 1, 0,
    ], 'keep both UV endpoints and the center interpolation seam');
    assert.equal(f.lights.size, 1);
    assert.equal([...f.lights.values()][0].color.getHex(), 0x8fd8ff);
    assert.equal(JSON.stringify(f.state.entityList), before);
    assert.equal(f.fx.sheets.material.depthTest, true);
    for (const root of f.state.render.meshes.values()) assert.equal(root.userData.powerPlowRim, .3);
    const distortion = f.distortions.at(-1);
    assert.equal(distortion.mode, 2); assert.ok(distortion.arcSpan < Math.PI); assert.equal(distortion.width, 5.5);
    f.state.fields.active = [];
    f.step(2);
    assert.equal(visibleSheetDraws(f.scene).length, 0, 'releasing Plow clears all frame-immediate sheets');
    f.fx.dispose(); assert.equal(f.lights.size, 0);
  }
});

test('P8: saturated sheets preserve the first prong and first cable slot', () => {
  const f = fixture(1);
  try {
    const { sheets } = f.fx;
    const prefix = sheetSpec();
    for (let i = 0; i < sheets.sustainedCapacity - 2; i++) sheets.emitSustained(prefix);
    sustainPlowPower(f.fx, f.state, () => 1);
    sheets.update(f.fx.time);
    assert.equal(sheets.sustainedCursor, sheets.sustainedCapacity);
    const draws = visibleSheetDraws(f.scene);
    assert.deepEqual(draws.map(({ geometry }) => geometry.instanceCount), [sheets.sustainedCapacity - 1, 1]);
    const cable = draws[1].geometry.getAttribute('fC');
    assert.equal(cable.getX(0), Math.fround(0.68));
    assert.equal(cable.getY(0), cable.getX(0), 'last slot is the first equal-width arc, before the second prong');
  } finally {
    f.fx.dispose();
  }
});

test('P8: bow prongs use the measured hull extent, without changing the body', () => {
  const body = { radius: 14, pos: { y: 0 } }, root = { userData: { visualBounds: {
    center: [-0.3, 0.3, 0], size: [23.4, 5.8, 11.3],
  } } };
  const out = { bow: 0, side: 0, y: 0 };
  writePlowBowMount(out, body, root);
  assert.ok(Math.abs(out.bow - 12) < 1e-8);
  assert.equal(out.side, 2.825);
  assert.equal(body.radius, 14);
});

test('Plow compression yields at the heel and lateral slip flexes the shoulders between fixed tips', () => {
  const scoop = { dx: 0, dz: 1 };
  const arc = (load, slip) => writePlowGrip(new Float32Array(10), 7, 90, 20, scoop, load, slip);
  const loose = arc(0, 0), loaded = arc(1, 1), reverse = arc(1, -1);
  assert.ok(loaded[5] < loose[5]);
  assert.deepEqual(loaded.slice(0, 2), loose.slice(0, 2));
  assert.deepEqual(loaded.slice(8), loose.slice(8));
  assert.equal(loaded[3], reverse[7]);
  assert.equal(loaded[7], reverse[3]);
  assert.ok(loaded[3] > loaded[7]);
});

test('P8: launch reuses its one bow source for .15 s and all launched rocks trail for 3 s', () => {
  const f = fixture(50); f.step(0); f.step(1);
  f.fx.plowLaunched({ dir: { x: 1, z: 0 }, ids: f.rocks.map(e => e.id), count: 50 }, f.state);
  f.state.fields.active = []; f.state.fields.plow.held = [];
  for (const body of f.rocks) { body.vel.x = 500; body.data.energisedUntil = 3 + 1 / 60; }
  f.step(2); assert.equal(f.fx.stats.plowTrailBodies, 50); assert.equal(f.lights.size, 1);
  f.step(11); assert.equal(f.lights.size, 0);
  for (let tick = 12; tick <= 180; tick++) f.step(tick);
  assert.equal(f.fx.stats.plowTrailBodies, 50);
  f.step(182); assert.equal(f.fx.stats.plowTrailBodies, 0);
  assert.equal(PLOW_LOOK.trailS, 3); f.fx.dispose();
});

test('P8: actual rock material adds a 30% hot rim without an overlay draw and prewarms it', () => {
  const material = new THREE.MeshStandardMaterial(), root = new THREE.Mesh(new THREE.IcosahedronGeometry(1), material);
  installPlowRimMaterial(material);
  const lamp = new THREE.Mesh(root.geometry, new THREE.MeshStandardMaterial());
  root.add(lamp);
  const lampKey = lamp.material.customProgramCacheKey(), lampVersion = lamp.material.version;
  const children = root.children.length;
  markPlowRim(root); assert.equal(root.children.length, children); assert.equal(root.userData.powerPlowRim, PLOW_RIM_STRENGTH);
  assert.equal(lamp.material.customProgramCacheKey(), lampKey, 'capture leaves the shared beacon shader warm');
  assert.equal(lamp.material.version, lampVersion);
  const version = material.version; installPlowRimMaterial(material); assert.equal(material.version, version);
  const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <color_vertex>', fragmentShader: '#include <common>\n#include <emissivemap_fragment>' };
  material.onBeforeCompile(shader, {});
  assert.equal(shader.uniforms.sfPlowRimColor.value.getHex(), 0xffb35c);
  assert.match(shader.vertexShader, /instanceColor\.r - 1\.0/);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= sfPlowRimColor/);
  material.onBeforeRender(null, null, null, root.geometry, root, null);
  assert.equal(shader.uniforms.sfPlowRim.value, .3);
  const group = createPowerFxPrecompileGroup();
  assert.ok(group.children.some(node => node.name === 'SF_Precompile_PlowRim'));
  assert.deepEqual(visibleSheetDraws(group).map(({ geometry }) => geometry.index.count / 3), [384, 4, 384, 384]);
  const activeInstancedDraws = [];
  group.traverseVisible(mesh => {
    if (mesh.isMesh && mesh.geometry?.isInstancedBufferGeometry && mesh.geometry.instanceCount > 0) activeInstancedDraws.push(mesh);
  });
  assert.equal(activeInstancedDraws.length, 6, 'precompile touches sparks, shells, and all four force draws');
  const materials = new Set();
  group.traverse(child => { child.geometry?.dispose(); if (child.material) materials.add(child.material); });
  for (const material of materials) material.dispose();
  root.geometry.dispose(); material.dispose();
});

test('P8: illustrated surfaces already carry Plow rim with zero mid-fight program recompile', () => {
  const material = new THREE.MeshStandardMaterial({ color: 0x655d54 });
  assert.equal(installIllustratedSurface(material), true);
  const keyBefore = material.customProgramCacheKey();
  const versionBefore = material.version;
  const root = new THREE.Mesh(new THREE.IcosahedronGeometry(1), material);
  markPlowRim(root);
  assert.equal(material.customProgramCacheKey(), keyBefore, 'illustrated surface keeps its exact precompiled program key');
  assert.equal(material.version, versionBefore, 'marking Plow rim mid-fight never forces material.needsUpdate');
  assert.ok(keyBefore.includes(ILLUSTRATED_SURFACE_KEY));
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader, {});
  assert.equal(shader.uniforms.sfPlowRimColor.value.getHex(), 0xffb35c);
  assert.match(shader.vertexShader, /instanceColor\.r > 1\.001/);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= sfPlowRimColor/);
  material.onBeforeRender(null, null, null, root.geometry, root, null);
  assert.equal(shader.uniforms.sfPlowRim.value, PLOW_RIM_STRENGTH);
  const clone = cloneMaterialPreservingShaderHooks(material);
  clone.onBeforeRender(null, null, null, root.geometry, { userData: { powerPlowRim: 0 } }, null);
  assert.equal(shader.uniforms.sfPlowRim.value, 0, 'a cloned hull still updates the rim for each body');
  clone.dispose();
  root.geometry.dispose(); material.dispose();
});
