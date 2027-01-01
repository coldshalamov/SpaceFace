import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeBasaltBandGeo, makeCellBlockGeos, makeCourierPodGeo, makeCrateStackGeo,
  makeIceSheenGeo, makeMachine, makeScorchPlateGeo, makeVentedScarGeo, makeWorksChipGeo,
} from '../src/render/asteroidInteriorPreview.js';
import { makeWorksClamps, makeWorksFooting } from '../src/render/worksHardware.js';
import {
  WORKS_CELL_GEOMETRY_OPTIONS, armWorksPulse, advanceWorksPulse, patchRockUvWindow, worksBoreStage, worksCellPadLocalTop,
} from '../src/ui/asteroid/asteroidRenderer3d.js';

test('Works equipment shares one bolted footing and preserves moving parts and independent lamps', () => {
  const footing = makeWorksFooting(2);
  const a = makeMachine('robot_factory', 2, null, footing);
  const b = makeMachine('cryo_condenser', 2, null, footing);
  for (const { group, dyn } of [a, b]) {
    let mounts = 0, rotorDraws = 0;
    group.traverse(n => { if (n.geometry === footing) mounts++; });
    dyn.orbit.traverse(n => { if (n.isMesh) rotorDraws++; });
    assert.equal(mounts, 1);
    assert.equal(rotorDraws, 1);
    assert.equal(dyn.lampAnchor.material.id, dyn.lamp.id);
  }
  assert.notEqual(a.dyn.lamp.id, b.dyn.lamp.id);
  footing.computeBoundingBox();
  assert.equal(footing.boundingBox.min.z, 0);
  assert.ok(footing.boundingBox.max.x <= 1 && footing.boundingBox.min.y >= -1);
  assert.equal(footing.groups.length, 0);
});

test('one contact mesh keeps each jaw at its worked face and filters gas-only or empty neighbours', () => {
  const cells = [
    { dx: 1, dy: 0, kind: 'ore' }, { dx: -1, dy: 1, kind: 'gas' }, { dx: 0, dy: -1, kind: 'empty' },
  ];
  const tint = c => c.kind === 'ore' ? 0xff0000 : 0x00ff00;
  const both = makeWorksClamps(cells, false, 1, tint);
  const gas = makeWorksClamps(cells, true, 1, tint);
  assert.equal(makeWorksClamps([cells[0], cells[2]], true, 1, tint), null);
  assert.equal(both.groups.length, 0);
  assert.equal(both.index.count, 2 * gas.index.count);
  const { color, position } = both.attributes;
  const centers = [[], []];
  for (let i = 0; i < color.count; i++) {
    if (color.getX(i) === 1) centers[0].push(i);
    if (color.getY(i) === 1) centers[1].push(i);
  }
  for (const [j, vertices] of centers.entries()) {
    const x = vertices.reduce((sum, i) => sum + position.getX(i), 0) / vertices.length;
    const y = vertices.reduce((sum, i) => sum + position.getY(i), 0) / vertices.length;
    assert.ok(Math.abs(x - cells[j].dx * 0.52) < 1e-5);
    assert.ok(Math.abs(y - cells[j].dy * 0.52) < 1e-5);
  }
});

test('fallback ice has distinct full-depth facets and pale fracture edges in a single bucket', () => {
  const variants = [makeIceSheenGeo(0), makeIceSheenGeo(1)];
  assert.notDeepEqual(variants[0].attributes.position.array, variants[1].attributes.position.array);
  for (const ice of variants) {
    ice.computeBoundingBox();
    assert.ok(ice.boundingBox.min.z < 0 && ice.boundingBox.max.z > 0.2);
    assert.equal(ice.groups.length, 0);
    assert.equal(ice.attributes.position.count, ice.attributes.color.count);
    assert.ok(new Set(ice.attributes.color.array).size > 4);
    for (const attr of Object.values(ice.attributes)) assert.ok(attr.array.every(Number.isFinite));
  }
});

test('Works uses shallower joints while preserving the shared footprint and facet contract', () => {
  const defaults = makeCellBlockGeos();
  const explicitDefaults = makeCellBlockGeos({ jointOcclusion: 0.14, wallTopOcclusion: 0.17, grooveDepthScale: 1 });
  const works = makeCellBlockGeos(WORKS_CELL_GEOMETRY_OPTIONS);
  try {
    assert.equal(works.length, defaults.length);
    for (let i = 0; i < defaults.length; i++) {
      const base = defaults[i];
      const alternate = works[i];
      for (const name of ['position', 'normal', 'uv', 'color', 'sfFacet']) {
        assert.deepEqual(base.attributes[name].array, explicitDefaults[i].attributes[name].array);
        assert.equal(base.attributes[name].count, alternate.attributes[name].count);
      }
      assert.deepEqual(base.attributes.sfFacet.array, alternate.attributes.sfFacet.array);
      // The face grows toward the same full cell footprint and its relief stays shallower.
      assert.ok(Math.abs(alternate.attributes.position.array[0]) > Math.abs(base.attributes.position.array[0]));
      assert.ok(alternate.attributes.position.array[2] < base.attributes.position.array[2]);
      // Face and bevel UVs continue to project from their actual local XY positions.
      for (let vertex = 0; vertex < 36; vertex++) {
        assert.ok(Math.abs(alternate.attributes.uv.getX(vertex) - (alternate.attributes.position.getX(vertex) + 0.5)) < 1e-6);
        assert.ok(Math.abs(alternate.attributes.uv.getY(vertex) - (alternate.attributes.position.getY(vertex) + 0.5)) < 1e-6);
      }
      base.computeBoundingBox();
      alternate.computeBoundingBox();
      assert.ok(Math.abs(alternate.boundingBox.max.z - worksCellPadLocalTop(i)) < 1e-6,
        'ore and other seated details must follow the visible face height');
      assert.equal(base.boundingBox.min.x, alternate.boundingBox.min.x);
      assert.equal(base.boundingBox.max.x, alternate.boundingBox.max.x);
      assert.equal(base.boundingBox.min.y, alternate.boundingBox.min.y);
      assert.equal(base.boundingBox.max.y, alternate.boundingBox.max.y);
      assert.ok(Math.min(...alternate.attributes.color.array) >= Math.min(...base.attributes.color.array));
      assert.ok(alternate.attributes.color.array.some((value, n) => value > base.attributes.color.array[n]));
    }
  } finally {
    for (const geo of [...defaults, ...explicitDefaults, ...works]) geo.dispose();
  }
});

test('the rock projection binds all surface-map channels to one shared UV window', () => {
  const mat = {};
  patchRockUvWindow(mat);
  const shader = {
    vertexShader: '#include <common>\n#include <uv_vertex>',
    fragmentShader: '#include <common>\n#include <normal_fragment_maps>',
  };
  mat.onBeforeCompile(shader);
  for (const channel of ['vMapUv', 'vNormalMapUv', 'vAoMapUv', 'vRoughnessMapUv', 'vMetalnessMapUv']) {
    assert.match(shader.vertexShader, new RegExp(`\\b${channel}\\s*=\\s*sfWin\\s*;`));
  }
  assert.match(shader.vertexShader, /instanceMatrix\s*\*\s*#endif\s*vec4\( position, 1\.0 \)/);
  assert.ok(mat.customProgramCacheKey().includes('sf-ast-rock-uv'));
});

test('damage stages appear only after damage and persist until the cell is empty', () => {
  assert.equal(worksBoreStage(null), -1);
  assert.equal(worksBoreStage({ type: 'rock', hp: 10, maxHp: 10 }), -1);
  const early = worksBoreStage({ type: 'rock', hp: 9, maxHp: 10 });
  const late = worksBoreStage({ type: 'rock', hp: 2, maxHp: 10 });
  assert.ok(early.stage < late.stage);
  assert.equal(worksBoreStage({ type: 'empty', hp: 0, maxHp: 10 }), -1);
});

test('a pooled contact pulse expires on frame time and reuse restores other event styling', () => {
  let scale = 0;
  const pulse = { t: 0, mat: { opacity: 0 }, mesh: { visible: true, scale: { setScalar(n) { scale = n; } } } };
  armWorksPulse(pulse, 0.22, true);
  advanceWorksPulse(pulse, 0.11, 1);
  const contactScale = scale;
  const contactOpacity = pulse.mat.opacity;
  assert.ok(contactScale > 0 && contactOpacity > 0);
  advanceWorksPulse(pulse, 0.11, 1);
  assert.equal(pulse.t, 0);
  assert.equal(pulse.mesh.visible, false);
  pulse.mesh.visible = true;
  armWorksPulse(pulse, 0.6);
  advanceWorksPulse(pulse, 0.3, 1);
  assert.ok(scale > contactScale);
  assert.ok(pulse.mat.opacity > contactOpacity);
  advanceWorksPulse(pulse, 0.3, 1);
  assert.equal(pulse.mesh.visible, false);
});

test('broken rock and vent lips keep flat facets, finite normals and an open breach', () => {
  const lip = makeVentedScarGeo();
  const band = makeBasaltBandGeo(2);
  const chip = makeWorksChipGeo();
  const flake = makeWorksChipGeo(true);
  assert.equal(chip.attributes.position.count, 36);
  assert.equal(flake.attributes.position.count, 36);
  assert.notDeepEqual(chip.attributes.position.array, flake.attributes.position.array);
  for (const g of [lip, band, chip, flake, makeScorchPlateGeo(1)]) {
    const { position, normal } = g.attributes;
    assert.equal(g.groups.length, 0);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      assert.ok(Math.abs(x) < .65 && Math.abs(y) < .65 && Math.abs(z) < .65);
      assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < .0001);
      if (g === lip) assert.ok(Math.abs(y) > .03);
    }
  }
});

test('each load stage remains one freight mesh with tied lids and a clear floor', () => {
  const sizes = [1, 2, 3, 4, 6];
  for (let i = 0; i < sizes.length; i++) {
    const g = makeCrateStackGeo(i + 1);
    g.computeBoundingBox();
    assert.equal(g.groups.length, 0);
    assert.equal(g.boundingBox.min.z, 0);
    assert.ok(g.boundingBox.max.z <= .53);
    assert.equal(g.attributes.color.count, g.attributes.position.count);
    assert.ok(g.index.count / 3 <= sizes[i] * 80);
    assert.ok(g.boundingBox.max.x < .3 && g.boundingBox.min.x > -.3);
  }
  const pod = makeCourierPodGeo();
  pod.computeBoundingBox();
  assert.ok(pod.boundingBox.max.y > .42 && pod.boundingBox.min.y < -.30);
  assert.ok(pod.attributes.position.count / 3 < 500);
});

test('Works fixed iron shares a draw without capturing the ram, sled or status lamp', () => {
  for (const [kind, base, limit] of [['charge_press', .05, 5], ['seismic_brace', 0, 5], ['mass_driver', 0, 6]]) {
    const { group, dyn } = makeMachine(kind, 2, null);
    assert.equal(dyn.piston.parent, group);
    assert.equal(dyn.pistonBase, 2 * base);
    assert.equal(dyn.lampAnchor.material, dyn.lamp);
    let draws = 0;
    group.traverse(o => {
      if (!o.isMesh) return;
      draws++;
      assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));
    });
    assert.ok(draws <= limit, kind);
    const lampPosition = dyn.lampAnchor.position.clone();
    dyn.piston.position.x -= .18;
    assert.deepEqual(dyn.lampAnchor.position, lampPosition);
  }
});
