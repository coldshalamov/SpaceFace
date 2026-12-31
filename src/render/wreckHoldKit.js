// The lower decks of the seven wreck holds, one kit for all of them.
// A wall is a gutted ship's side. The frames stand on the collider's own face,
// where a hull touches. The plating between them is sunk a little way in, torn
// open here and there on a lit cavity, and each frame's foot turns in under the
// room below the deepest dive. The far side of an outer wall is plain skin.
// Ice, stone and slag are one broken column each, with a root instead of a foot.
//
// Nothing above the bottom of the collider stands proud of it by more than TRIM.
import * as THREE from 'three';
import { DEG, PASSAGE_MODELS } from '../data/flightPassages.js';
import { modelTruthRow } from '../data/modelTruth.js';
import { vaultBulkhead } from '../data/wreckVaults.js';
import { STEEL, steelSheetUv } from './arenaSets/foundrySteelSheet.js';

export const TRIM = 1.3;
/** How far the plating lies behind the frames, and how far a torn hole reaches behind that. */
export const PLATE_DEPTH = 4.2, CAVITY_DEPTH = 5.5;
/** Closer together than any hull is wide, so that nobody can fly into the space between two frames. */
export const FRAME_PITCH = 17;
/** Nobody dives below -72. Everything under the collider hangs out of reach. */
const FOOT = -84;

// Opaque groups: painted steel that takes the lamp, and live strips that share the running lights.
// `keel`: a ship or a built deck, so broken floor frames cross under the room. A quarry and an ice shoal have none.
export const HOLDS = {
  vault_pallas_drift: { paint: 0x594330, lamp: 0xffb446, stripes: true },
  vault_io_reach: { paint: 0x567080, lamp: 0x84ffdf, keel: true, ward: true },
  vault_sker_haven: { paint: 0x4d365a, lamp: 0xe290ff, keel: true },
  vault_orcus_shadow: { paint: 0x343556, lamp: 0xffdc88, keel: true },
  vault_nereid_shoal: { paint: 0x30517c, lamp: 0x70deff },
  vault_eunomia_gulf: { paint: 0x693d41, lamp: 0xff8d71, keel: true, stripes: true },
  vault_veil_nebula: { paint: 0x24666b, lamp: 0x98ffde },
};

const ROCK = new Set(['ice', 'stone', 'slag']);

/** The same number every time for the same place on the same wall. The picture has no dice of its own. */
const chance = (a, b, c = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

export function buildHoldGeometry(vault) {
  const { paint, lamp, keel, ward, stripes } = HOLDS[vault.id];
  const positions = [], colors = [], uv = [], railUv = [], plates = [], filaments = [], signs = [];
  const steel = new THREE.Color(0x40516b), enamel = new THREE.Color(paint), strip = new THREE.Color(lamp);
  const glint = steel.clone().lerp(strip, .35), rust = steel.clone().lerp(new THREE.Color(0x8a4a26), .55);

  function vertex([x, y, z], tint, k, lit) {
    positions.push(vault.offset + x, y, z);
    colors.push(tint.r * k, tint.g * k, tint.b * k);
    railUv.push(lit ? .25 : .75, (.5 - y) / 85);
  }
  /** Corners run anticlockwise seen from the open side. `k0` lights the first two, `k1` the rest. */
  function quad(a, b, d, e, tint, k0, k1 = k0, lit = true) {
    const indices = tint === strip ? filaments : plates;
    const w = Math.hypot(b[0] - a[0], b[2] - a[2]), h = Math.abs(d[1] - b[1]);
    const tall = h > w;
    const island = !h ? STEEL.rolled : h > 40 && w > 12 ? STEEL.shutter
      : Math.max(w, h) > 4 * Math.min(w, h) ? STEEL.flange : tall ? STEEL.column : STEEL.rail;
    const turn = tall && island !== STEEL.column;
    uv.push(...steelSheetUv(island, 0, 1), ...steelSheetUv(island, turn ? 0 : 1, turn ? 0 : 1), ...steelSheetUv(island, 1, 0));
    if (e) uv.push(...steelSheetUv(island, turn ? 1 : 0, turn ? 1 : 0));
    const i = positions.length / 3;
    vertex(a, tint, k0, lit);
    vertex(b, tint, k0, lit);
    vertex(d, tint, k1, lit);
    indices.push(i, i + 1, i + 2);
    if (!e) return;
    vertex(e, tint, k1, lit);
    indices.push(i, i + 2, i + 3);
  }

  for (const [order, bar] of vault.bars.entries()) {
    const [key, x, z, , yaw, low] = bar;
    if (low) continue;
    const { hx, hz } = vaultBulkhead(bar, modelTruthRow(PASSAGE_MODELS[key]));
    const c = Math.cos(yaw * DEG), s = Math.sin(yaw * DEG);
    const at = (u, y, v) => [x + c * u - s * v, y, z + s * u + c * v];
    // Capped at the underside of the machinery.
    quad(at(-hx, 0, hz), at(hx, 0, hz), at(hx, 0, -hz), at(-hx, 0, -hz), steel, .34, .34, false);
    if (ROCK.has(key)) { column(order, key, hx, hz, at); continue; }
    for (const side of [-1, 1]) {
      // The side of the wall that looks into the room is the inside of the ship. A wall that
      // stands in the room itself was a bulkhead: frames on both of its faces.
      const outside = Math.hypot(x, z) > 118 && side * (-s * x + c * z) > 0;
      face({ order, key, hx, hz, side, x, z, c, s, at, outside });
      end(side, hx, hz, at);
    }
  }
  if (keel) floor(vault);

  function face({ order, key, hx, hz, side, x, z, c, s, at, outside }) {
    /** `u` along the wall, `out` from the collider's face: 0 is the face, below 0 is inside the wall. */
    const on = (u, y, out) => at(u * side, y, (hz + out) * side);
    const box = (a, b, y0, y1, o0, o1, tint, lo, hi = lo, rake = 0) =>
      quad(on(a, y0, o0), on(b, y0, o0), on(b + rake, y1, o1), on(a + rake, y1, o1), tint, lo, hi);
    const deep = Math.min(PLATE_DEPTH, hz * .5), back = -Math.min(deep + CAVITY_DEPTH, hz * .92);
    const n = Math.max(2, Math.round(2 * hx / FRAME_PITCH)), pitch = 2 * hx / n;
    if (outside) {
      // Lapped outer skin. Three strakes, every other one standing over its neighbours' edges.
      for (let i = 0; i < n; i += 2) {
        const a = -hx + pitch * i, b = Math.min(hx, a + pitch * 2);
        for (const [k, [y0, y1]] of [[-84, -58], [-58, -27], [-27, 0]].entries()) {
          const worn = chance(order, i, k), lap = (k + i / 2) % 2 ? 0 : -.7;
          box(a + .5, b - .5, y0 + .5, y1 - .5, lap, lap, worn > .7 ? rust : k === 1 ? enamel : steel, .2 + .2 * worn, .34 + .2 * worn);
        }
      }
      box(-hx, hx, FOOT, 0, -1.3, -1.3, steel, .05);
    } else {
      for (let i = 0; i <= n; i++) frame(i, -hx + pitch * i);
      for (let i = 0; i < n; i++) bay(i, -hx + pitch * i + 1, -hx + pitch * (i + 1) - 1);
      // Two stringers run behind the frames from end to end and tie them together.
      for (const y of [-61, -33]) {
        box(-hx, hx, y - 1.5, y + 1.5, -1.6, -1.6, steel, .5, .7);
        quad(on(-hx, y + 1.5, -1.6), on(hx, y + 1.5, -1.6), on(hx, y + 1.5, -deep), on(-hx, y + 1.5, -deep), steel, .9, .45);
      }
      box(-hx, hx, -9, 0, -.4, -.4, enamel, .5, .3);
      box(-hx, hx, -11, -9, -deep, -.4, steel, .12, .3);
    }
    // The ends of a wall are the edges of a way through. Both keep a lit post.
    for (const d of [-1, 1]) {
      const u = d * (hx - 3.4);
      box(u - .9, u + .9, -57, -41, .9, .9, strip, .6, 1.8);
    }
    if (side === -1 && vault.vents?.[1].index === order) gauge(x);

    /** One rib of the hull: a flange on the collider's face, two webs behind it, and a foot that turns in below. */
    function frame(i, u0) {
      const u = Math.max(-hx + 1.1, Math.min(hx - 1.1, u0)), w = 1.1;
      box(u - w, u + w, FOOT + 2, -9, 0, 0, i % 3 ? steel : glint, .55, .95);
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
      box(a, b, FOOT, -62.5, -deep, -deep, odd ? enamel : steel, .2, .5);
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
          box(a, b, y0, y1, -deep, -deep, (odd + k) % 2 ? enamel : steel, .26 + .2 * lot, .5 + .2 * lot);
          if (signed) cross(i, (a + b) / 2);
          else if (stripes && k && odd) {
            for (let j = 0; j < 3; j++) box(a + 1 + j * 4.2, a + 3 + j * 4.2, y0 + 5, y0 + 13, -deep + .3, -deep + .3, strip, .2, .44, 3.4);
          } else if (lot > .8) {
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
        quad(edge[j], edge[k], q, p, j % 3 ? enamel : rust, .34, .2);
        if ((j - peel + 8) % 8 > 1) continue;
        // Bent out and back over the plate, so that its bright torn edge catches the lamp.
        const lift = .45 + .45 * chance(seed, j, 5), far = .3 + .35 * chance(seed, j, 7);
        const tip = on(hole[j][0] + (hole[j][0] - u) * far, hole[j][1] + (hole[k][1] - hole[j][1]) * .2, -deep * (1 - lift));
        quad(q, p, tip, null, steel, .4, 1.1);
        quad(p, q, tip, null, rust, .2, .5);
      }
      box(a, b, y0, y1, back, back, strip, .3, .015);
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

  /** The cut end of a wall: two skins with the dark between them, and the lamp that marks the opening. */
  function end(side, hx, hz, at) {
    const on = (v, y, out) => at(side * (hx + out), y, -side * v);
    const box = (a, b, y0, y1, out, tint, lo, hi = lo) => quad(on(a, y0, out), on(b, y0, out), on(b, y1, out), on(a, y1, out), tint, lo, hi);
    box(-hz, hz, FOOT, 0, -1.2, steel, .05, .12);
    const skin = Math.min(2, hz * .28);
    box(-hz, -hz + skin, FOOT, 0, 0, glint, .3, .8);
    box(hz - skin, hz, FOOT, 0, 0, glint, .3, .8);
    for (const y of [-66, -45, -23]) box(-hz + skin, hz - skin, y, y + 3, -.4, steel, .2, .75);
    box(-hz * .22, hz * .22, -58, -48, .2, strip, .22, .67);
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
    for (let r = 1; r < rows.length; r++) for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides, shade = .9 - .1 * r, lit = chance(order + j, r, 10);
      const tint = lit > .72 ? glint : enamel, g = shade * (.45 + .75 * lit);
      // Split along either diagonal so the facets do not line up in rows.
      const [A, B, C, D] = [ring[r][k], ring[r][j], ring[r - 1][j], ring[r - 1][k]];
      if ((j + r) % 2) { quad(A, B, C, null, tint, g * .8, g, false); quad(A, C, D, null, enamel, g * .6, g * 1.1, false); }
      else { quad(A, B, D, null, enamel, g * .7, g * 1.1, false); quad(B, C, D, null, tint, g, g * .8, false); }
      // A vein of cold light lies in a few of the cracks in the ice.
      if (ice && r > 1 && r < 6 && chance(order, j, 11) > .8) {
        const m = at(0, 0, 0), len = Math.hypot(A[0] - B[0], A[2] - B[2]) || 1;
        const wx = (A[0] - B[0]) / len, wz = (A[2] - B[2]) / len;
        const vein = (p, w) => [m[0] + (p[0] - m[0]) * 1.0035 + w * wx, p[1], m[2] + (p[2] - m[2]) * 1.0035 + w * wz];
        quad(vein(B, .55), vein(B, 0), vein(C, 0), vein(C, .4), strip, .18, .5);
      }
    }
  }

  /** Broken floor frames under the room and a keel in three lengths, out of reach below the deepest dive. */
  function floor() {
    const beam = (x0, z0, x1, z1, y, w, h, tint, g) => {
      const len = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / len * w, nz = (x1 - x0) / len * w;
      quad([x0 + nx, y, z0 + nz], [x1 + nx, y, z1 + nz], [x1 - nx, y, z1 - nz], [x0 - nx, y, z0 - nz], tint, g, g * .8, false);
      for (const e of h ? [-1, 1] : []) {
        const p = [x0 + e * nx, y, z0 + e * nz], q = [x1 + e * nx, y, z1 + e * nz];
        const lowP = [p[0], y - h, p[2]], lowQ = [q[0], y - h, q[2]];
        if (e > 0) quad(lowP, lowQ, q, p, tint, .06, g * .4, false); else quad(lowQ, lowP, p, q, tint, .06, g * .4, false);
      }
    };
    for (const [z0, z1] of [[-186, -74], [-52, 61], [78, 184]]) {
      beam(0, z0, 0, z1, -107, 3.2, 9, steel, .5);
      beam(0, z0 + 3, 0, z1 - 3, -106.6, .5, 0, glint, .9);
    }
    for (let i = 0; i < 13; i++) {
      const z = -180 + i * 30;
      for (const side of [-1, 1]) {
        const stub = 26 + 92 * chance(i, side, lamp % 97), gap = chance(i, side, lamp % 89);
        beam(side * 3, z, side * stub, z, -106, 1.3, 6, steel, .42);
        // A deck plate or two that nobody has cut out yet.
        if (gap > .62) {
          const x0 = side * (9 + 30 * gap), x1 = x0 + side * (15 + 22 * gap), z1 = z + 28;
          const a = [x0, -105, z + 1.5], b = [x1, -105, z + 1.5 + 6 * gap], d = [x1 - side * 7, -104, z1 - 9 * gap], e = [x0, -105, z1];
          if (side > 0) quad(e, d, b, a, gap > .8 ? rust : enamel, .3, .42, false); else quad(a, b, d, e, gap > .8 ? rust : enamel, .3, .42, false);
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(plates.concat(filaments));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(railUv, 2));
  geometry.addGroup(0, plates.length, 0);
  geometry.addGroup(plates.length, filaments.length, 1);
  // Each face owns its vertices, so every turned edge stays hard.
  geometry.computeVertexNormals();
  return { geometry, signs, strip };
}
