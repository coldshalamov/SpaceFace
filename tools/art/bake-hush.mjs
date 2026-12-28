// Recut the boundary of the Hush, keeping its dark face, volume and centre.
// node tools/art/bake-hush.mjs <output.glb>
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../../assets/ships/parts/places/place_hush_gap.glb', import.meta.url));
const out = process.argv[2];
if (!out || resolve(out) === resolve(file)) throw Error('Supply a separate staging path.');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(file);
const root = doc.getRoot();
const primitive = root.listMeshes()[0].listPrimitives()[0];
const material = primitive.getMaterial();
if (material.getName() !== 'HushVoidDisc') throw Error('Expected the inner face of the Hush');
const scene = root.listScenes()[0], bounds = getBounds(scene);

// A lightless shadow with the last trace of a cold sky at the limb.
// The two inner faces share one equator. They face the pilot inside the
// shadow, leaving the near surface open and the flight plane readable.
const count = 104, pos = [], normal = [], rgb = [], indices = [];
function point(r, y, a, tilt, shade) {
  const x = Math.cos(a), z = Math.sin(a);
  pos.push(r * x, y, r * z);
  normal.push(-x * Math.cos(tilt), -Math.sin(tilt), -z * Math.cos(tilt));
  for (const c of shade) rgb.push(Math.round(Math.min(c, 1) * 255));
  return pos.length / 3 - 1;
}
const limb = [];
for (let j = 0; j < count; j++) {
  const a = 2 * Math.PI * j / count;
  limb.push(point(1, 0, a, 0, [.011, .018, .036]));
}
for (const side of [-1, 1]) {
  const pole = side * Math.PI / 2;
  const centre = point(0, side * .05, 0, pole, [0, 0, 0]);
  const rows = [];
  for (let j = 0; j < count; j++) {
    const a = 2 * Math.PI * j / count;
    const lit = (.5 + .5 * Math.cos(a + .74)) ** 4;
    const echo = (.5 + .5 * Math.cos(a - 2.72)) ** 17;
    const flare = (.5 + .5 * Math.cos(a + .42)) ** 170;
    const sweep = Math.sin(4 * a + side) * Math.cos(9 * a - .25);
    const rim = .15 + .55 * lit + .21 * echo + .08 * sweep;
    const glow = .018 + .982 * lit + .21 * echo;
    rows.push([
      point(.82 - .19 * lit, side * .05, a, pole, [0, 0, 0]),
      point(.94 - .067 * lit + .008 * sweep, side * .049, a, pole * .97,
        [.012 * glow, .025 * glow, .057 * glow]),
      point(.972 - .032 * lit + .006 * sweep, side * .044, a, pole * .85,
        [.019 * rim, .12 * rim, .4 * rim]),
      point(.987 - .009 * lit + .002 * sweep, side * .031, a, pole * .68,
        [.06 * rim + .74 * flare + .17 * echo, .53 * rim + .57 * flare, 1.2 * rim + .17 * flare]),
      point(.995, side * .014, a, pole * .37, [.014 * rim, .052 * rim, .118 * rim]),
      limb[j],
    ]);
  }
  const face = (a, b, c) => side > 0 ? indices.push(a, b, c) : indices.push(a, c, b);
  for (let j = 0; j < count; j++) {
    const left = rows[j], right = rows[(j + 1) % count];
    face(centre, left[0], right[0]);
    for (let i = 1; i < left.length; i++) {
      face(left[i-1], left[i], right[i]);
      face(left[i-1], right[i], right[i-1]);
    }
  }
}
primitive.getAttribute('POSITION').setArray(new Float32Array(pos));
primitive.getAttribute('NORMAL').setArray(new Float32Array(normal));
primitive.getIndices().setArray(new Uint16Array(indices));
const surface = primitive.getAttribute('COLOR_0') || doc.createAccessor().setType('VEC3')
  .setBuffer(primitive.getAttribute('POSITION').getBuffer());
primitive.setAttribute('COLOR_0', surface.setNormalized(true).setArray(new Uint8Array(rgb)));
material.setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(.87).setRoughnessFactor(.94);
const measured = getBounds(scene);
if (JSON.stringify(bounds) !== JSON.stringify(measured)) throw Error('The shadow moved');
mkdirSync(dirname(out), { recursive: true });
await io.write(out, doc);
console.log('Hush', indices.length / 3, 'triangles, no maps', measured);
