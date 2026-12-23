// CX-001: the Swarm Foundry hall was 18 draws but ~half the frame's triangles. This pins what the set
// submits (every instance, no culling) so it cannot grow back: authored props at the far LOD the
// gameplay camera needs, and the code-built plating/boxes/paint without faces the camera never sees.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { measureFoundry } from '../scripts/engine/triangle-budget.mjs';

// Before CX-001: 488,118 (lod1 far props, 22-tri plates, 20-tri paint boxes, 20-tri machinery boxes). Raise only with a still.
const FOUNDRY_TRIANGLE_BUDGET = 320000;

for (const root of ['dev', 'release']) {
  test(`Foundry static triangles stay under budget (${root} assets)`, async () => {
    const r = await measureFoundry({ root });
    assert.ok(r.total <= FOUNDRY_TRIANGLE_BUDGET,
      `Foundry hall submits ${r.total} triangles (budget ${FOUNDRY_TRIANGLE_BUDGET}); `
      + `props ${r.propTotal}, code-built ${r.proceduralTotal}. Re-run decimate-place-lods or cut the new mesh.`);
  });
}

test('Foundry props mount only authored far LODs (the wing pieces LOD1, everything else LOD2)', async () => {
  const { foundryPropJobs } = await import('../src/render/arenaSets/foundrySet.js');
  const wing = new Set(['Foundry conveyor truss', 'Foundry panel racks', 'Foundry maintenance gantries']);
  for (const [file, , name, lod] of foundryPropJobs()) {
    assert.equal(lod, wing.has(name) ? 'lod1' : 'lod2', `${name} (${file}) mounts ${lod}; LOD0 is never drawn by the hall`);
  }
});

test('every instanced mesh the set mounts has a row in foundryProceduralMeshes', async () => {
  const { foundryProceduralMeshes } = await import('../src/render/arenaSets/foundrySet.js');
  const counted = new Set(foundryProceduralMeshes().map(row => row.name.replace(/ \(capacity\)$/, '')));
  const source = readFileSync(new URL('../src/render/arenaSets/foundrySet.js', import.meta.url), 'utf8');
  const mounted = [...source.matchAll(/(?:steelB|b)locks\(root, '([^']+)'/g)].map(match => match[1]);
  assert.ok(mounted.length >= 10, 'found the blocks() mounts');
  for (const name of mounted) assert.ok(counted.has(name), `"${name}" is mounted by foundrySet.js but not counted in the triangle budget`);
});

test('decimated far LODs stay within their triangle ceilings and ordered', async () => {
  const { glbTrianglesByLod } = await import('../scripts/engine/triangle-budget.mjs');
  for (const [file, maxLod2] of [
    ['place_container_rack', 2100], ['place_maintenance_gantry', 1200],
    ['place_conveyor_truss', 450], ['place_cargo_pod_standard', 1350]]) {
    const t = await glbTrianglesByLod(new URL(`../assets/ships/parts/places/${file}.glb`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    assert.ok(t.lod2 <= maxLod2, `${file} LOD2 is ${t.lod2}, expected <= ${maxLod2}`);
    assert.ok(t.lod2 < t.lod1 && t.lod1 < t.lod0, `${file} LODs must stay ordered (${t.lod0}/${t.lod1}/${t.lod2})`);
  }
});
