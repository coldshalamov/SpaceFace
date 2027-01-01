// The lower decks of the seven wreck holds, one kit for all of them.
// A wall is a gutted ship's side. The frames stand on the collider's own face,
// where a hull touches. The plating between them is sunk a little way in, torn
// open here and there on a lit cavity, and each frame's foot turns in under the
// room below the deepest dive. The far side of an outer wall is lapped skin.
// From above a wall is a section through a ship: two skins with a torn edge, frames
// across, deck plates between them, and where a plate has gone the deck below.
// Ice, stone and slag are one broken column each, with a root instead of a foot.
//
// Every face takes a named part of the Foundry's machine sheet at about its own size.
//
// Nothing above the bottom of the collider stands proud of it by more than TRIM.
import * as THREE from 'three';
import { DEG, PASSAGE_MODELS } from '../data/flightPassages.js';
import { modelTruthRow } from '../data/modelTruth.js';
import { vaultBulkhead } from '../data/wreckVaults.js';

export const TRIM = 1.3;
/** How far the plating lies behind the frames, and how far a torn hole reaches behind that. */
export const PLATE_DEPTH = 4.2, CAVITY_DEPTH = 5.5;
/** Closer together than any hull is wide, so that nobody can fly into the space between two frames. */
export const FRAME_PITCH = 17;
/** Nobody dives below -72. Everything under the collider hangs out of reach. */
const FOOT = -84;

// Opaque groups: painted steel that takes the lamp, and live strips that share the running lights.
// `crane` is the paint of the machines that stand over the walls (holdMachinery.js).
// `keel`: a ship or a built deck, so broken floor frames cross under the room. A quarry and an ice shoal have none.
export const HOLDS = {
  vault_pallas_drift: { paint: 0x594330, crane: 0xd2921c, lamp: 0xffb446, stripes: true },
  vault_io_reach: { paint: 0x567080, crane: 0xa4c9b4, lamp: 0x84ffdf, keel: true, ward: true },
  vault_sker_haven: { paint: 0x4d365a, crane: 0xd8bf8a, lamp: 0xe290ff, keel: true },
  vault_orcus_shadow: { paint: 0x343556, crane: 0xc98f3c, lamp: 0xffdc88, keel: true },
  vault_nereid_shoal: { paint: 0x30517c, crane: 0xcf7228, lamp: 0x70deff },
  vault_eunomia_gulf: { paint: 0x693d41, crane: 0xbd4a2c, lamp: 0xff8d71, keel: true, stripes: true },
  vault_veil_nebula: { paint: 0x24666b, crane: 0xb9b06a, lamp: 0x98ffde },
};

const ROCK = new Set(['ice', 'stone', 'slag']);
/** Whole wrecks lie over their wall and hide its top. The rest are frames, and show it. */
const COVERED = new Set(['hulk', 'bow', 'stern', 'barge', 'drum']);

// Parts of the machine sheet in its own pixels, [x, y, width, height], long side across.
export const PART = {
  plate: [1036, 268, 1000, 284], slim: [1036, 10, 1000, 124], louvre: [1036, 148, 1000, 104],
  runner: [1036, 560, 1000, 96], strap: [8, 520, 496, 112], flange: [8, 648, 496, 112], rail: [8, 776, 496, 112],
  bare: [776, 776, 240, 240], hub: [772, 516, 248, 248],
};
export const TALL = { panel: [776, 8, 240, 496], door: [520, 8, 240, 496], ochre: [648, 520, 112, 240] };

// The light map: the glow of the safe rail by depth, then a ramp for light that somebody left burning
// inside the hull. The left column is the hold's own lamp, the right one a sodium work light.
// A lamp a few units off is far brighter than the sky, so the material multiplies the whole map by LIGHT_GAIN.
export const RAIL_ROWS = 85, GLOW_ROW = 88, LIGHT_ROWS = 104, LIGHT_GAIN = 5;
/** The floor hangs below the foot of the walls and must not run on into the ramp. */
const railLight = (y, far) => [far ? .75 : .25, (.5 - Math.max(FOOT, y)) / LIGHT_ROWS];
export const glow = (level, sodium = false) => [sodium ? .75 : .25, (GLOW_ROW + .5 + 15 * Math.min(1, level)) / LIGHT_ROWS];
/** Its two columns of RGBA bytes for one hold. */
export function holdLight(strip) {
  const pixels = new Uint8Array(2 * LIGHT_ROWS * 4), sodium = { r: 1, g: .42, b: .12 };
  for (let y = 0; y < LIGHT_ROWS; ++y) for (let side = 0; side < 2; ++side) {
    const ramp = Math.max(0, (y - GLOW_ROW) / 15), inside = y >= RAIL_ROWS;
    const color = inside && side ? sodium : strip;
    // Light on the wall just behind the recessed rail. The second column faces the open keel, away from it.
    const gain = inside ? ramp * ramp : side ? 0 : .68 / LIGHT_GAIN / (1 + ((y - 73) / 3.8) ** 2), i = (y * 2 + side) * 4;
    pixels[i] = 1 + 254 * color.r * gain;
    pixels[i + 1] = 2 + 253 * color.g * gain;
    pixels[i + 2] = 3 + 252 * color.b * gain;
    pixels[i + 3] = 255;
  }
  return pixels;
}

/** The same number every time for the same place on the same wall. The picture has no dice of its own. */
export const chance = (a, b, c = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

/**
 * The tools that lay worn steel. The walls and the machines over them (holdMachinery.js) are written with the same set,
 * so that a beam and the plate under it are the same metal at the same scale.
 */
export function steelWriter(paint, lamp, offset = 0, coat = .5) {
  const positions = [], colors = [], uv = [], railUv = [], plates = [], filaments = [], stones = [];
  // Old paint has gone to the same grime everywhere. A hold's own colour is left as a cast over bare steel.
  const steel = new THREE.Color(0x5b6570), strip = new THREE.Color(lamp), enamel = steel.clone().lerp(new THREE.Color(paint), coat);
  const glint = steel.clone().lerp(strip, .2), rust = steel.clone().lerp(new THREE.Color(0x6e4630), .6);
  const bright = new THREE.Color(0x7d848c), neutral = new THREE.Color(0x6d6a65), grime = steel.clone().lerp(new THREE.Color(0x1d1814), .6);
  /** Colours that are a light and not a paint. */
  const lamps = new Set([strip]);

  // Soot and rust lie over the wreck in patches wider than a plate, so neighbours belong together.
  const stain = new THREE.Color(0x41342c);
  // Three crossed waves, and not noise, because a hold goes up in one frame.
  const patch = (x, y, z, cell) => Math.max(0, Math.min(1, .5 + .24 * (Math.sin(x / cell + 1.7 * Math.sin(z / cell * .61))
    + Math.sin(z / cell * 1.3 + y / cell) + Math.sin((x - z) / cell * .47 - y / cell * .8 + 2))));
  function vertex([x, y, z], tint, k, light, st) {
    positions.push(offset + x, y, z);
    if (lamps.has(tint)) colors.push(tint.r * k, tint.g * k, tint.b * k);
    else {
      const soot = .5 + 1.05 * patch(x, y, z, 9), q = Math.max(0, Math.min(.75, (patch(z, x, y, 14) - .5) * 3)), g = k * soot;
      colors.push((tint.r + (stain.r - tint.r) * q) * g, (tint.g + (stain.g - tint.g) * q) * g, (tint.b + (stain.b - tint.b) * q) * g);
    }
    railUv.push(light[0], light[1]);
    uv.push(st[0], st[1]);
  }
  /** Where `s` across and `t` up a part of the sheet lie. A part stood on end runs along its long side upwards. */
  const on = ([x, y, w, h], s, t, stood) => stood
    ? [(x + t * w) / 2048, 1 - (y + s * h) / 1024] : [(x + s * w) / 2048, 1 - (y + (1 - t) * h) / 1024];
  /** Any flat face, as a fan from its first corner: [point, s, t, shade, light]. Corners run anticlockwise seen from the open side. */
  function sheet(corners, tint, part, stood, list = plates) {
    const i = positions.length / 3;
    for (const [p, s, t, k, light] of corners) vertex(p, tint, k, light ?? railLight(p[1]), part ? on(part, s, t, stood) : [s, t]);
    for (let j = 2; j < corners.length; j++) list.push(i, i + j - 1, i + j);
  }
  /** Four corners, bottom edge first. `k0` lights the first two, `k1` the rest. `crop` is [s0, s1] along the part's long side. */
  function quad(a, b, d, e, tint, k0, k1 = k0, part = null, light = null, crop = null) {
    const w = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), h = Math.hypot(d[0] - b[0], d[1] - b[1], d[2] - b[2]);
    const lengths = Math.max(w, h) / Math.max(.01, Math.min(w, h));
    const own = part ?? (lengths > 5 ? PART.flange : lengths > 2.6 ? PART.slim : PART.plate);
    const stood = own[2] > own[3] === h > w;
    const [s0, s1] = crop ?? [0, 1], far = Array.isArray(light) ? light : null, l = p => far ?? railLight(p[1], light === false);
    const at = (s, t) => own[2] > own[3] ? (stood ? [s, s0 + (s1 - s0) * t] : [s0 + (s1 - s0) * s, t]) : [s, t];
    const list = lamps.has(tint) ? filaments : plates;
    const c = [[a, ...at(0, 0), k0, l(a)], [b, ...at(1, 0), k0, l(b)], [d, ...at(1, 1), k1, l(d)]];
    if (e) c.push([e, ...at(0, 1), k1, l(e)]);
    sheet(c, tint, own, own[2] > own[3] && stood, list);
  }
  /** Light by height between two levels: for the inside of a hole with a lamp at the bottom. */
  function shaft(a, b, d, e, tint, k, low, high, part, sodium) {
    const w = Math.hypot(b[0] - a[0], b[2] - a[2]), h = Math.abs(d[1] - b[1]), stood = h > w;
    const at = (s, t) => stood ? [s, t * .5] : [s, t];
    sheet([[a, ...at(0, 0), k, glow(low, sodium)], [b, ...at(1, 0), k, glow(low, sodium)], [d, ...at(1, 1), k, glow(high, sodium)], [e, ...at(0, 1), k, glow(high, sodium)]], tint, part, stood);
  }
  return { positions, colors, uv, railUv, plates, filaments, stones, lamps, steel, strip, enamel, glint, rust, bright, neutral, grime, sheet, quad, shaft };
}

export function buildHoldGeometry(vault) {
  const parts = holdParts(vault);
  for (;;) {
    const { done, value } = parts.next();
    if (done) return value;
  }
}

/** The same, one wall at a time, for a hold that is still far off. */
export function* holdParts(vault) {
  const { paint, lamp, keel, ward, stripes } = HOLDS[vault.id];
  const { positions, colors, uv, railUv, plates, filaments, stones, steel, strip, enamel, glint, rust, bright, neutral, grime,
    sheet, quad, shaft } = steelWriter(paint, lamp, vault.offset), signs = [];

  for (const [order, bar] of vault.bars.entries()) {
    const [key, x, z, , yaw, low] = bar;
    if (low) continue;
    const { hx, hz } = vaultBulkhead(bar, modelTruthRow(PASSAGE_MODELS[key]));
    const c = Math.cos(yaw * DEG), s = Math.sin(yaw * DEG);
    const at = (u, y, v) => [x + c * u - s * v, y, z + s * u + c * v];
    if (ROCK.has(key)) { column(order, key, hx, hz, at); yield; continue; }
    const n = Math.max(2, Math.round(2 * hx / FRAME_PITCH)), skin = Math.min(1.7, hz * .26);
    // The torn edge: an own line for each side, with a few long bites, small nicks and some shards left standing.
    const tear = [-1, 1].map(side => Array.from({ length: n * 4 + 1 }, (_, j) => {
      const seed = order * 7 + side, u = j / 4 + (j % 4 ? (chance(seed, j, 21) - .5) * .2 : 0), nick = chance(seed, j, 22);
      const bite = chance(seed, Math.floor((j + 1) / 6), 23) - (COVERED.has(key) ? .15 : 0);
      const last = !j || j === n * 4;
      return [-hx + u * 2 * hx / n, last ? -.4 : bite > .7 ? -3 - (j % 2 ? 4 : 13) * nick : nick > .82 && !COVERED.has(key) ? 1.2 + 14 * (nick - .82) : -.2 - (j % 2 ? .5 : 2.6) * nick];
    }));
    section(order, key, hx, hz, n, skin, at);
    for (const side of [-1, 1]) {
      // The side of the wall that looks into the room is the inside of the ship. A wall that
      // stands in the room itself was a bulkhead: frames on both of its faces.
      const outside = Math.hypot(x, z) > 118 && side * (-s * x + c * z) > 0;
      face({ order, key, hx, hz, side, x, z, c, s, at, outside, n, skin, tear: tear[(side + 1) / 2] });
      end(order, side, hx, hz, at);
    }
    yield;
  }
  if (keel) floor(vault);
  yield;

  function face({ order, key, hx, hz, side, x, z, c, s, at, outside, n, skin, tear }) {
    /** `u` along the wall, `out` from the collider's face: 0 is the face, below 0 is inside the wall. */
    const on = (u, y, out) => at(u * side, y, (hz + out) * side);
    const box = (a, b, y0, y1, o0, o1, tint, lo, hi = lo, rake = 0, part = null, crop = null) =>
      quad(on(a, y0, o0), on(b, y0, o0), on(b + rake, y1, o1), on(a + rake, y1, o1), tint, lo, hi, part, null, crop);
    const deep = Math.min(PLATE_DEPTH, hz * .5), back = -Math.min(deep + CAVITY_DEPTH, hz * .92);
    const pitch = 2 * hx / n, seam = outside ? -27 : -9;
    lip();
    if (outside) {
      // Lapped outer skin. Three strakes, every other one standing over its neighbours' edges. A sheet or two has gone.
      for (let i = 0; i < n; i += 2) {
        const a = -hx + pitch * i, b = Math.min(hx, a + pitch * 2);
        for (const [k, [y0, y1]] of [[-84, -58], [-58, -27]].entries()) {
          const worn = chance(order, i, k), lap = (k + i / 2) % 2 ? 0 : -.7, half = worn > .5 ? .5 : 0;
          if (k && worn < .2 && i && i < n - 2) {
            box(a, b, y0, y1, -3.2, -3.2, grime, .3, .16, 0, PART.louvre);
            for (const u of [a + 4, (a + b) / 2, b - 4]) box(u - 1, u + 1, y0, y1, -1.5, -1.5, steel, .5, .8, 0, PART.flange);
            quad(on(a, y0, -.3), on(b, y0, -.3), on(b, y0, -3.2), on(a, y0, -3.2), bright, .8, .3, PART.bare);
            continue;
          }
          box(a + .4, b - .4, y0 + .4, y1 - .4, lap + .25, lap, worn > .74 ? rust : k ? enamel : steel, .5 + .3 * worn, .8 + .3 * worn, 0, PART.plate, [half, half + .5]);
          // The lower edge stands off and catches light.
          quad(on(a + .4, y0 + .4, lap - 1), on(b - .4, y0 + .4, lap - 1), on(b - .4, y0 + .4, lap + .25), on(a + .4, y0 + .4, lap + .25), bright, .2, .5, PART.bare);
        }
      }
      box(-hx, hx, FOOT, -27, -3.3, -3.3, steel, .05);
    } else {
      for (let i = 0; i <= n; i++) frame(i, -hx + pitch * i);
      for (let i = 0; i < n; i++) bay(i, -hx + pitch * i + 1, -hx + pitch * (i + 1) - 1);
      // Two stringers run behind the frames from end to end and tie them together.
      for (const y of [-61, -33]) for (let i = 0; i < n; i += 2) {
        const a = -hx + pitch * i, b = Math.min(hx, a + pitch * 2);
        box(a, b, y - 1.5, y + 1.5, -1.6, -1.6, i % 4 ? steel : neutral, .7, 1.05, 0, PART.rail);
        quad(on(a, y + 1.5, -1.6), on(b, y + 1.5, -1.6), on(b, y + 1.5, -deep), on(a, y + 1.5, -deep), bright, .8, .25, PART.strap);
      }
      box(-hx, hx, -11, -9, -deep, -.4, steel, .12, .3);
    }
    // The ends of a wall are the edges of a way through. Both keep a lit post.
    for (const d of [-1, 1]) {
      const u = d * (hx - 3.4);
      box(u - .9, u + .9, -57, -41, .9, .9, strip, .6, 1.8);
    }
    if (side === -1 && vault.vents?.[1].index === order) gauge(x);

    /** The topmost strake, torn along its upper edge: plate, the bright broken thickness, and the back of it. */
    function lip() {
      const o = outside ? 0 : -.4, drop = COVERED.has(key) ? 0 : 16;
      for (let j = 1; j < tear.length; j++) {
        const [u0, h0] = tear[j - 1], [u1, h1] = tear[j], bay = Math.floor((j - 1) / 4), tone = chance(order * 3 + side, bay >> 1, 24);
        const tint = tone > .92 ? rust : tone > .2 ? enamel : steel, s = u => ((u + hx) / 34) % 2, m = u => { const v = s(u + 1e-4 * (u1 - u) / (u1 - u0 || 1)); return v > 1 ? 2 - v : v; };
        const t = y => Math.max(0, Math.min(1, (y - seam) / (3 - seam))), k = .72 + .3 * tone;
        // The plate darkens towards its lower seam and is scoured pale at the tear.
        sheet([[on(u0, seam, o), m(u0), 0, k * .6], [on(u1, seam, o), m(u1), 0, k * .6], [on(u1, h1, o), m(u1), t(h1), k * 1.2], [on(u0, h0, o), m(u0), t(h0), k * 1.2]],
          tint, outside ? PART.plate : PART.slim);
        quad(on(u0, h0, o), on(u1, h1, o), on(u1, h1 - .5, o - skin), on(u0, h0 - .5, o - skin), bay * 7 % 5 > 2 ? grime : bright, .7, .3, PART.bare, false);
        if (drop) quad(on(u1, -drop, o - skin), on(u0, -drop, o - skin), on(u0, h0 - .5, o - skin), on(u1, h1 - .5, o - skin), grime, .5, .9, PART.slim, false);
      }
    }

    /** One rib of the hull: a flange on the collider's face, two webs behind it, and a foot that turns in below. */
    function frame(i, u0) {
      const u = Math.max(-hx + 1.1, Math.min(hx - 1.1, u0)), w = 1.1;
      for (const [y0, y1] of [[FOOT + 2, -58], [-58, -33.5], [-33.5, -9]]) {
        box(u - w, u + w, y0, y1, 0, 0, i % 3 ? steel : glint, .8 + (y0 + 84) * .004, .95 + (y1 + 84) * .005, 0, PART.flange);
      }
      // At the end of the wall the cut end is already there.
      if (i) quad(on(u - w, FOOT + 2, -deep), on(u - w, FOOT + 2, 0), on(u - w, -9, 0), on(u - w, -9, -deep), steel, .16, .3);
      if (i < n) quad(on(u + w, FOOT + 2, 0), on(u + w, FOOT + 2, -deep), on(u + w, -9, -deep), on(u + w, -9, 0), steel, .16, .3);
      // The bilge. Some of the feet have been torn off short, and none is the same length as the next.
      const reach = chance(order * 2 + side, i, 9);
      const curve = [[FOOT + 2, 0], [-91, 2.5], [-98, 8], [-103, 16], [-105.5, 26 + reach * 9]].slice(0, reach < .22 ? 3 : reach < .4 ? 4 : 5);
      for (let k = 1; k < curve.length; k++) {
        const [y0, o0] = curve[k - 1], [y1, o1] = curve[k], g = .8 - .13 * k, d = 5 - .8 * k;
        quad(on(u + w, y0, o0), on(u - w, y0, o0), on(u - w, y1, o1), on(u + w, y1, o1), steel, g, g - .1);
        for (const e of [-1, 1]) {
          const rim = [on(u + e * w, y0, o0), on(u + e * w, y1, o1)], root = [on(u + e * w, y0 - d - .8, o0 - d), on(u + e * w, y1 - d, o1 - 1)];
          if (e > 0) quad(rim[0], rim[1], root[1], root[0], steel, g * .4, .06);
          else quad(rim[1], rim[0], root[0], root[1], steel, g * .4, .06);
        }
      }
    }

    /** What is left between two frames: a lower strake with the rail, and two above it, whole or torn. */
    function bay(i, a, b) {
      const seed = order * 2 + (side > 0 ? 1 : 0);
      const odd = (i + order) % 2;
      box(a, b, FOOT, -62.5, -deep, -deep, odd ? enamel : steel, .34, .8, 0, PART.plate, odd ? [0, .5] : [.5, 1]);
      // The safe rail. It is dead in a few bays, never beside a way through.
      if (i < 2 || i > n - 3 || chance(seed, i, 1) > .16) box(a + .6, b - .6, -74, -72, -deep + .9, -deep + .9, strip, .46, 1.4);
      quad(on(a, -76, -deep), on(b, -76, -deep), on(b, -75, -deep + 1.5), on(a, -75, -deep + 1.5), glint, .16, .8);
      // A rag of plate still hangs from the bottom edge.
      if (chance(seed, i, 2) > .62) {
        const p = a + (b - a) * chance(seed, i, 3), drop = 5 + 13 * chance(seed, i, 4);
        quad(on(b, FOOT, -deep), on(a, FOOT, -deep), on(p, FOOT - drop, -deep + drop * .35), null, steel, .3, .1);
      }
      for (const [k, [y0, y1]] of [[-59.5, -34.5], [-31.5, -11]].entries()) {
        const lot = chance(seed, i, 5 + k);
        const signed = ward && !k && !odd;
        if (lot < .34 && !signed && back < -deep - 1) torn(a, b, y0, y1, seed * 31 + i * 7 + k);
        else {
          // Lapped over the strake below. Most are plain plate. Some carry a machine panel, a few a hatch.
          const kind = signed ? PART.plate : lot > .93 ? TALL.door : lot > .7 ? TALL.panel : PART.plate, half = lot * 7 % 1 > .5 ? .5 : 0;
          const tint = kind === TALL.door ? grime : lot > .55 && lot < .6 ? rust : lot > .3 ? enamel : steel;
          box(a, b, y0, y1, -deep + .9, -deep, tint, .42 + .35 * lot, .85 + .5 * lot, 0, kind, [half, half + .5]);
          quad(on(a, y0, -deep), on(b, y0, -deep), on(b, y0, -deep + .9), on(a, y0, -deep + .9), bright, .15, .4, PART.bare);
          if (signed) cross(i, (a + b) / 2);
          else if (stripes && k && odd) {
            for (let j = 0; j < 3; j++) box(a + 1 + j * 4.2, a + 3 + j * 4.2, y0 + 5, y0 + 13, -deep + .3, -deep + .3, strip, .2, .44, 3.4);
          } else if (lot > .8 && lot <= .93) {
            // A louvred duct.
            for (let j = 0; j < 4; j++) box(a + 2.5, b - 2.5, y0 + 4 + j * 4, y0 + 6.4 + j * 4, -deep + 1.4, -deep + .1, j === 3 ? glint : enamel, .9, .2);
          }
        }
      }
    }

    /**
     * A strake split open along a slant. The plate on one side of the split is peeled back as far as the frames,
     * and behind it is the space inside the wall, with a work light still burning low down.
     */
    function torn(a, b, y0, y1, seed) {
      const u = (a + b) / 2, y = (y0 + y1) / 2, rw = (b - a) / 2, rh = (y1 - y0) / 2, edge = [], hole = [];
      const lean = (chance(seed, 1) - .5) * 1.1, peel = Math.floor(chance(seed, 2) * 2) * 4 + 3;
      const rim = [[b, y], [b, y1], [u, y1], [a, y1], [a, y], [a, y0], [u, y0], [b, y0]];
      for (let j = 0; j < 8; j++) {
        // Narrow across, long up and down, and pulled over to one side.
        const t = j * Math.PI / 4, up = Math.sin(t) * (.5 + .44 * chance(seed, j, 3));
        const across = Math.cos(t) * (.3 + .5 * chance(seed, j, 6)) + lean * up * .55;
        edge.push(on(...rim[j], -deep));
        hole.push([u + Math.max(-.92, Math.min(.92, across)) * rw, y + up * rh]);
      }
      for (let j = 0; j < 8; j++) {
        const k = (j + 1) % 8, p = on(...hole[j], -deep), q = on(...hole[k], -deep);
        quad(edge[j], edge[k], q, p, j % 3 ? enamel : rust, .7, .42, PART.plate, null, [0, .4]);
        if ((j - peel + 8) % 8 > 1) continue;
        // Bent out and back over the plate, so that its bright torn edge catches the lamp.
        const lift = .45 + .45 * chance(seed, j, 5), far = .3 + .35 * chance(seed, j, 7);
        const tip = on(hole[j][0] + (hole[j][0] - u) * far, hole[j][1] + (hole[k][1] - hole[j][1]) * .2, -deep * (1 - lift));
        quad(q, p, tip, null, bright, .3, .8, PART.bare);
        quad(p, q, tip, null, rust, .3, .8, PART.bare);
      }
      // The far skin, lit from a tube that still burns low down in the wall.
      const low = y0 + (y1 - y0) * .16;
      shaft(on(a, y0, back), on(b, y0, back), on(b, low, back), on(a, low, back), steel, 1, .5, 1, PART.slim);
      shaft(on(a, low, back), on(b, low, back), on(b, y1, back), on(a, y1, back), steel, 1.1, 1, .12, PART.plate);
      box(a + 2.5, b - 2.5, low - .6, low + .6, back + .3, back + .3, strip, 1.2);
      // One frame of the far skin crosses the light.
      const beam = a + (b - a) * (.2 + .35 * chance(seed, 8));
      box(beam - 1.1, beam + 1.1, y0, y1, back + 1.4, back + 1.4, steel, .06, .16, (b - a) * .25);
    }

    // Two emergency circuits survive in the ward, one on each inner wall. The other crosses are dead glass.
    function cross(i, u) {
      const live = ((key === 'gantry' && side === 1) || (order === 1 && side === -1)) && i === 2 * Math.floor(n / 4) + order % 2;
      const glass = live ? strip : enamel, start = colors.length;
      box(u - 1.1, u + 1.1, -53, -41, -deep + .7, -deep + .7, glass, .57, .91);
      box(u - 4.6, u + 4.6, -48.1, -45.9, -deep + .8, -deep + .8, glass, .72);
      if (!live) return;
      const lateral = side * (hz + 7), dx = x + c * u * side - s * lateral, dz = z + s * u * side + c * lateral;
      signs.push({ start, base: colors.slice(start), gain: -1, source: null,
        x: vault.center[0] + vault.cos * dx - vault.sin * dz,
        z: vault.center[1] + vault.sin * dx + vault.cos * dz });
    }

    // A backlit depth gauge on the face of the stranded bow. Its chevrons sit above the approaching hull at full depth.
    function gauge(u) {
      box(u - 29, u + 29, -70, -7, 1, 1, steel, .12, .18);
      for (const d of [-1, 1]) {
        for (let k = 0; k < 8; k++) {
          const v = u + 26 * d, h = -66 + k * 8;
          box(v - 1, v + 1, h, h + 5, 1.1, 1.1, strip, .28 + .1 * k);
        }
        for (const h of [-58, -36]) {
          const v = u + d * 15;
          box(v - 4, v + 4, h, h + 18, 1.2, 1.2, strip, .63, 1.7, -d * 15);
        }
      }
    }
  }

  /** The cut end of a wall: two skins with the decks between them broken off at different lengths, and the lamp that marks the opening. */
  function end(order, side, hx, hz, at) {
    const on = (v, y, out) => at(side * (hx + out), y, -side * v), seed = order * 5 + side;
    const box = (a, b, y0, y1, out, tint, lo, hi = lo, part = null, light = null, crop = null) =>
      quad(on(a, y0, out), on(b, y0, out), on(b, y1, out), on(a, y1, out), tint, lo, hi, part, light, crop);
    const skin = Math.min(2, hz * .28), into = Math.min(7, hz * .8), inner = hz - skin;
    // The back of the hollow, one tall panel for every ten across, with the work light low down in it.
    const halls = Math.max(1, Math.round(inner / 7));
    for (let i = 0; i < halls; i++) {
      const a = -inner + 2 * inner * i / halls, b = a + 2 * inner / halls;
      for (const [y0, y1, low, high] of [[FOOT, -44, .1, .6], [-44, -.5, .32, .02]]) {
        shaft(on(a, y0, -into), on(b, y0, -into), on(b, y1, -into), on(a, y1, -into), grime, .9, low, high, TALL.panel);
      }
    }
    for (const d of [-1, 1]) {
      const a = d < 0 ? -hz : inner, b = d < 0 ? -inner : hz;
      for (const [y0, y1] of [[FOOT, -56], [-56, -28], [-28, -.4]]) {
        box(a, b, y0, y1, 0, glint, .55 + (y0 + 84) * .006, .8 + (y1 + 84) * .006, PART.flange);
        const p = on(d * inner, y0, 0), q = on(d * inner, y0, -into), r = on(d * inner, y1, -into), t = on(d * inner, y1, 0);
        if (d < 0) shaft(p, q, r, t, steel, .8, .25, .2, PART.slim); else shaft(q, p, t, r, steel, .8, .25, .2, PART.slim);
      }
    }
    for (const [row, y] of [-66, -45, -23].entries()) {
      const steps = Math.max(2, Math.round(inner / 5)), jut = j => -.4 - into * .75 * chance(seed, row, 30 + j) ** 2;
      for (let j = 0; j < steps; j++) {
        const a = -inner + 2 * inner * j / steps, b = a + 2 * inner / steps, oa = jut(j), ob = jut(j + 1);
        quad(on(a, y, oa), on(b, y, ob), on(b, y + 2.4, ob), on(a, y + 2.4, oa), bright, .3, .75, PART.bare);
        quad(on(a, y + 2.4, oa), on(b, y + 2.4, ob), on(b, y + 2.4, -into), on(a, y + 2.4, -into), steel, 1, .7, PART.slim, glow(.35));
      }
    }
    // A guard frame on the collider's own face carries the lamp: two tubes behind a hood.
    const w = Math.min(4.6, hz * .42);
    box(-w, w, -61, -45, -.1, neutral, .7, 1, TALL.panel);
    for (const d of [-1, 1]) box(d * w * .5 - w * .16, d * w * .5 + w * .16, -58.5, -47.5, .15, strip, .5, 1.5);
    quad(on(-w, -45, -.1), on(w, -45, -.1), on(w, -45, -into), on(-w, -45, -into), bright, .9, .3, PART.strap);
    if (hz > 9) for (const v of [-hz * .5, hz * .5]) box(v - .9, v + .9, FOOT, -1, -.3, steel, .5, .9, PART.flange);
  }

  /** What stands between the two skins, seen from above: frames across, deck plates, and holes down to the deck below. */
  function section(order, key, hx, hz, n, skin, at) {
    const pitch = 2 * hx / n, v1 = hz - skin - .3, covered = COVERED.has(key), wide = v1 > 11 ? 2 : 1;
    /** A level patch, `u` along the wall and `v` across it. */
    const flat = (u0, u1, a, b, y0, y1, tint, k0, k1, part, light = false, crop = null) =>
      quad(at(u0, y0, b), at(u1, y0, b), at(u1, y1, a), at(u0, y1, a), tint, k0, k1, part, light, crop);
    flat.at = at;
    for (let i = 0; i < n; i++) {
      const u0 = -hx + pitch * i + 1.1, u1 = -hx + pitch * (i + 1) - 1.1;
      for (let w = 0; w < wide; w++) {
        const a = -v1 + 2 * v1 * w / wide + (w ? .35 : 0), b = -v1 + 2 * v1 * (w + 1) / wide - (w < wide - 1 ? .35 : 0);
        const lot = chance(order * 3 + w, i, 40), tone = chance(order * 3 + w, i, 41), whole = !i || i === n - 1 || lot < (covered ? .72 : .5);
        const tint = tone > .94 ? rust : tone > .22 ? enamel : steel, k = .55 + .6 * chance(order, i * 3 + w, 42);
        const y = -2.6 - 1.2 * chance(order + w, i, 43), half = tone * 5 % 1 > .5 ? .5 : 0, crop = [half, half + .5];
        if (whole) {
          // Sprung at one edge, so that no two plates take the light alike.
          flat(u0, u1, a, b, y, y - .9 + 1.8 * lot, tint, k, k * .82, lot > .4 && !covered ? PART.louvre : PART.plate, false, lot > .4 && !covered ? null : crop);
          continue;
        }
        hole(order, i * 3 + w, u0, u1, a, b, y, tint, k, lot, flat);
      }
      if (covered) continue;
      // A pipe runs along the deck. It is parted wherever the deck is.
      const v = v1 * (chance(order, 0, 44) - .5), gone = chance(order * 3 + (wide > 1 && v > 0 ? 1 : 0), i, 40) >= .5 && i && i < n - 1;
      if (!gone && v1 > 4) {
        const r = .75, y = -1.1;
        flat(u0 - 1.1, u1 + 1.1, v - r, v + r, y, y, neutral, 1, 1.3, PART.runner);
        for (const d of [-1, 1]) {
          const p = at(u0 - 1.1, y - 1.7, v + d * r), q = at(u1 + 1.1, y - 1.7, v + d * r), e = at(u1 + 1.1, y, v + d * r), f = at(u0 - 1.1, y, v + d * r);
          if (d > 0) quad(p, q, e, f, neutral, .3, .8, PART.runner, false); else quad(q, p, f, e, neutral, .3, .8, PART.runner, false);
        }
      }
    }
    for (let i = 0; i <= n; i++) {
      const u = Math.max(-hx + 1.1, Math.min(hx - 1.1, -hx + pitch * i)), y = -.7 - .5 * chance(order, i, 45);
      // Across the wall in one piece, or parted with the ends sprung up and down.
      const parted = !covered && i && i < n && chance(order, i, 46) > .62, m = v1 * (chance(order, i, 47) - .5);
      for (const [a, b, ya, yb] of parted ? [[-v1, m - 1.6, y, y + 2.6], [m + 1.6, v1, y - 2.4, y]] : [[-v1, v1, y, y]]) {
        const w = 1.05;
        quad(at(u - w, yb, b), at(u + w, yb, b), at(u + w, ya, a), at(u - w, ya, a), i % 3 ? steel : bright, 1.05, .9, PART.strap, false);
        for (const d of [-1, 1]) {
          const p = at(u + d * w, ya - 4, a), q = at(u + d * w, yb - 4, b), e = at(u + d * w, yb, b), f = at(u + d * w, ya, a);
          if (d > 0) quad(q, p, f, e, steel, .2, .75, PART.flange, false); else quad(p, q, e, f, steel, .2, .75, PART.flange, false);
        }
      }
    }
  }

  /** A deck plate that has been torn off part of the way across, and what lies one deck down. */
  function hole(order, seed, u0, u1, a, b, y, tint, k, lot, flat) {
    const gone = lot > .8, low = y - 11, sodium = chance(order, seed, 50) > .55, steps = 5, wide = b - a;
    // How much of the plate is left, as a ragged line from one frame to the next.
    const keep = chance(order, seed, 51) > .5, reach = gone ? .16 : .3 + .3 * chance(order, seed, 52);
    const line = Array.from({ length: steps + 1 }, (_, j) => {
      const r = reach + (chance(order + j, seed, 53) - .5) * .34;
      return [u0 + (u1 - u0) * j / steps, keep ? a + wide * Math.max(.06, r) : b - wide * Math.max(.06, r)];
    });
    const level = r => y - 1.6 * chance(order, seed, 54) * r;
    for (let j = 0; j < steps; j++) {
      const [p0, q0] = line[j], [p1, q1] = line[j + 1], s0 = j / steps, s1 = (j + 1) / steps, t = q => (q - a) / wide;
      const at = flat.at, y0 = level(j % 2), y1 = level((j + 1) % 2), root = keep ? a : b, tr = keep ? 0 : 1;
      const edge = [[at(p0, y0, q0), s0, t(q0), k * 1.15, glow(0)], [at(p1, y1, q1), s1, t(q1), k * 1.15, glow(0)]];
      const back = [[at(p1, y, root), s1, tr, k * .8, glow(0)], [at(p0, y, root), s0, tr, k * .8, glow(0)]];
      sheet(keep ? [...edge, ...back] : [back[1], back[0], edge[1], edge[0]], tint, PART.plate);
      // The broken thickness, bright, over the dark.
      const c = [at(p0, y0 - 1.1, q0), at(p1, y1 - 1.1, q1), at(p1, y1, q1), at(p0, y0, q0)];
      if (keep) quad(...c, bright, .6, 1.5, PART.bare, false); else quad(c[1], c[0], c[3], c[2], bright, .6, 1.5, PART.bare, false);
    }
    const { at } = flat, v0 = keep ? a + wide * .02 : a, v1 = keep ? b : b - wide * .02;
    // The deck below: a grating or plate, brightest beside the lamp.
    const lampAt = keep ? b - wide * .16 : a + wide * .16;
    flat(u0, u1, v0, v1, low, low, steel, keep ? 1.2 : .8, keep ? .8 : 1.2, lot > .72 ? PART.louvre : PART.plate, glow(.62, sodium), lot > .72 ? null : [0, .5]);
    for (const [p, q] of [[[u0, v1], [u0, v0]], [[u1, v0], [u1, v1]], [[u1, v1], [u0, v1]], [[u0, v0], [u1, v0]]]) {
      shaft(at(p[0], low, p[1]), at(q[0], low, q[1]), at(q[0], y - 1, q[1]), at(p[0], y - 1, p[1]), grime, 1, .7, .06, PART.slim, sodium);
    }
    // A stringer still crosses the gap, and the lamp somebody left on the deck below.
    const m = (u0 + u1) / 2 + (lot - .7) * 12;
    quad(at(m - .7, y - 4, v1), at(m + .7, y - 4, v1), at(m + .7, y - 4 - 3 * lot, v0), at(m - .7, y - 4 - 3 * lot, v0), rust, .9, 1.3, PART.flange, glow(.12, sodium));
    if (wide > 5) flat(m + 1.5, Math.min(u1 - .8, m + 6), lampAt - .5, lampAt + .5, low + .4, low + .4, strip, 1, 1.4, null);
  }

  /** Rock and ice: a split column that fills its collider, and hangs into a broken root below. */
  function column(order, key, hx, hz, at) {
    const ice = key === 'ice', sides = 20, rows = [0, -15, -31, -46, -64, FOOT, -99, -116];
    const ring = rows.map((y, r) => Array.from({ length: sides }, (_, j) => {
      // Once round a square, starting in the middle of a face.
      const t = (j + .5) / sides * 4, f = Math.floor(t), q = (t - f) * 2 - 1;
      const [px, pz] = [[1, q], [-q, 1], [-1, -q], [q, -1]][f];
      const split = chance(order * 13 + j, ice ? Math.floor(r / 2) : r, 7);
      const root = Math.max(0, r - 5), shrink = root ? 1 - root * (.26 + .12 * chance(order, j, 8)) : 1;
      const cut = r ? split * PLATE_DEPTH * (ice && j % 3 === 0 ? 1 : .8) : 0;
      return at((hx - cut) * px * shrink, y + (r && r !== 5 ? (split - .5) * 7 : 0) - (root === 2 ? 22 * split : 0), (hz - cut) * pz * shrink);
    }));
    // The field rock's own scan, laid round the column and over its crown at one scale.
    const wrap = 4 * (hx + hz) / 62, st = (j, y) => [j / sides * wrap, y / 62];
    const stone = (points, tint, shades) => sheet(points.map(([p, s, t], i) => [p, s, t, shades[i], railLight(p[1], true)]), tint, null, false, stones);
    const crust = ice ? enamel.clone().lerp(new THREE.Color(0x4f9fe0), .8) : key === 'slag' ? enamel.clone().lerp(new THREE.Color(0x3a2b26), .6) : enamel.clone().lerp(new THREE.Color(0x8a7a66), .5);
    const fresh = crust.clone().lerp(new THREE.Color(ice ? 0xbfe6ff : 0xb9a88f), .5);
    for (let r = 1; r < rows.length; r++) for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides, lit = chance(order + j, r, 10);
      const tint = lit > .82 ? fresh : crust, g = (1.15 - .1 * r) * (.75 + .3 * lit);
      // Split along either diagonal so the facets do not line up in rows.
      const [A, B, C, D] = [ring[r][k], ring[r][j], ring[r - 1][j], ring[r - 1][k]];
      const [a, b, c, d] = [[A, ...st(j + 1, A[1])], [B, ...st(j, B[1])], [C, ...st(j, C[1])], [D, ...st(j + 1, D[1])]];
      if ((j + r) % 2) { stone([a, b, c], tint, [g * .8, g * .8, g]); stone([a, c, d], crust, [g * .6, g * 1.1, g * 1.1]); }
      else { stone([a, b, d], crust, [g * .7, g * .7, g * 1.1]); stone([b, c, d], tint, [g, g * .8, g * .8]); }
      // A vein of cold light lies in a few of the cracks in the ice.
      if (ice && r > 1 && r < 6 && chance(order, j, 11) > .8) {
        const m = at(0, 0, 0), len = Math.hypot(A[0] - B[0], A[2] - B[2]) || 1;
        const wx = (A[0] - B[0]) / len, wz = (A[2] - B[2]) / len;
        const vein = (p, w) => [m[0] + (p[0] - m[0]) * 1.0035 + w * wx, p[1], m[2] + (p[2] - m[2]) * 1.0035 + w * wz];
        quad(vein(B, .55), vein(B, 0), vein(C, 0), vein(C, .4), strip, .18, .5);
      }
    }
    // The crown is broken too: a rough shoulder, then a few tilted faces up to a split peak.
    const lift = Math.min(hx, 26) * (ice ? .5 : .34), crown = [ring[0]];
    for (const [q, h] of [[.74, .55], [.38, .95]]) crown.push(ring[0].map((_, j) => {
      const t = (j + .5) / sides * Math.PI * 2, u = chance(order * 5 + (ice ? j >> 1 : j), q * 100, 12), w = q * (.82 + .3 * u);
      return at(hx * w * Math.cos(t), lift * (h * (.35 + u)), hz * w * Math.sin(t));
    }));
    const over = p => [p, p[0] / 62, p[2] / 62];
    for (let r = 1; r < crown.length; r++) for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides, lit = chance(order + j, r, 13), tint = lit > .85 ? fresh : crust, g = .9 + .2 * lit;
      const [A, B, C, D] = [crown[r - 1][k], crown[r - 1][j], crown[r][j], crown[r][k]].map(over);
      stone([A, B, C], tint, [g, g, g * 1.1]);
      stone([A, C, D], crust, [g * .9, g, g]);
    }
    const peak = over(at(hx * .06, lift * .8, -hz * .05));
    for (let j = 0; j < sides; j += 2) stone([crown[2][(j + 2) % sides], crown[2][(j + 1) % sides], crown[2][j]].map(over).concat([peak]), j % 4 ? fresh : crust, [1, 1, 1, 1.15]);
  }

  /** Broken floor frames under the room and a keel in three lengths, out of reach below the deepest dive. */
  function floor() {
    const beam = (x0, z0, x1, z1, y, w, h, tint, g, part = PART.rail) => {
      const len = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / len * w, nz = (x1 - x0) / len * w, count = Math.max(1, Math.round(len / 26));
      for (let i = 0; i < count; i++) {
        const [a, b] = [i / count, (i + 1) / count], X = t => x0 + (x1 - x0) * t, Z = t => z0 + (z1 - z0) * t, wear = g * (.8 + .5 * chance(x1, z0, i));
        quad([X(a) + nx, y, Z(a) + nz], [X(b) + nx, y, Z(b) + nz], [X(b) - nx, y, Z(b) - nz], [X(a) - nx, y, Z(a) - nz], tint, wear, wear * .8, part, false);
        for (const e of h ? [-1, 1] : []) {
          const p = [X(a) + e * nx, y, Z(a) + e * nz], q = [X(b) + e * nx, y, Z(b) + e * nz];
          const lowP = [p[0], y - h, p[2]], lowQ = [q[0], y - h, q[2]];
          if (e > 0) quad(lowP, lowQ, q, p, tint, .06, g * .6, PART.flange, false); else quad(lowQ, lowP, p, q, tint, .06, g * .6, PART.flange, false);
        }
      }
    };
    /** A loose deck plate: worn face, torn outer edge and the thickness on every side that shows. */
    const slab = (side, x0, x1, z0, z1, tint, seed) => {
      const rim = [[0, 0], [.55, 0], [.86, .04], [1, .22], [.9, .44], [.97, .63], [.78, .82], [.62, 1], [0, 1]]
        .map(([s, t], j) => [j && j < 8 ? s * (.86 + .2 * chance(seed, j, 60)) : s, t]);
      const high = s => -104.6 + 3.4 * s * s * chance(seed, 1, 61);
      const at = ([s, t], d = 0) => [side * (x0 + (x1 - x0) * s), high(s) - d, z0 + (z1 - z0) * t];
      const ring = side > 0 ? rim.map((_, j) => rim[rim.length - 1 - j]) : rim, tone = .42 + .3 * chance(seed, 2, 62), kind = chance(seed, 3, 64) > .66 ? PART.louvre : PART.plate;
      sheet(ring.map(c => [at(c), c[0], c[1], tone * (.55 + .9 * c[0]), railLight(0, true)]), tint, kind, x1 - x0 < z1 - z0);
      // Two stiffeners are still riveted across it, one of them sprung past the edge.
      for (const [t, over] of [[.2, .5 + .4 * chance(seed, 4, 65)], [.72, 1.06]]) {
        const [a, b, c, e] = [[0, t - .04], [over, t - .04], [over, t + .04], [0, t + .04]].map(q => at(q, -.9));
        const [f, g] = [at([0, t + .04], .2), at([over, t + .04], .2)];
        quad(...(side > 0 ? [e, c, b, a] : [c, e, a, b]), steel, .9, 1.1, PART.strap, false);
        quad(...(side > 0 ? [f, g, c, e] : [g, f, e, c]), grime, .4, .9, PART.flange, false);
      }
      for (let j = 0; j < ring.length; j++) {
        const p = ring[j], q = ring[(j + 1) % ring.length];
        quad(at(p, 1.9), at(q, 1.9), at(q), at(p), bright, .12, .4, PART.bare, false);
      }
    };
    for (const [z0, z1] of [[-186, -74], [-52, 61], [78, 184]]) {
      beam(0, z0, 0, z1, -107, 3.2, 9, steel, .9, PART.strap);
      for (const side of [-1, 1]) beam(side * 4.6, z0 + 5, side * 4.6, z1 - 7, -109.5, 1.6, 0, rust, .8, PART.flange);
      beam(0, z0 + 3, 0, z1 - 3, -106.6, .32, 0, strip, .55);
    }
    for (let i = 0; i < 13; i++) {
      const z = -180 + i * 30;
      for (const side of [-1, 1]) {
        const stub = 26 + 92 * chance(i, side, lamp % 97), gap = chance(i, side, lamp % 89);
        beam(side * 3, z, side * stub, z, -106, 1.3, 6, chance(i, side, 63) > .7 ? rust : steel, .75, PART.flange);
        // A deck plate or two that nobody has cut out yet.
        if (gap > .62) {
          const x0 = 9 + 30 * gap;
          slab(side, x0, x0 + 15 + 22 * gap, z + 1.5, z + 28, gap > .9 ? rust : enamel, i * 2 + side);
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(plates.concat(filaments, stones));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(railUv, 2));
  geometry.addGroup(0, plates.length, 0);
  geometry.addGroup(plates.length, filaments.length, 1);
  if (stones.length) geometry.addGroup(plates.length + filaments.length, stones.length, 2);
  // Each face owns its vertices, so every turned edge stays hard.
  geometry.computeVertexNormals();
  return { geometry, signs, strip };
}
