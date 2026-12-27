import * as THREE from 'three';
import { Surface } from '../machinedSurface.js';
import { gunSteelMaterial } from '../fittedGuns.js';
import { bodyDamageTier } from '../vfx/bodyHitRead.js';
import { breachedSide, installHullBreach } from './hullBreach.js';

// The service side of each machine. Coordinates are thousandths of a hull
// radius, measured on the release shells. X forward, Z starboard. The lids
// come off in stages and reveal actual recesses, cooling fins and plumbing.
const STEEL = 0x667886, EDGE = 0xb6bec0, IRON = 0x26323c, BLACK = 0x0d151b;
const COPPER = 0xae5429, BRASS = 0xd9a557, CREAM = 0xe9dcc0, OCHRE = 0xf4a22b;
const cache = new Map();

// Accumulate the exposed structure first, then covers from toughest to
// weakest. Four immutable index ranges share one set of vertex buffers.
function press() {
  const layers = Array.from({ length: 4 }, () => new Surface());
  function geometry() {
    const skin = layers[3];
    const views = [null, null, null, skin.indices.length];
    for (let i = 2; i >= 0; --i) {
      const offset = skin.positions.length / 3;
      for (const n of layers[i].positions) skin.positions.push(n);
      for (const n of layers[i].colors) skin.colors.push(n);
      for (const n of layers[i].indices) skin.indices.push(offset + n);
      views[i] = skin.indices.length;
    }
    const full = skin.geometry(true);
    return views.map((count, i) => {
      const g = i ? new THREE.BufferGeometry() : full;
      if (i) {
        for (const [name, a] of Object.entries(full.attributes)) g.setAttribute(name, a);
        g.setIndex(full.index);
        g.boundingSphere = full.boundingSphere;
        g.boundingBox = full.boundingBox;
      }
      g.userData.spacefaceSharedAsset = true;
      g.setDrawRange(0, count);
      return g;
    });
  }

  // Footing below the skin, a bevel catching the key, and occlusion under
  // the lip. The deck angle follows the local taper of the nacelle.
  function deck(x, y, z, slope = 0, cant = 0) {
    const point = (u, h, v) => [x + u, y + h + slope * u + cant * v, z + v];
    function block(u, v, length, span, foot, height, color, layer = 3, bevel = 1.8) {
      const s = layers[layer];
      const l = length * .5, w = span * .5;
      const bevelSize = Math.min(bevel, l * .37, w * .37, height * .6);
      const cut = Math.min(7, w * .45, l * .34);
      function ring(h, inset) {
        const a = l - inset, b = w - inset, k = cut - inset * .5;
        return [[-a + k, -b], [-a, -b + k], [-a, b - k], [-a + k, b],
          [a - k, b], [a, b - k], [a, -b + k], [a - k, -b]].map(([i, j]) => point(u + i, h, v + j));
      }
      const base = ring(foot, 0), edge = ring(foot + height - bevelSize, 0);
      const cap = ring(foot + height, bevelSize);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        s.face([base[i], base[j], edge[j], edge[i]], IRON, 1, [.3, .3, 1, 1]);
        s.face([edge[i], edge[j], cap[j], cap[i]], color, i % 2 ? 1.13 : .7);
      }
      s.face(cap, color, 1, [.5, .72, .83, .91, 1, 1, .9, .82]);
    }
    function stripe(u, v, length, span, h, color, layer, rake = 0) {
      const a = length * .5, b = span * .5;
      layers[layer].face([point(u-a, h, v-b), point(u-a+rake, h, v+b),
        point(u+a+rake, h, v+b), point(u+a, h, v-b)], color);
    }
    // Service openings have dark sides, a black gasket and a bank of lines
    // recessed below the removable ceramic or enamel. Leave a snapped end
    // on the feed next to the hinge when the panel goes.
    function tray(length, span, side) {
      block(0, 0, length, span, -18, 22, STEEL, 3, 3);
      stripe(0, 0, length - 8, span - 8, 4.1, BLACK, 3);
      const n = Math.max(3, Math.floor(span / 12));
      for (let i = 0; i < n; i++) {
        const line = (span - 14) * ((i + .5) / n - .5);
        const broken = i === 1;
        const half = length * .5 - 9;
        const color = i % 3 === 0 ? STEEL : i % 3 === 1 ? 0xff7637 : COPPER;
        const width = Math.min(3.7, (span - 14) / n * .56);
        stripe(-half * .64, line, half * .72, width, 4.35, color, 3);
        stripe(half * .45, line, half * (broken ? .76 : 1.32), width, 4.4, color, 3);
        stripe(half * .45, line - width * .3, half * .59, width * .21, 4.5, BRASS, 3);
      }
      block(-length * .32, 0, 7, span - 10, 4.5, 2.5, 0x673a27, 2);
      for (const s of [-1, 1]) {
        const v = s * (span / 2 - 3.5);
        block(0, v, length - 14, 5, 4, 6, side === s ? EDGE : IRON);
        for (const end of [-1, 1]) stripe(end * (length * .5 - 13), v, 4, 2.9, 10.2, BLACK, 3);
      }
    }
    return { block, stripe, tray };
  }
  return { layers, deck, geometry };
}

// The first two corners touch the plume. Burnish just that edge, fading
// from blue oxide to straw to the original metal over the length of the
// shoe. The same four vertices still span the face, even on moving vents.
const BLUED = 0x51628a, STRAW = 0xc39660;
function temperFace(surface, face, outside, inside, shades) {
  const first = surface.colors.length;
  surface.face(face, outside, 1, shades);
  if (inside == null) return;
  const tint = surface.paint.setHex(inside);
  for (let i = 0; i < 2; i++) {
    const j = first + i * 3;
    surface.colors[j] = tint.r * shades[i];
    surface.colors[j + 1] = tint.g * shades[i];
    surface.colors[j + 2] = tint.b * shades[i];
  }
}

// Cast clamps cross the Hitch's six iris joints. Each little copper winding
// sits behind an enamel shoe. The rotating petals still show through the gaps.
function tug({ layers }) {
  for (let i = 0; i < 6; ++i) {
    const angle = Math.PI * (i / 3 + 1 / 6);
    const at = (x, r, a) => [x, r * Math.cos(angle + a), r * Math.sin(angle + a)];
    const wedge = (layer, x, r, width, reach, tint, start = 0, inner = null) => {
      const back = at(x, r, start - width), edge = at(x, r, start + width);
      const top = at(x, r + reach, start + width), end = at(x, r + reach, start - width);
      const face = [back, edge, top, end];
      temperFace(layers[layer], face, tint, inner, [.68, .9, 1, .85]);
      for (let j = 0; j < 4; j++) {
        const a = face[j], b = face[(j + 1) % 4];
        layers[layer].face([b, a, [-865, a[1], a[2]], [-865, b[1], b[2]]], IRON);
      }
    };
    // The keeper reaches both lips. A split brass rail continues past each
    // shoe to the next joint, leaving the moving iris unobstructed.
    for (let k = -2; k <= 2; ++k) {
      const a = Math.PI * (k - .5) / 15, b = Math.PI * (k + .5) / 15;
      layers[3].face([at(-883, 133, a), at(-883, 133, b), at(-880, 141, b), at(-880, 141, a)], STEEL);
      layers[3].face([at(-884, 136, a), at(-884, 136, b), at(-882, 139, b), at(-882, 139, a)], BRASS);
    }
    wedge(3, -885, 92, .183, 53, STEEL, 0, BLUED);
    for (let k = -2; k <= 2; k++) wedge(3, -885.5, 104, .018, 30, k ? COPPER : BRASS, k * .056);
    const layer = [2, 2, 3, 1, 0, 2][i];
    wedge(layer, -886, 101, .152, 34, [0x078084, IRON, CREAM, IRON, 0x33858a, IRON][i],
      0, i % 2 ? 0x70516a : null);
    wedge(layer, -888, 107, .151, 4, EDGE, 0, STRAW);
    wedge(layer, -889, 118, .044, 10, i === 4 ? OCHRE : STEEL);
  }
}

// These recessed glass disks are the little auxiliary outlets, distinct
// from the main exhaust sockets. Pin a rigid shutter pack into the existing
// lip. The pilot light shows through the tilted petals under the fairing.
const vents = {
  ship_wasp: [[-765, 4, 0, 42, 7, 0x4c637d]],
  ship_hawser: [[-741, 16, 0, 35, 5, 0x985431]],
  ship_ranger: [[-705, 5, 0, 42, 8, 0x5f8476]],
  ship_leviathan: [[-797, 10, 248, 32, 9, 0x865048], [-797, 10, -248, 32, 9, 0x865048]],
};
function shutterPack({ layers }, [x, y, z, r, count, color]) {
  const step = 2 * Math.PI / count;
  const at = (a, f, d) => [x + d * r, y + Math.cos(a) * f * r, z + Math.sin(a) * f * r];
  for (let i = 0; i < count; ++i) {
    const a = step * i;
    const layer = i === 1 && z <= 0 ? 1 : 3;
    const p = at(a + step * .41, .34, -.04), q = at(a, .96, -.02);
    const e = at(a + step * .66, .96, .16), f = at(a + step * .92, .34, .02);
    temperFace(layers[layer], [p, f, e, q], color, BLUED, [.8, .4, .65, 1.35]);
    layers[layer].face([p, q, at(a - step * .09, .96, .07), at(a + step * .33, .34, .02)], EDGE);
    layers[3].face([at(a, .90, -.02), at(a + step, .90, -.02),
      at(a + step, 1.06, .05), at(a, 1.06, .05)], IRON);
  }
}

// Paired pressure bleed vanes between Shiv's outriggers. Their angle follows
// the falling spine behind 27. A crushed pair exposes the plumbing below.
function racer({ deck }) {
  const vanes = [BLUED, 0x665669, 0x795b4c, 0x58616b, 0x425470, 0x425470, 0xe6dec9];
  for (const s of [-1, 1]) {
    const { tray, block, stripe } = deck(-469, 86, s * 39, .054, -.09 * s);
    tray(224, 54, s);
    for (let i = 0; i < 7; i++) {
      const layer = s < 0 ? (i < 4 ? 0 : 1) : (i < 2 ? 2 : 3);
      const x = -86 + i * 29;
      block(x, 0, 24, 42, 7, 10 + i, vanes[i], layer, 3);
      stripe(x - 6, 0, 4, 34, 17.3 + i, i === 6 ? OCHRE : i < 2 ? STRAW : EDGE, layer, 1);
    }
  }
}

// The prison carrier has a reinforced, barred door behind the tow drum.
function carrier({ deck }) {
  const { tray, block, stripe } = deck(-605, 110, 0);
  tray(116, 189, 1);
  for (let i = -4; i <= 4; i++) {
    const layer = i > 1 ? 0 : i > -1 ? 1 : i > -3 ? 2 : 3;
    block(0, 18 * i, 94, 14, 7, 9, i % 2 ? IRON : 0x414f53, layer, 3);
    stripe(-32, 18 * i, 16, 8, 16.25, i % 2 ? BLACK : OCHRE, layer, 8);
  }
  for (const x of [-48, 42]) {
    block(x, 0, 14, 179, 14, 10, 0x6a6453, x < 0 ? 1 : 3);
    for (const s of [-1, 1]) block(x, s * 74, 12, 12, 24, 3, EDGE, x < 0 ? 1 : 3);
  }
}

function courier({ deck }) {
  for (const s of [-1, 1]) {
    const { tray, block, stripe } = deck(-367, 21, s * 304);
    tray(153, 103, s);
    const layer = s < 0 ? 1 : 2;
    block(0, 0, 143, 91, 7, 5, s < 0 ? 0xbb7832 : 0xf9b731, layer);
    for (let i = 0; i < 5; i++) {
      const x = i * 18 - 51;
      stripe(x, 0, 10, 69, 12.5, BLACK, i < 2 && s < 0 ? 0 : layer, 10 * s);
      stripe(x + 4, 0, 2, 68, 12.7, CREAM, i < 2 && s < 0 ? 0 : layer, 10 * s);
    }
    stripe(49, 0, 16, 73, 12.5, s < 0 ? CREAM : BLACK, layer);
  }
}

function rescue({ deck }) {
  for (const s of [-1, 1]) {
    const { tray, block, stripe } = deck(-635, 85, s * 275);
    tray(173, 78, s);
    const layer = s < 0 ? 1 : 3;
    block(0, 0, 142, 66, 7, 16, 0xde5025, layer, 5);
    stripe(12, 0, 48, 12, 23.2, CREAM, layer);
    stripe(12, 0, 12, 45, 23.3, CREAM, layer);
    for (const x of [-50, 50]) block(x, 0, 10, 70, 17, 10, STEEL, x < 0 && s < 0 ? 0 : layer);
    block(-75, 0, 12, 48, 6, 12, BRASS, s < 0 ? 0 : 2);
  }
}

// Freight locks bridge each pair of existing twist sockets. A pale line
// marks the travel of the orange dog across the unpainted ram.
function freight({ deck }) {
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const { block, stripe } = deck(-304 + i * 283, 97, s * 206);
      const layer = s > 0 ? 3 : i;
      block(0, 0, 203, 31, -8, 11, IRON);
      block(0, 0, 166, 15, 3, 5, EDGE, layer);
      block(-36, 0, 84, 26, 6, 12, i === 1 ? STEEL : 0xdb682a, layer);
      for (const x of [-64, -53, -42]) stripe(x, 0, 4, 17, 18.2, BLACK, layer, 4);
      for (const x of [-88, 88]) block(x, 0, 21, 37, 3, 13, STEEL, x < 0 ? layer : 3);
    }
  }
}

// On the larger ships an array is attached to a specific load-bearing deck:
// outboard radiator, trawl motor, crusher, drive trunk or armoured magazine.
// The same replaceable tiles are cut to different clearances on every hull.
const arrays = {
  ship_ranger:    [-377, 12, 202, 155, 61, 5, 0x2c674d, CREAM, .042],
  ship_hawser:    [-669, 87, 143, 132, 61, 4, 0x427579, OCHRE, 0],
  ship_ironback:  [-654, 99, 96, 147, 81, 3, 0x89834c, 0xffba28, .11],
  ship_drifter:   [-643, 65, 199, 181, 66, 6, 0xcaad84, 0x6f3628, 0],
  ship_bastion:   [-531, 70, 154, 191, 74, 3, 0x475671, 0xcf4434, 0],
  ship_warden:    [-535, 88, 136, 248, 44, 7, 0x273959, BRASS, .025],
  ship_colossus:  [-616, 95, 81, 158, 98, 8, 0x4c5363, 0xac5435, .045],
  ship_leviathan: [-605, 73, 174, 169, 61, 6, 0x59333b, 0xd4ac6b, .03],
};

function bank({ deck }, [x, y, z, length, span, count, color, paint, slope], side) {
  for (const s of [-1, 1]) {
    const { tray, block, stripe } = deck(x, y, s * z, slope);
    const pitch = (length - 14) / count;
    tray(length, span, s);
    for (let i = 0; i < count; i++) {
      const layer = s !== side ? (i < 2 ? 2 : 3) : (i < count / 2 ? 0 : 1);
      const u = (i + .5 - count / 2) * pitch;
      block(u, 0, pitch - 3, span - 14, 7, 11, color, layer, 3);
      stripe(u - pitch * .23, 0, pitch * .16, span - 23, 18.3, i === 0 ? paint : STEEL, layer);
      if (count < 5) stripe(u + pitch * .21, 0, 4, span - 31, 18.2, BLACK, layer);
    }
    block(0, s * (span * .5 - 3), length * .63, 5, 10, 4, paint, s === side ? 1 : 3);
  }
}

const custom = { ship_kestrel: tug, ship_wasp: racer, ship_mule: carrier, ship_hornet: courier,
  ship_pelican: rescue, ship_atlas: freight };

export function fitServicePlates(root, hull, entity, ownedMaterials) {
  const id = entity.data?.defId;
  if (!Object.hasOwn(custom, id) && !Object.hasOwn(arrays, id)) return;
  let views = cache.get(id);
  if (!views) {
    const bench = press();
    if (arrays[id]) bank(bench, arrays[id], breachedSide(id));
    else custom[id](bench);
    if (vents[id]) for (const vent of vents[id]) shutterPack(bench, vent);
    views = bench.geometry();
    cache.set(id, views);
  }
  const tier = bodyDamageTier(entity.hull, entity.hullMax);
  const mesh = new THREE.Mesh(views[tier], gunSteelMaterial);
  mesh.name = 'ServicePlates_' + id;
  mesh.userData.keepSeparate = true;
  mesh.scale.setScalar(.001);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  hull.add(mesh);
  const breach = entity.isPlayer && installHullBreach(hull, id, ownedMaterials, tier);
  const previous = root.userData.updateDamageState;
  root.userData.updateDamageState = (live, now) => {
    previous?.(live, now);
    if (!(live?.hull > 0)) return;
    const current = bodyDamageTier(live.hull, live.hullMax);
    mesh.geometry = views[current];
    if (breach) breach(current);
  };
}
