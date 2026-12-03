import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { BufferGeometry, Float32BufferAttribute } from 'three';

export async function seatTritonAperture(input, output) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const document = await io.read(input);
  const root = document.getRoot();
  if (root.getAsset().extras?.spacefaceAsset?.assetId !== 'place_triton_aperture_monolith') {
    throw new Error('Expected the authored Triton Aperture Monolith.');
  }
  const lamp = root.listNodes().find((node) => node.getName() === 'ApertureLamp');
  const [primitive] = lamp?.getMesh()?.listPrimitives() ?? [];
  const material = primitive?.getMaterial();
  if (material?.getName() !== 'ApertureLamp' || primitive.listSemantics().length !== 2) {
    throw new Error('Expected the Triton signal primitive with position and normal.');
  }

  // The hexagonal perimeter sits inside the lintel's +X face (0.14 m).
  // A shallow two-point ridge facets the exposed lens. The stone closes the back.
  const rim = 0.135;
  const ridge = 0.166;
  const vertices = [
    [rim, 1.820, -0.118],
    [rim, 1.872, -0.066],
    [rim, 1.872, 0.066],
    [rim, 1.820, 0.118],
    [rim, 1.768, 0.066],
    [rim, 1.768, -0.066],
    [ridge, 1.823, -0.047],
    [ridge, 1.823, 0.047],
  ];
  const triangles = [
    [0, 1, 6], [5, 0, 6],
    [1, 2, 7], [1, 7, 6],
    [2, 3, 7], [3, 4, 7],
    [4, 5, 6], [4, 6, 7],
  ];
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(
    triangles.flatMap((face) => face.flatMap((index) => vertices[index])),
    3,
  ));
  geometry.computeVertexNormals();
  primitive.setIndices(null);
  for (const [semantic, attribute] of [['POSITION', 'position'], ['NORMAL', 'normal']]) {
    primitive.getAttribute(semantic).setType(Accessor.Type.VEC3)
      .setArray(geometry.getAttribute(attribute).array);
  }
  material.setBaseColorFactor([0.035, 0.17, 0.19, 1])
    .setEmissiveFactor([0.025, 0.19, 0.2]).setRoughnessFactor(0.27).setMetallicFactor(0.12);
  await io.write(output, document);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , input, output] = process.argv;
  if (!input || !output) throw new Error('Usage: node tools/art/seat-triton-aperture.mjs input.glb output.glb');
  await seatTritonAperture(resolve(input), resolve(output));
}
