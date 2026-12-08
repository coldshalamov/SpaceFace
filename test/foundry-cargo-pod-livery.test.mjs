// Foundry cargo pods carry a hazard band, a lot-number patch and a cage lamp at every body, so the
// freight reads as working cargo even when the LOD2 body is drawn 40 to 100 px across. The
// livery is vertex-coloured Band_*/Patch_*/Lamp_* geometry; colliders are untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const DIR = new URL('../assets/ships/release/parts/places/', import.meta.url);
const PODS = {
  place_cargo_pod_standard: { lod2: /^LOD2_/, band: [0xb1, 0x8a, 0x41] },
  place_cargo_pod_standard_breached: { lod2: /^/, band: [0xb1, 0x8a, 0x41] },
  place_cargo_pod_hazmat: { lod2: /^/, band: [0xa8, 0x32, 0x28] },
};
const lin = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };

for (const [id, spec] of Object.entries(PODS)) {
  test(`${id} carries band, patch and lamp at its far body`, async () => {
    const doc = await io.read(new URL(`${id}.glb`, DIR).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    const nodes = doc.getRoot().listNodes().filter((n) => n.getMesh());
    for (const prefix of ['Band_', 'Patch_', 'Lamp_']) {
      const hit = nodes.filter((n) => n.getName().replace(/^LOD\d_/, '').startsWith(prefix) && (id !== 'place_cargo_pod_standard' || n.getName().startsWith('LOD2_')));
      assert.ok(hit.length >= 1, `${id}: no ${prefix}* node at LOD2`);
    }
    const band = nodes.find((n) => /Band_/.test(n.getName()) && (id !== 'place_cargo_pod_standard' || n.getName().startsWith('LOD2_')));
    const prim = band.getMesh().listPrimitives()[0];
    const col = prim.getAttribute('COLOR_0');
    assert.ok(col, 'band has COLOR_0');
    const want = spec.band.map(lin);
    let sleeve = 0, black = 0;
    for (let i = 0; i < col.getCount(); i++) {
      const c = col.getElement(i, []);
      if (want.every((w, k) => Math.abs(w - c[k]) < 0.01)) sleeve++;
      if (c[0] < 0.01 && c[1] < 0.01 && c[2] < 0.01) black++;
    }
    assert.ok(sleeve >= 12 && black >= 12, `${id}: band needs a coloured sleeve and black chevrons (${sleeve}/${black})`);
    const lamp = nodes.find((n) => /Lamp_/.test(n.getName()) && (id !== 'place_cargo_pod_standard' || n.getName().startsWith('LOD2_')));
    const lampMat = lamp.getMesh().listPrimitives().map((p) => p.getMaterial()).find((m) => m.getEmissiveFactor().some((e) => e > 0));
    assert.ok(lampMat, 'lamp is emissive');
    assert.equal(lampMat.getExtension('KHR_materials_emissive_strength').getEmissiveStrength(), 2);
  });
}

test('the standard pod keeps its collider and carries the livery at all three bodies', async () => {
  const doc = await io.read(new URL('place_cargo_pod_standard.glb', DIR).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const names = doc.getRoot().listNodes().map((n) => n.getName());
  for (const lod of ['LOD0_', 'LOD1_', 'LOD2_']) for (const p of ['Band_', 'Patch_', 'Lamp_']) {
    assert.ok(names.some((n) => n.startsWith(lod + p)), `${lod}${p}* present`);
  }
  const src = await io.read(new URL('../assets/ships/parts/places/place_cargo_pod_standard.glb', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const hull = src.getRoot().listNodes().find((n) => n.getName() === 'COLLISION_HULL').getMesh().listPrimitives()[0].getAttribute('POSITION');
  assert.deepEqual([hull.getMin([]), hull.getMax([])].map((a) => a.map((v) => +v.toFixed(2))), [[-3.24, -1.58, -1.7], [3.24, 2.4, 1.7]]);
});
