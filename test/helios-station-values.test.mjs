// Helios berth fixtures: four floodlight masts and four lane beacon posts carry the node names the
// berth work-lights job binds, inside their triangle budgets, and LOD1 keeps only the lit heads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PATH = new URL('../assets/ships/parts/places/place_station_trade_hub.glb', import.meta.url);

function readGlb() {
  const buf = readFileSync(PATH);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  return json;
}

function trianglesOf(json, mesh) {
  let tris = 0;
  for (const prim of mesh.primitives) {
    const count = prim.indices !== undefined ? json.accessors[prim.indices].count : json.accessors[prim.attributes.POSITION].count;
    tris += count / 3;
  }
  return tris;
}

function fixtureMeshes(json, lod, kind) {
  return json.meshes.filter((m) => m.name.startsWith(`LOD${lod}_${kind}_`));
}

test('eight berth fixtures exist under the names the work-lights job binds', () => {
  const json = readGlb();
  const names = new Set(json.nodes.map((n) => n.name));
  for (let n = 1; n <= 4; n += 1) {
    assert.ok([...names].some((x) => x.startsWith(`LOD0_Light_Berth_${n}_`)), `Light_Berth_${n} mast is missing`);
    assert.ok([...names].some((x) => x.startsWith(`LOD0_Beacon_Lane_${n}_`)), `Beacon_Lane_${n} post is missing`);
  }
});

test('the four masts and four beacon posts add at most 600 triangles to LOD0 and only lamp heads to LOD1', () => {
  const json = readGlb();
  const lod0 = ['Light_Berth', 'Beacon_Lane'].flatMap((k) => fixtureMeshes(json, 0, k));
  const lod0Tris = lod0.reduce((sum, m) => sum + trianglesOf(json, m), 0);
  assert.ok(lod0Tris > 0 && lod0Tris <= 600, `LOD0 fixture triangles ${lod0Tris} over budget`);
  // LOD1 carries the lit heads and lenses only: no mast or post structure (gunmetal / graphite).
  const lod1 = ['Light_Berth', 'Beacon_Lane'].flatMap((k) => fixtureMeshes(json, 1, k));
  assert.equal(lod1.length, 8, 'LOD1 keeps one lit head per fixture');
  const lod1Tris = lod1.reduce((sum, m) => sum + trianglesOf(json, m), 0);
  assert.ok(lod1Tris <= 8 * 12, `LOD1 fixture triangles ${lod1Tris} must stay emissive quads only`);
});
