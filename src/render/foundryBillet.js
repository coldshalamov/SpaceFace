// The crane and its loose load share the same mesh and material recipes.
import { getGeometry, getMaterial, noDispose } from './visualResources.js';
import { foundryCoreColor } from './look.js';
import * as THREE from 'three';
import { hash32, mulberry32 } from '../core/rng.js';
import { STEEL, steelSheetUv, wearSteelSheet } from './arenaSets/foundrySteelSheet.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';

/** The one steel every loose Foundry load wears, off the hall's worn sheet. */
const foundryFreightMaterial = () => getMaterial('foundrytoy:freight-steel', () => stampSharedMaterialRole(wearSteelSheet(
  new THREE.MeshStandardMaterial({
    color: 0xe0dcd4, roughness: 1, metalness: 0, envMapIntensity: 0, // a closed hall has no sky to shine on its sides
  })), SHARED_MATERIAL_ROLE.STATION));

// Outside of the casting only. The paired flanges carry the impact load,
// the broad cheeks sit safely inside, and the round ram print is let into
// the top between the four hot shoes. Keep the four flats on the box faces.
function casting(hx, hy, hz) {
  const p = [], uv = [], indices = [];
  function ring(y, r, flat) {
    return [[-flat, y, r], [flat, y, r], [r, y, flat], [r, y, -flat],
      [flat, y, -r], [-flat, y, -r], [-r, y, -flat], [-r, y, flat]];
  }
  function point([x, y, z], island, u, down) {
    p.push(x * hx, y * hy, z * hz);
    uv.push(...steelSheetUv(island, u, down));
  }
  function cap(row, island, bottom) {
    const k = p.length / 3, d = 2 * row[0][2];
    for (const v of row) point(v, island, .5 + v[0] / d, .5 + v[2] / d);
    for (let i = 1; i < 7; i++) {
      if (bottom) indices.push(k, k + i + 1, k + i);
      else indices.push(k, k + i, k + i + 1);
    }
  }
  let row = ring(-1, .89, .74);
  cap(row, STEEL.tooth, true);
  function band(y, radius, span, panel, seam, top = 0, base = 1) {
    const next = ring(y, radius, span);
    for (let j = 0; j < 8; j++) {
      const n = (j + 1) % 8, k = p.length / 3;
      const corner = j % 2;
      // Two red inspection doors face the ends of the line. One carries
      // the shift's chalk mark. The vented shutters stay on the long sides.
      const hatch = panel === STEEL.shutter && j % 4 === 0;
      const island = hatch ? (j === 0 ? STEEL.cheekTagged : STEEL.cheek) : corner ? seam : panel;
      const v0 = corner || hatch ? 1 : base, v1 = corner || hatch ? 0 : top;
      point(row[j], island, 0, v0); point(row[n], island, 1, v0);
      point(next[n], island, 1, v1); point(next[j], island, 0, v1);
      indices.push(k, k+1, k+2, k, k+2, k+3);
    }
    row = next;
  }
  band(-.88, 1, .8, STEEL.rail, STEEL.rolled);
  band(-.66, 1, .8, STEEL.strap, STEEL.tooth);
  band(-.54, .915, .71, STEEL.flange, STEEL.rolled);
  band(.45, .915, .71, STEEL.shutter, STEEL.toothOchre, .04, .755);
  band(.57, 1, .8, STEEL.rail, STEEL.rolled);
  band(.88, 1, .8, STEEL.foot, STEEL.tooth);
  band(1, .89, .76, STEEL.strap, STEEL.rolled);
  band(1, .51, .4, STEEL.flange, STEEL.toothOchre);
  band(.89, .44, .36, STEEL.spoke, STEEL.rolled);
  cap(row, STEEL.hub, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Uint16BufferAttribute(uv.map(v => Math.round(v * 65535)), 2, true));
  g.setIndex(indices);
  g.computeVertexNormals();
  const normals = g.attributes.normal.array;
  g.setAttribute('normal', new THREE.Int16BufferAttribute(
    Int16Array.from(normals, v => Math.round(v * 32767)), 3, true));
  return g;
}

// Four banks of induction slots stay visible through the crane cutaway.
// Each lip and its bright recess are one continuous surface. The steel
// between slots is the casting itself, including on the foreshortened sides.
function clampShoes(hx, hy, hz) {
  const p = [], colors = [], indices = [];
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    function slot(plane, at, heat) {
      const k = p.length / 3;
      function face(a, b, c) {
        if (side === end) indices.push(k + a, k + b, k + c);
        else indices.push(k + a, k + c, k + b);
      }
      function vertex(u, v, hot, core = false) {
        // Stagger the top row along the direction of the draw dies. The
        // side peep holes follow the belt round the chamfered corners.
        const lift = core ? 1.008 : 1.004;
        if (plane === 0) {
          p.push(side * (.554 + .274 * u + .016 * v) * hx, lift * hy, end * (at + v * .051) * hz);
        } else {
          const span = .743 - .326 * u;
          const y = plane === 1 ? 1.45 - at - .045 * v : at + .045 * v;
          if (plane === 1) p.push(side * lift * hx, y * hy, end * span * hz);
          else p.push(side * span * hx, y * hy, end * lift * hz);
        }
        const glow = core ? hot * 1.32 : hot;
        colors.push(Math.min(glow, 1), Math.min(hot * glow, 1), Math.min(hot * hot * glow, 1));
      }
      vertex(0, -1, .034); vertex(0, 1, .004);
      vertex(1, 1, .009); vertex(1, -1, .08);
      if (plane === 0) {
        vertex(.18, -.28, heat * .75, true); vertex(.18, .22, heat * .54, true);
        vertex(.83, .22, heat * .81, true); vertex(.83, -.28, heat, true);
        face(0,1,5); face(0,5,4); face(1,2,6); face(1,6,5);
        face(2,3,7); face(2,7,6); face(3,0,4); face(3,4,7);
        face(4,5,6); face(4,6,7);
      } else {
        vertex(.15, 0, heat, true); vertex(.85, 0, heat * .76, true);
        face(0,1,4); face(4,1,2); face(4,2,5);
        face(5,2,3); face(5,3,0); face(4,5,0);
      }
    }
    for (let i = 0; i < 4; i++) {
      slot(0, .286 + .137 * i, [.74, .96, 1, .83][i]);
    }
    for (const plane of [1, 2]) {
      slot(plane, .655, .98);
      slot(plane, .793, .72);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Uint8BufferAttribute(colors.map(v => Math.round(255 * v)), 3, true));
  g.setIndex(indices);
  return g;
}

// The white-hot load, as light: an ingot under a skin of cooled scale, split into plates, with the heat showing in the
// cracks between them and where the scale has flaked off. The picture is one tile of heat, and every face reads its own
// part of it. A vertex says how hot the face is there: orange in the middle, deep red at the corners and the foot. All of
// it stays under white, or the bloom flattens it. The ordinary load is cold steel with orange slots.
/** Scale to crack, coldest first, as linear light. */
const HOT_RAMP = [[0.06, 0.008, 0.004], [0.26, 0.026, 0.004], [0.72, 0.115, 0.008], [1.4, 0.4, 0.025], [2.1, 0.9, 0.09]];
const HOT_GAIN = HOT_RAMP.at(-1)[0];
const HOT_TILE = 384;
const smooth = (from, to, v) => { const k = Math.max(0, Math.min(1, (v - from) / (to - from))); return k * k * (3 - 2 * k); };

/** One repeating tile of cracked scale, built once with the hall. */
function hotScaleTile() {
  const n = HOT_TILE;
  const roll = (seed, count) => Float32Array.from({ length: count }, mulberry32(hash32('foundry-hot-scale', seed)));
  /** Repeating noise, 0..1, of `cells` cells across the tile. */
  const noise = (seed, cells) => {
    const at = roll(seed, cells * cells);
    return (x, y) => {
      const u = (x + 1) * cells, v = (y + 1) * cells, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
      const s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
      const i0 = i % cells, i1 = (i + 1) % cells, j0 = (j % cells) * cells, j1 = ((j + 1) % cells) * cells;
      return (at[j0 + i0] * (1 - s) + at[j0 + i1] * s) * (1 - t) + (at[j1 + i0] * (1 - s) + at[j1 + i1] * s) * t;
    };
  };
  /** Repeating plates: how far a point is from the nearest crack, and the plate's own number, 0..1. */
  const plates = (seed, cells) => {
    const px = roll(seed + 'x', cells * cells), py = roll(seed + 'y', cells * cells), tone = roll(seed + 'tone', cells * cells);
    const dx = new Float64Array(9), dy = new Float64Array(9), hit = { crack: 0, tone: 0 };
    return (x, y) => {
      const u = (x + 1) * cells, v = (y + 1) * cells, i = Math.floor(u), j = Math.floor(v);
      let best = Infinity, own = 0;
      for (let k = 0, cj = j - 1; cj <= j + 1; cj++) for (let ci = i - 1; ci <= i + 1; ci++, k++) {
        const cell = (cj % cells) * cells + ci % cells;
        dx[k] = ci + 0.08 + 0.84 * px[cell] - u;
        dy[k] = cj + 0.08 + 0.84 * py[cell] - v;
        const d = dx[k] * dx[k] + dy[k] * dy[k];
        if (d < best) { best = d; own = k; hit.tone = tone[cell]; }
      }
      let crack = Infinity;
      for (let k = 0; k < 9; k++) {
        if (k === own) continue;
        const ex = dx[k] - dx[own], ey = dy[k] - dy[own];
        const gap = ((dx[k] + dx[own]) * ex + (dy[k] + dy[own]) * ey) / (2 * Math.sqrt(ex * ex + ey * ey));
        if (gap < crack) crack = gap;
      }
      hit.crack = crack / cells;
      return hit;
    };
  };
  const large = noise('large', 3), patch = noise('patch', 7), bend = noise('bend', 9), bend2 = noise('bend2', 9);
  const rough = noise('rough', 23), rough2 = noise('rough2', 26), grit = noise('grit', 71);
  const big = plates('big', 5), small = plates('small', 15);
  const ramp = new Uint8Array(256 * 3), colour = new THREE.Color();
  for (let i = 0; i < 256; i++) {
    const k = i / 255 * (HOT_RAMP.length - 1), a = Math.min(HOT_RAMP.length - 2, Math.floor(k));
    colour.setRGB(...HOT_RAMP[a].map((v, c) => (v + (HOT_RAMP[a + 1][c] - v) * (k - a)) / HOT_GAIN)).convertLinearToSRGB();
    ramp.set(colour.toArray().map(v => Math.round(255 * v)), i * 3);
  }
  const pixels = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i / n, y = j / n;
    // Bent, so that nothing lies along the tile's own rows.
    const bx = bend(x, y) - 0.5, by = bend2(x, y) - 0.5, l = large(x, y);
    const r = rough(x + 0.16 * by, y + 0.16 * bx), r2 = rough2(x - 0.16 * bx, y + 0.16 * by), g = grit(x + 0.1 * bx, y - 0.1 * by);
    const wx = x + 0.055 * bx + 0.02 * (r - 0.5), wy = y + 0.055 * by + 0.02 * (r2 - 0.5);
    const { crack, tone } = big(wx, wy);
    // Thick scale is nearly black. It thins to red, and where it has flaked off the skin under it is orange.
    const flaked = smooth(0.52, 0.74, 0.62 * patch(wx, wy) + 0.28 * tone + 0.2 * r + 0.05 * g);
    let heat = 0.1 + 0.2 * tone + 0.16 * (r - 0.5) + 0.07 * (g - 0.5) + flaked * (0.2 + 0.16 * l + 0.1 * (r2 - 0.5));
    // The hairlines only open here and there.
    const open = smooth(0.4, 0.62, r2 * 0.4 + l * 0.6);
    if (open > 0) heat += 0.26 * open * smooth(0.0045, 0.0005, small(wx, wy).crack);
    if (crack < 0.09) heat += 0.2 * Math.exp(-crack / 0.02);
    const width = 0.004 + 0.011 * l * l + 0.006 * r2;
    if (crack < width) heat += (1.02 - heat) * smooth(width, width * 0.25, crack);
    const at = Math.max(0, Math.min(255, Math.round(255 * heat))) * 3, q = (j * n + i) * 4;
    pixels[q] = ramp[at]; pixels[q + 1] = ramp[at + 1]; pixels[q + 2] = ramp[at + 2]; pixels[q + 3] = 255;
  }
  const tile = new THREE.DataTexture(pixels, n, n);
  tile.colorSpace = THREE.SRGBColorSpace;
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.magFilter = THREE.LinearFilter;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.generateMipmaps = true;
  tile.anisotropy = 4;
  tile.needsUpdate = true;
  return tile;
}

/** The one light every hot part of a Foundry load gives. A vertex's colour says how much of it, and may be more than 1. */
const heatMaterial = (key = 'foundry:vent-heat', light = foundryCoreColor, tile = () => null) => getMaterial(key,
  () => new THREE.MeshBasicMaterial({ color: light(), vertexColors: true, map: tile() }));
/** The same light through the tile of scale. The flight program always has a map in it, so this adds none. */
const hotScaleMaterial = () => heatMaterial('foundry:hot-scale', () => new THREE.Color().setScalar(HOT_GAIN), () => noDispose(hotScaleTile()));

/** Each face is [across, up, out, how hot, where its part of the tile starts]. The four sides stand in turn round the block. */
const HOT_FACES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0], 0.92, 0, 0],
  [[1, 0, 0], [0, 1, 0], [0, 0, 1], 0.78, 0.13, 0.41],
  [[0, 0, -1], [0, 1, 0], [1, 0, 0], 0.6, 0.57, 0.08],
  [[-1, 0, 0], [0, 1, 0], [0, 0, -1], 0.7, 0.36, 0.72],
  [[0, 0, 1], [0, 1, 0], [-1, 0, 0], 0.52, 0.81, 0.23],
];
const HOT_GRID = 4, HOT_SHOULDER = 0.94;
/** A place in the tile that is the middle of a wide crack. */
const HOT_CRACK_AT = [0.178, 0.186];
/** The glowing block: the load's own box with its edges broken, and no underside. */
function glowingBlock(hx, hy, hz) {
  const unit = i => (hash32('foundry-hot-edge', i) % 4096) / 4096;
  const half = [hx, hy, hz], p = [], uv = [], colors = [], indices = [], period = 2 * hz;
  /** `k` 1 is the picture as it is. Metal that has lost heat goes red as well as dark. */
  const point = (at, k, u, v) => {
    p.push(...at);
    uv.push(u, v);
    colors.push(k, k ** 1.6, k ** 2.2);
    return p.length / 3 - 1;
  };
  const faces = HOT_FACES.map(([across, up, out, light, u0, v0], face) => {
    const top = face === 0, w = Math.abs(across[0]) * hx + Math.abs(across[2]) * hz, h = top ? hz : hy;
    const at = [];
    for (let j = 0; j <= HOT_GRID; j++) for (let i = 0; i <= HOT_GRID; i++) {
      const s = 2 * i / HOT_GRID - 1, t = 2 * j / HOT_GRID - 1;
      const x = s * w * HOT_SHOULDER, y = top ? t * h * HOT_SHOULDER : -h + (t + 1) / 2 * h * (1 + HOT_SHOULDER);
      // The corners go cold first, and the deck draws the heat out of a side's foot.
      const k = top ? 1.12 - 0.5 * ((s * s + t * t) / 2) ** 1.5 : (0.42 + 0.58 * ((t + 1) / 2) ** 0.8) * (1 - 0.3 * s ** 4);
      at.push(point(half.map((size, a) => across[a] * x + up[a] * y + out[a] * size), light * k, u0 + x / period, v0 + y / period));
    }
    for (let j = 0; j < HOT_GRID; j++) for (let i = 0; i < HOT_GRID; i++) {
      const k = j * (HOT_GRID + 1) + i, over = k + HOT_GRID + 1;
      indices.push(at[k], at[k + 1], at[over + 1], at[k], at[over + 1], at[over]);
    }
    return (i, j) => at[j * (HOT_GRID + 1) + i];
  });
  // The broken edges: scale does not hold on them, so they are all crack, here hotter and there colder. Strips on the
  // faces' own points, so that no gap can open.
  const [lid, ...sides] = faces, last = HOT_GRID;
  const worn = (from, cold) => point(p.slice(3 * from, 3 * from + 3), colors[3 * from] * cold * (0.45 + 0.55 * unit(from)), ...HOT_CRACK_AT);
  const quad = (a, b, c, d) => indices.push(a, b, c, a, c, d);
  sides.forEach((side, n) => {
    const next = sides[(n + 1) % 4];
    const edge = [i => lid(i, 0), i => lid(last, i), i => lid(last - i, last), i => lid(0, last - i)][n];
    const row = (from, cold = 0.85) => Array.from({ length: last + 1 }, (_, i) => worn(from(i), cold));
    const over = row(edge), under = row(i => side(i, last)), left = row(i => side(last, i), 0.7), right = row(i => next(0, i), 0.7);
    for (let i = 0; i < last; i++) {
      quad(under[i], under[i + 1], over[i + 1], over[i]);
      quad(left[i], right[i], right[i + 1], left[i + 1]);
    }
    indices.push(over[last], left[last], right[last]);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  return g;
}

/** What the crane grips a white-hot load by: a steel corner on each corner of its top, a shade proud of the block. */
function cornerClamps(hx, hy, hz) {
  const p = [], uv = [], indices = [];
  const proud = 0.03 * hy, tall = 0.36 * hy;
  function box(x0, x1, y0, y1, z0, z1) {
    const at = [[x0, x1], [y0, y1], [z0, z1]];
    // Every face but the one underneath, each wound to face out.
    for (const [axis, end] of [[1, 1], [0, 0], [0, 1], [2, 0], [2, 1]]) {
      const k = p.length / 3, a = (axis + 1) % 3, b = (axis + 2) % 3;
      for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const v = [0, 0, 0];
        v[axis] = at[axis][end];
        v[a] = at[a][i];
        v[b] = at[b][j];
        p.push(...v);
        uv.push(...steelSheetUv(axis === 1 ? STEEL.tooth : STEEL.rolled, i, j));
      }
      indices.push(...(end ? [k, k + 1, k + 2, k, k + 2, k + 3] : [k, k + 2, k + 1, k, k + 3, k + 2]));
    }
  }
  const span = (side, half, long) => (side < 0 ? [-half - proud, -half + long] : [half - long, half + proud]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    box(...span(x, hx, 0.44 * hx), hy - tall, hy + proud, ...span(z, hz, 0.17 * hz));
    box(...span(x, hx, 0.19 * hx), hy - tall, hy + proud * 0.9, ...span(z, hz, 0.4 * hz));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Uint16BufferAttribute(uv.map(v => Math.round(v * 65535)), 2, true));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.setAttribute('normal', new THREE.Int16BufferAttribute(
    Int16Array.from(g.attributes.normal.array, v => Math.round(v * 32767)), 3, true));
  return g;
}

/**
 * The Foundry crane's steel billet (src/data/foundryArenaPlan.js FOUNDRY_BILLET): a square-section
 * ingot exactly on its floor collider's box (sg02's rock box, half extents 0.78 x 0.8 x 0.86 of the
 * radius), worn bolted steel with a clamp boss and banks of hot vents on the cheeks. The
 * Foundry set hangs the same build (same shared geometry and materials) on the crane's trolley when a
 * round clear takes the live load off the clamp, so the trolley carries it home without a blink.
 * A load that burns through hulls (`data.burnsThrough`) is the same box, glowing through cracked scale from edge to edge.
 */
export function buildFoundryBillet(e) {
  const R = Math.max(6, Number(e.radius) || 40);
  const g = new THREE.Group();
  const hx = 0.78 * R, hy = 0.8 * R, hz = 0.86 * R;
  const hot = !!e.data?.burnsThrough;
  const body = hot
    ? new THREE.Mesh(getGeometry('foundry:billet-hot:' + R, () => glowingBlock(hx, hy, hz)), hotScaleMaterial())
    : new THREE.Mesh(getGeometry('foundry:billet:' + R, () => casting(hx, hy, hz)), foundryFreightMaterial());
  body.castShadow = true;
  body.receiveShadow = !hot;
  g.add(body);
  // The rig can cross the entire firing lane above the pilot. Keep the four
  // glowing clamp shoes (or a hot load's steel corners) as a footprint while the suspended ingot is cut.
  // The loose load always presents the full collider, even on the rope.
  g.setClampCutaway = cut => {
    if (body.visible === !cut) return false;
    body.visible = !cut;
    return true;
  };
  if (hot) {
    const clamps = new THREE.Mesh(getGeometry('foundry:billet-clamps:' + R, () => cornerClamps(hx, hy, hz)), foundryFreightMaterial());
    clamps.receiveShadow = true;
    g.add(clamps);
  } else g.add(new THREE.Mesh(getGeometry('foundry:billet-vents:' + R, () => clampShoes(hx, hy, hz)), heatMaterial()));
  g.userData.kind = 'prop';
  g.userData.roomToy = 'billet';
  return g;
}

export { foundryFreightMaterial };
