// Gravity and Heat cores read in their rooms: dust falls to the gravity core and tightens when
// charged; the heat core lights the air to its reach. Driven through the live producer: the same
// visual-factory wrapper and the same 'hazard:totemMode' event the hazard owner emits.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { installHazardTotemVisuals, updateHazardTotemVisuals } from '../src/render/vfx/hazardArcVfx.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import {
  GRAVITY_DUST_MAX, attachGravityFx, createGravityHazardPrewarmGroup, disposeGravityFx, tickGravityFx,
} from '../src/render/vfx/hazardGravityVfx.js';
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

test('heat and gravity fields keep their last visible sliver and cull beyond the moving core', t => {
  const overhead = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 3000);
  overhead.position.set(0, 800, 0);
  overhead.up.set(0, 0, -1);
  const chase = new THREE.PerspectiveCamera(45, 1.3, 1, 3000);
  chase.position.set(0, 120, 550);
  const frustum = new THREE.Frustum();
  for (const [kind, tune, names] of [
    ['gravity', GRAVITY_CORE, ['lens', 'dust']],
    ['heat', HEAT_CORE, ['glow', 'shimmer']],
  ]) {
    const core = mount(kind, kind === 'gravity' ? 9104 : 9105);
    t.after(() => core.root.userData.disposeOwned());
    core.root.rotation.set(.7, 1, -.23);
    const parts = names.map(name => child(core.root, 'hazard-' + kind + '-' + name));
    core.run(.05);
    for (const mode of ['charged', 'dormant']) {
      const reach = tune[mode].reachWu;
      core.b.emit('hazard:totemMode', { coilId: core.id, kind, mode, reachWu: reach });
      core.run(.4);
      for (const camera of [overhead, chase]) {
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        const seen = x => {
          core.root.position.x = x;
          core.root.updateMatrixWorld();
          return parts.filter(m => !m.frustumCulled || frustum.intersectsObject(m)).length;
        };
        assert.equal(seen(10000), 0);
        assert.equal(seen(0), 2);
        if (camera === overhead) {
          assert.equal(seen(100 + reach - .1), 2);
          assert.equal(seen(100 + reach + 1), 0);
        }
      }
    }
  }
});

test('gravity core: dust falls inward and the pull tightens when charged', () => {
  const g = mount('gravity', 9101);
  g.run(1);
  const dust = child(g.root, 'hazard-gravity-dust');
  const lens = child(g.root, 'hazard-gravity-lens');
  assert.ok(dust && lens, 'dust and lens mount under the core');
  assert.equal(dust.instanceMatrix.count, GRAVITY_DUST_MAX);
  assert.equal(dust.count, 80, 'only the lit rows are submitted');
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

test('gravity dust replaces culled uploads and resumes every mote in seed order', t => {
  const root = new THREE.Group();
  const fx = attachGravityFx(root, { id: 9103, radius: GRAVITY_CORE.radius });
  t.after(() => disposeGravityFx(fx));
  const { dust } = fx;
  const matrix = dust.instanceMatrix, color = dust.instanceColor;
  const prefix = () => {
    assert.deepEqual(matrix.updateRanges, [{ start: 0, count: dust.count * 16 }]);
    assert.deepEqual(color.updateRanges, [{ start: 0, count: dust.count * 3 }]);
  };
  const charged = { mode: 'charged', reachWu: GRAVITY_CORE.charged.reachWu };
  const tail = fx.motes.at(-1);
  const r = tail.r;
  tickGravityFx(root, fx, null, 0, false);
  tickGravityFx(root, fx, null, 0.05, false);
  assert.notEqual(tail.r, r, 'undrawn tail still falls');
  prefix();
  const range = matrix.updateRanges[0];
  matrix.clearUpdateRanges();
  color.clearUpdateRanges();
  const versions = [matrix.version, color.version];
  tickGravityFx(root, fx, null, 0.15, true);
  tickGravityFx(root, fx, null, 0.15, false);
  assert.deepEqual([matrix.version, color.version], versions, 'held motion and pause publish nothing');
  tickGravityFx(root, fx, charged, 0.19, true);
  const partial = dust.count;
  assert.ok(partial > 80 && partial < GRAVITY_DUST_MAX);
  prefix();
  // No draw between these steps. A stale short prefix cannot limit a full wake.
  tickGravityFx(root, fx, charged, 0.23, false);
  assert.ok(dust.count > partial);
  assert.equal(matrix.updateRanges[0], range);
  prefix();
  tickGravityFx(root, fx, charged, 0.3, false);
  assert.equal(dust.count, GRAVITY_DUST_MAX);
  assert.deepEqual(matrix.updateRanges, []);
  assert.deepEqual(color.updateRanges, []);
  assert.ok(color.array.at(-1) > 0, 'last mote is lit on its first visible frame');
  tickGravityFx(root, fx, null, 0.4, false);
  assert.ok(dust.count < GRAVITY_DUST_MAX);
  prefix();
  tickGravityFx(root, fx, null, 0.5, false);
  prefix();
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
