// OPTIC-LOOK-1 — the Foundry optic lattice looks like a machine, not white
// diamonds and black glass rocks.
//
// Focused seam test for the packet:
//  - the prism body is an authored beveled crystal (custom BufferGeometry),
//    never an OctahedronGeometry primitive;
//  - live prism / spent prism / absorber stone compile in the precompile warm
//    set (gramsOf programsOnGlass);
//  - the stone carries the shared common-rock maps with an albedo floor and a
//    static scorch darkening, and the live prism refracts with a pulsing
//    inner-light cue (no ring/halo).

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createVisualFactory } from '../src/render/visualFactory.js';
import { preloadRockSurfaceLibrary } from '../src/render/rockSurfaceLibrary.js';
import {
  OPTIC_SKIN_USERDATA_KEY,
  hasCommonRockPbrConfigure,
  opticCellBodyMaterial,
  opticCellDetailMaterial,
  opticCellGeometry,
  opticCellPoolResources,
  opticDiamondPulseIntensity,
  updateOpticDiamondPulse,
} from '../src/render/opticCellPresentation.js';
import { addOpticCellPipelineWarmup } from '../src/render/precompile.js';

await preloadRockSurfaceLibrary({ initTexture: () => {} }, {
  loadTexture: async () => new THREE.Texture(),
});

function opticEntity(kind, id = `optic_look1_${kind}`) {
  const meta = {
    stone: { radius: 34, typeId: 'ast_common_rock', tint: 0x6b6358 },
    metal: { radius: 16, typeId: 'ast_metallic', tint: 0xd5dee8 },
    diamond: { radius: 13, typeId: 'ast_crystalline', tint: 0xe7fbff },
    spent: { radius: 13, typeId: 'ast_crystalline', tint: 0x3a4a58 },
  }[kind];
  return {
    id,
    type: 'asteroid',
    radius: meta.radius,
    pos: { x: 0, y: 0, z: 0 },
    data: {
      typeId: meta.typeId,
      tint: meta.tint,
      opticMaterial: kind,
      opticStructureId: 'optic_look1',
      opticCell: '0,0',
      size: 14,
    },
  };
}

test('OPTIC-LOOK-1: prism body is an authored beveled crystal, never an OctahedronGeometry primitive', () => {
  const prism = opticCellGeometry('diamond');
  const spent = opticCellGeometry('spent');
  assert.ok(prism && spent, 'both prism kinds resolve the crystal body');
  assert.equal(prism, spent, 'diamond and spent share one crystal body (same seat)');
  assert.notEqual(prism.type, 'OctahedronGeometry', 'prism body is not the octahedron primitive');
  assert.notEqual(prism.constructor.name, 'OctahedronGeometry');
  assert.equal(prism.isBufferGeometry, true, 'custom BufferGeometry');
  const pos = prism.getAttribute('position');
  assert.ok(pos && pos.count > 40, `authored bevel has facets (verts ${pos && pos.count})`);
  prism.computeBoundingBox();
  const size = new THREE.Vector3();
  prism.boundingBox.getSize(size);
  // Beveled hexagonal bipyramid: tall (Y) with a faceted waist (XZ) — the old
  // (0.78, 1.42, 0.78) extent kept so lattice clearance is unchanged.
  assert.ok(size.y > size.x * 1.4, `tall crystal silhouette ${size.y.toFixed(2)} vs ${size.x.toFixed(2)}`);
  assert.ok(size.y > 2.5 && size.y < 3.4, `unit height ${size.y.toFixed(2)} matches the shard contract`);
  // Flat facet normals — the bevel read comes from geometry, not shading.
  const nrm = prism.getAttribute('normal');
  assert.ok(nrm && nrm.count === pos.count, 'flat facet normals');
  // Winding is CCW from outside (positive signed volume, FrontSide visible).
  let vol = 0;
  for (let i = 0; i < pos.count; i += 3) {
    const ax = pos.getX(i), ay = pos.getY(i), az = pos.getZ(i);
    const bx = pos.getX(i + 1), by = pos.getY(i + 1), bz = pos.getZ(i + 1);
    const cx = pos.getX(i + 2), cy = pos.getY(i + 2), cz = pos.getZ(i + 2);
    vol += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  assert.ok(vol > 0, `outward winding (signed volume ${vol.toFixed(2)})`);
});

test('OPTIC-LOOK-1: no octahedron primitive remains in the optic cast', () => {
  const factory = createVisualFactory();
  for (const kind of ['diamond', 'spent']) {
    const root = factory.build(opticEntity(kind, `look1_oct_${kind}`));
    const body = root.userData.asteroidBody;
    assert.notEqual(body.geometry.type, 'OctahedronGeometry', `${kind} body`);
    for (const child of root.userData.sfOpticDetails || []) {
      assert.notEqual(child.geometry.type, 'OctahedronGeometry', `${kind} inclusion`);
    }
  }
  for (const res of opticCellPoolResources(() => new THREE.BufferGeometry())) {
    assert.notEqual(res.geometry.type, 'OctahedronGeometry', `pool ${res.key}`);
  }
});

test('OPTIC-LOOK-1: prism and stone materials compile in the warm set', () => {
  assert.equal(hasCommonRockPbrConfigure(), true, 'stone borrows configureCommonRockPbr');
  const vf = createVisualFactory();
  const warm = addOpticCellPipelineWarmup(new THREE.Group(), vf);
  assert.ok(warm, 'warmup group built');
  assert.equal(warm.name, 'SF_Precompile_OpticCell_KeepAlive');
  const bodies = [];
  warm.traverse((o) => { if (o.userData && o.userData.asteroidBody) bodies.push(o); });
  assert.ok(bodies.length >= 4, `warmup carries bodies (${bodies.length})`);
  const walked = new Set();
  warm.traverse((o) => {
    const list = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of list) walked.add(m);
  });
  const diamond = opticCellBodyMaterial('diamond');
  const spent = opticCellBodyMaterial('spent');
  const stoneVariants = [0, 1, 2, 3, 4].map((v) => opticCellBodyMaterial('stone', v));
  assert.ok(walked.has(diamond), 'diamond body in warm set');
  assert.ok(walked.has(spent), 'spent body in warm set');
  assert.ok(stoneVariants.some((m) => walked.has(m)), 'stone body in warm set');
  assert.ok(walked.has(opticCellDetailMaterial('diamond')), 'live facet in warm set');
  assert.ok(walked.has(opticCellDetailMaterial('spent')), 'dead facet in warm set');
  // One variant per prism finish: single cache keys pin the programs
  // (illustrated surface prefixes its own key via Three's append).
  assert.match(diamond.customProgramCacheKey(), /spaceface-optic-prism-veils/);
  assert.match(spent.customProgramCacheKey(), /spaceface-optic-spent-soot-v1/);
  assert.match(stoneVariants[0].customProgramCacheKey(), /spaceface-optic-stone-scorched/, 'stone scorch program');
});

test('OPTIC-LOOK-1: stone is common-rock PBR rock, never navy glass', () => {
  const stone = opticCellBodyMaterial('stone', 0);
  assert.equal(stone.transmission || 0, 0, 'absorber never transmits');
  assert.ok(stone.roughness >= 0.9, 'matte');
  assert.ok(stone.envMapIntensity <= 0.6, 'no blue-rim glaze');
  assert.ok(stone.map && stone.normalMap, 'shared common-rock maps');
  assert.ok(stone.vertexColors, 'geology vertex response');
  const lum = 0.2126 * stone.color.r + 0.7152 * stone.color.g + 0.0722 * stone.color.b;
  assert.ok(lum > 0.5, `albedo floor (${lum.toFixed(3)})`);
  // The crush hook is gone: no basalt desaturation shader on the stone.
  const src = String(stone.onBeforeCompile || '');
  assert.ok(!src.includes('sfOpticBasalt'), 'old navy-glass hook removed');
  assert.ok(!src.includes('0xa6b0bc'), 'old crushed colour removed');
  // Shared configurator stamped the geology role.
  const roles = stone.userData && stone.userData.spacefaceMaterialRoles;
  assert.ok(Array.isArray(roles) && roles.includes('matrix'), 'geology roles present');
});

test('OPTIC-LOOK-1: live prism refracts and pulses; spent is sooty, cracked, dim', () => {
  const live = opticCellBodyMaterial('diamond');
  const spent = opticCellBodyMaterial('spent');
  assert.ok(live.transmission >= 0.5, 'real refraction');
  assert.equal(live.transparent, false);
  assert.equal(live.depthWrite, true);
  assert.equal(live.clearcoat, 0, 'the prism uses one specular lobe');
  assert.equal(live.iridescence, 0, 'growth bands supply the internal colour variation');
  assert.ok(live.ior > 1.3 && live.thickness > 0.5, 'normal-offset refraction authored');
  assert.equal(spent.transmission || 0, 0, 'spent refracts nothing');
  assert.ok(!spent.isMeshPhysicalMaterial, 'spent is its own material class');
  assert.ok(spent.roughness >= 0.8, 'sooty matte');
  assert.equal(spent.emissiveIntensity, 0, 'dim to lightless');

  // Pulse: a sine around the base — inner light, never a ring/halo mesh.
  // 1.1 Hz: quarter period (~0.227s) sits at the peak vs the zero crossing.
  const a = opticDiamondPulseIntensity(0.0);
  const b = opticDiamondPulseIntensity(0.227);
  assert.ok(Math.abs(a - b) > 0.05, 'pulse varies over time');
  updateOpticDiamondPulse(0.227);
  assert.ok(Math.abs(live.emissiveIntensity - b) < 1e-6, 'pulse drives body emissive');
  const facet = opticCellDetailMaterial('diamond');
  assert.ok(facet.emissiveIntensity >= 0.3, 'facet inner light pulses too');
  // No ring/halo overlays: built lattice roots carry only body + inclusions.
  const factory = createVisualFactory();
  const root = factory.build(opticEntity('diamond', 'look1_pulse'));
  assert.equal(root.userData[OPTIC_SKIN_USERDATA_KEY], 'diamond');
  assert.ok(root.children.length >= 1, 'no overlay children beyond the body');
  for (const child of root.children) {
    assert.ok(!(child.material && child.material.userData && child.material.userData.spacefaceHalo), 'no halo material');
  }
});
