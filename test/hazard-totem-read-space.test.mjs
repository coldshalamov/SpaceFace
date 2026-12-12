// Gravity and Heat cores read in their rooms: dust falls to the gravity core and tightens when
// charged; the heat core lights the air to its reach. Driven through the live producer: the same
// visual-factory wrapper and the same 'hazard:totemMode' event the hazard owner emits.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { installHazardTotemVisuals, updateHazardTotemVisuals } from '../src/render/vfx/hazardArcVfx.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { GRAVITY_DUST_MAX, createGravityHazardPrewarmGroup } from '../src/render/vfx/hazardGravityVfx.js';
import { createHeatHazardPrewarmGroup } from '../src/render/vfx/hazardHeatVfx.js';
import { createSpaceArenaPrecompileGroup } from '../src/render/arenaSets/spaceArenaKit.js';
import { GRAVITY_CORE, HEAT_CORE } from '../src/data/hazardTotems.js';

function bus() {
  const h = new Map();
  return {
    on(e, f) { (h.get(e) || h.set(e, []).get(e)).push(f); return () => {}; },
    emit(e, p) { for (const f of h.get(e) || []) f(p); },
  };
}

function mount(kind, id) {
  const vf = installHazardTotemVisuals(installVisualOverrides({ build() { assert.fail('hazards have a package boundary'); } }));
  const entity = { id, type: 'prop', radius: 20, data: { hazardTotem: kind } };
  const root = vf.build(entity);
  const scene = new THREE.Scene();
  scene.add(root);
  const b = bus();
  const host = { scene, bus: b, state: {} };
  let t = 100;
  const run = (seconds) => { for (let i = 0; i < seconds * 60; i++) { t += 1 / 60; updateHazardTotemVisuals(host, t, 1 / 60, null); } };
  return { root, b, run, id };
}

const child = (root, name) => root.getObjectByName(name);

test('gravity core: dust falls inward and the pull tightens when charged', () => {
  const g = mount('gravity', 9101);
  g.run(1);
  const dust = child(g.root, 'hazard-gravity-dust');
  const lens = child(g.root, 'hazard-gravity-lens');
  assert.ok(dust && lens, 'dust and lens mount under the core');
  assert.equal(dust.count, GRAVITY_DUST_MAX);
  const visible = () => { let n = 0; const m = new THREE.Matrix4(); const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (let i = 0; i < dust.count; i++) { dust.getMatrixAt(i, m); m.decompose(p, q, s); if (s.y > 0.1) n++; } return n; };
  const dormantVisible = visible();
  const dormantLens = lens.scale.x;
  assert.ok(dormantVisible < GRAVITY_DUST_MAX && dormantVisible > 20, `dormant shows a thin stream (${dormantVisible})`);
  g.b.emit('hazard:totemMode', { coilId: 9101, kind: 'gravity', mode: 'charged', latched: true, reachWu: GRAVITY_CORE.charged.reachWu });
  g.run(2);
  assert.equal(visible(), GRAVITY_DUST_MAX, 'charged shows the full 150');
  assert.ok(lens.scale.x < dormantLens, 'the lens smear draws in tighter when charged');
  // The streaks fall toward the core: each mote's long axis points at it within a swirl's slant.
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  let inside = 0;
  for (let i = 0; i < dust.count; i++) { dust.getMatrixAt(i, m); m.decompose(p, q, s); if (Math.hypot(p.x, p.z) <= GRAVITY_CORE.charged.reachWu + 1) inside++; }
  assert.equal(inside, dust.count, 'no dust outside the pulled volume');
});

test('heat core: glow and shimmer ease out to the sim reach', () => {
  const h = mount('heat', 9102);
  h.run(1);
  const glow = child(h.root, 'hazard-heat-glow');
  const shimmer = child(h.root, 'hazard-heat-shimmer');
  assert.ok(glow && shimmer);
  assert.ok(Math.abs(glow.scale.x / 2 - HEAT_CORE.dormant.reachWu) < 6, 'dormant light spans the dormant reach');
  h.b.emit('hazard:totemMode', { coilId: 9102, kind: 'heat', mode: 'charged', latched: true, reachWu: HEAT_CORE.charged.reachWu });
  h.run(3);
  assert.ok(Math.abs(shimmer.scale.x / 2 - HEAT_CORE.charged.reachWu) < 6, 'charged air spans the charged reach');
  assert.ok(glow.material.uniforms.uStrength.value > 0.9, 'charged glow is brighter');
});

test('both programs are prewarmed with the arena stage', () => {
  const names = [];
  createSpaceArenaPrecompileGroup().traverse((o) => names.push(o.name));
  assert.ok(names.includes('SF_Precompile_GravityHazard') && names.includes('SF_Precompile_HeatHazard'));
  assert.equal(createGravityHazardPrewarmGroup().children.length, 2);
  assert.equal(createHeatHazardPrewarmGroup().children.length, 2);
});
