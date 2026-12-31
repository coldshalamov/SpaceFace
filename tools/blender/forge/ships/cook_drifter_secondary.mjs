// The inspected Drifter source inputs are the LOD0/1 GLBs from 37acea1bad.
// Run: node tools/blender/forge/ships/cook_drifter_secondary.mjs <input-dir> <output-dir>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { joinPrimitives } from '@gltf-transform/functions';

const SOURCES = [
  ['drifter_production_v1.glb', '97638aae91c97f9523fc7dca9c53f55e256adb42d1b76b00c5012b5477f401fa'],
  ['drifter_production_v1_lod1.glb', 'c9308d45b4260aa8184d289a94af00df4ccd8efd6dd7f0769e66d7cf1dc7ca4b'],
];
// Cargo rebuild uses the same crane and turret. Pin the inspected cooked
// inputs separately so the original recipe remains reproducible.
const CARGO = new Map([
  ['drifter_production_v1.glb', 'bea56b2edeb7485dd3748ffce7e578d4dd850f8018a7e77f9e6aa1af538e0dde'],
  ['drifter_production_v1_lod1.glb', 'd0f983934a21aec46825be6b2bea7d8307adf44ceebae6fb906ca49407509ffc'],
]);
const PREFIX = 'LOD0_MOTION_HULL_CORE_HOOK_SECONDARY_';
const PAIRS = [
  ['CRANE_Warning', 'TURRET_Hull', 'Hull'],
  ['CRANE_Mechanical', 'TURRET_Mechanical', 'Mechanical'],
];
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function mergeSecondary(document, [first, second, finish]) {
  const nodes = document.getRoot().listNodes();
  const pair = [first, second].map((suffix) => nodes.find((node) => node.getName() === PREFIX + suffix));
  assert.ok(pair.every(Boolean), 'Both named source leaves must exist');
  const parent = pair[0].getParentNode();
  assert.equal(parent?.getName(), 'MOTION_HULL_CORE');
  assert.equal(pair[1].getParentNode(), parent);
  const meshes = pair.map((node) => {
    assert.deepEqual(node.getMatrix(), IDENTITY);
    assert.equal(node.listChildren().length, 0);
    const mesh = node.getMesh();
    assert.equal(mesh?.listPrimitives().length, 1);
    return mesh;
  });
  const primitives = meshes.map((mesh) => mesh.listPrimitives()[0]);
  assert.equal(primitives[0].getMaterial(), primitives[1].getMaterial());
  assert.equal(primitives[0].getMaterial()?.getName(), `Material_${finish}`);

  const joined = joinPrimitives(primitives);
  const name = `${PREFIX}COMBINED_${finish}`;
  pair[0].setName(name).setMesh(document.createMesh(name).addPrimitive(joined));
  pair[1].dispose();
  for (let i = 0; i < meshes.length; i++) {
    const primitive = primitives[i];
    const accessors = [...primitive.listAttributes(), primitive.getIndices()];
    meshes[i].dispose();
    primitive.dispose();
    for (const accessor of accessors) {
      if (accessor.listParents().every((owner) => owner.propertyType === 'Root')) accessor.dispose();
    }
  }
}

const [inputArg, outputArg] = process.argv.slice(2);
assert.ok(inputArg && outputArg, 'Supply the input and output directories');
const input = await realpath(inputArg);
const output = resolve(outputArg);
await mkdir(output, { recursive: true });
assert.notEqual(await realpath(output), input, 'Write candidates to a separate directory');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const [file, sourceSha256] of SOURCES) {
  const source = await readFile(join(input, file));
  const hash = createHash('sha256').update(source).digest('hex');
  assert.ok(hash === sourceSha256 || hash === CARGO.get(file), `Unexpected source for ${file}`);
  const document = await io.readBinary(source);
  for (const pair of PAIRS) mergeSecondary(document, pair);
  await io.write(join(output, file), document);
}
