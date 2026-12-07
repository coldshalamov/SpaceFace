// The Swarm round batches Foundry-tinted hulls. The opening warm must mint its batch specimen from
// a hull wearing the SAME tint (the set's own makeFoundryBodyLightMaterial), or it links an untinted
// program the round never uses and the tinted one links inside the round.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFoundryStoredLight, makeFoundryBodyLightMaterial, FOUNDRY_BODY_LIGHT_PROGRAM } from '../src/render/arenaSets/foundryStoredLightMaterial.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { mintRigidOpaqueBatchSpecimen, planRigidOpaqueBatchSpecimenGroups } from '../src/render/rigidOpaqueBatch.js';

function hull(material) {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 8), material);
  root.add(mesh);
  return root;
}
function specimenKeyFor(root) {
  const plan = planRigidOpaqueBatchSpecimenGroups([root], { isTransformOnlySource: () => true });
  assert.equal(plan.groups.length, 1, 'one batch family');
  const specimen = mintRigidOpaqueBatchSpecimen(plan.groups[0]);
  assert.ok(specimen, 'a specimen mints');
  const key = specimen.material.customProgramCacheKey();
  return { key, group: plan.groups[0].key };
}

test('a specimen minted from a Foundry-tinted hull carries the round\'s tinted program key; an untinted one does not', (t) => {
  const bake = { minX: -40, minZ: -40, maxX: 40, maxZ: 40, width: 2, height: 2, layers: new Uint8Array(16) };
  const lighting = createFoundryStoredLight(bake, (texture) => { t.after(() => texture.dispose()); return texture; });
  const source = new THREE.MeshStandardMaterial({ color: 0x889099 });
  assert.equal(installIllustratedSurface(source), true, 'a real hull carries the illustrated surface');
  const tintedMaterial = makeFoundryBodyLightMaterial(source, lighting);
  const tinted = specimenKeyFor(hull(tintedMaterial));
  const plainSource = new THREE.MeshStandardMaterial({ color: 0x889099 });
  installIllustratedSurface(plainSource);
  const plain = specimenKeyFor(hull(plainSource));
  assert.ok(!plain.key.includes(FOUNDRY_BODY_LIGHT_PROGRAM), 'the old warm minted the untinted program');
  assert.ok(tinted.key.endsWith(FOUNDRY_BODY_LIGHT_PROGRAM) || tinted.key.includes(FOUNDRY_BODY_LIGHT_PROGRAM),
    `the tinted specimen carries the Foundry token (${tinted.key})`);
  assert.notEqual(tinted.group, plain.group, 'tinted and untinted hulls are different batch families');
  // the round's batch material is the same clone path over the same tinted source
  const roundKey = specimenKeyFor(hull(makeFoundryBodyLightMaterial(source, lighting)));
  assert.equal(roundKey.key, tinted.key, 'a second hall tint of the same source keys identically');
  assert.equal(roundKey.group, tinted.group, 'and joins the same batch family, so the warmed key is the round\'s key');
});
