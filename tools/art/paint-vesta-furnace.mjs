// node tools/art/paint-vesta-furnace.mjs <source.glb> <output.glb>
// Paint the metre-scale Crown from author_place_archetype.py. No remeshing.
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const [source, output] = process.argv.slice(2);
if (!source || !output) throw Error('Expected the Crown source and output GLB paths');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(source);
const root = doc.getRoot();
assert.equal(root.getAsset().extras?.partId, 'place_vesta_furnace_crown');
assert.equal(root.listMeshes().length, 1);
const primitives = root.listMeshes()[0].listPrimitives();
assert.equal(primitives.length, 6);
const { abs, atan2, cos, hypot, PI, sin } = Math;
const clamp = x => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);
const shade = (rgb, k) => rgb.map(c => c * k);

// Linear RGB. The metal factors keep the dark end of the byte palette useful.
// Emission is per material in glTF and does not follow COLOR_0. Only the bores,
// overfall and six open fissures get the full yellow-white heat of the Mouth.
const finishes = {
  Mechanical: { base: [.22, .23, .26], metal: .68, rough: .56 },
  Hull:       { base: [.42, .32, .27], metal: .42, rough: .68 },
  Rim:        { base: [.78, .62, .48], metal: .42, rough: .62 },
  Mouth:      { base: [1, .52, .13], metal: .08, rough: .66, glow: [1, .43, .095] },
  Slag:       { base: [1, .42, .12], metal: .08, rough: .7, glow: [.21, .019, .0015] },
  Crust:      { base: [.25, .11, .085], metal: .22, rough: .86, glow: [.014, .0016, .0006] },
};

function pour(surface, x, y, z) {
  if (surface === 'Mouth') return [1, 1, 1];
  // The eleven spillway ribs split the liquid into ten channels. A hot
  // centre runs beyond each divider and the iron starts to skin on the fall.
  const drop = clamp(-y / 175);
  const drift = drop * (sin(z * .07) * 7 + 3 * sin(z * .22));
  const channel = .5 - .5 * cos((z + drift) * PI / 20);
  const fold = .5 + .5 * sin(z * .54 + drop * 4 + sin(.19 * z));
  const heat = clamp(.2 + .68 * channel + .28 * fold - drop * .67);
  if (surface === 'Crust') return mix([.085, .14, .2], [.87, .37, .14], heat);
  if (x < 236) return y < 0 ? [.24, .085, .04] : [.65, .31, .12];
  return mix([.09, .014, .008], [1, .83, .49], heat ** 1.55);
}

function steel(surface, x, y, z, up) {
  const angle = atan2(z, x);
  const portAngle = (Math.floor(angle * 4 / PI) + .5) * PI / 4;
  const port = hypot(x - 200 * cos(portAngle), z - 200 * sin(portAngle));
  const plate = Math.round(angle * 24 / PI);
  const wear = .89 + .11 * cos(plate * 2.4);
  const occlusion = (.42 + .58 * clamp((y + 32) / 38)) * (up < -.6 ? .6 : 1);

  // A hot, scraped nose and a cold root on each spillway tooth.
  if (x >= 223 && abs(z) >= 37 || x >= 230) {
    if (surface === 'Rim') return [.99, .56, .19];
    return shade(mix([.29, .36, .44], [1, .45, .16], clamp((x - 233) / 28)), occlusion);
  }
  if (port < 31 && (y > 12 || y < -21 || surface !== 'Mechanical')) {
    // Blue-black scale around the throat. The projecting dogs are rubbed
    // back to nickel at the tips. Only every third dog carries ochre paint.
    if (y >= 49) {
      if (port < 18) return [.065, .066, .082];
      if (surface === 'Rim' && port > 27) return [.93, .48, .092];
      if (surface === 'Rim' && y >= 64) return mix([.12, .11, .13], [.59, .5, .43], clamp((port - 17) / 5));
      return mix([.17, .19, .25], [.72, .81, .88], clamp((port - 21) / 9));
    }
    if (surface === 'Mechanical') return shade([.36, .43, .52], occlusion);
    if (surface === 'Rim') return shade([.53, .39, .28], occlusion);
    return shade(mix([.13, .17, .21], [.72, .35, .16], clamp((port - 16) / 13)), occlusion);
  }
  // Recessed band beneath the bolted walk. Paired safety marks point
  // across the four service axes without turning the full ring gold.
  if (surface === 'Rim') return y > 10 ? [.81, .83, .79] : [.43, .46, .51];
  const contact = .48 + .52 * clamp((port - 22) / 25);
  if (surface === 'Hull' && y > 6 && abs(plate) % 12 === 1) {
    return shade([1, .57, .095], contact);
  }
  const paint = surface === 'Hull' ? [.41, .37, .36] : [.32, .41, .49];
  return shade(paint, wear * occlusion * contact);
}

for (const primitive of primitives) {
  const mat = primitive.getMaterial();
  const surface = mat.getName().replace(/^Material_/, '');
  const { base, metal, rough, glow } = finishes[surface];
  mat.setBaseColorFactor([...base, 1]).setMetallicFactor(metal).setRoughnessFactor(rough);
  if (glow) mat.setEmissiveFactor(glow);
  if (surface === 'Mouth') mat.getExtension('KHR_materials_emissive_strength').setEmissiveStrength(2.4);
  const pos = primitive.getAttribute('POSITION');
  const normal = primitive.getAttribute('NORMAL');
  const bytes = new Uint8Array(3 * pos.getCount());
  for (let i = 0; i < pos.getCount(); i++) {
    const [x, y, z] = pos.getElement(i, []);
    const rgb = glow ? pour(surface, x, y, z) : steel(surface, x, y, z, normal.getElement(i, [])[1]);
    bytes.set(rgb.map(c => Math.round(255 * clamp(c))), 3 * i);
  }
  const attr = primitive.getAttribute('COLOR_0') ?? doc.createAccessor('', pos.getBuffer());
  primitive.setAttribute('COLOR_0', attr.setType('VEC3').setArray(bytes).setNormalized(true));
}
root.getAsset().generator = 'SpaceFace author_place_archetype.py + tools/art/paint-vesta-furnace.mjs';
await io.write(output, doc);
