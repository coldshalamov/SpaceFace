// The cranes, blast louvres, arches, pipe runs, conveyors and doors that stand over the seven wreck holds.
// The same kits elsewhere (Ceres, Charon, Helios, the Nest) keep their own shop finish. Only a bar that
// belongs to a hold is drawn here, because these stand on torn hulls and have been left as long as those.
//
// Everything is built from rolled sections at one scale: girders with flanges and a web, lattice, spliced joints,
// worn on the Foundry's machine sheet like the walls underneath. A machine that reaches over the way through is a
// frame to look between and not a lid.
//
// A pilot has to tell the machine from the wall behind it at a glance. Its long members carry the yard's pale paint, the
// lattice inside them stays dark, and its own work lamps burn on it: on the rollers, the louvres, the hoist and the
// danger bars. What those lamps do not reach stays in the dark.
//
// A machine fills the same box as the kit it stands for. The solid, the motion and the sight lines are not read from here.
import * as THREE from 'three';
import { WRECK_VAULTS } from '../data/wreckVaults.js';
import { chance, glow, HOLDS, PART, steelWriter, TALL } from './wreckHoldKit.js';
import { lampSurface, machineSurface } from './holdSurface.js';

const KIT = {
  place_hab_gantry: gantry, place_rockint_baffle_wall: louvres, place_rockint_support_rib: arch,
  place_rockint_conduit_run: pipes, place_rockint_rail_run: conveyor, place_nest_baffle: door,
};
const SODIUM = new THREE.Color(0xffa64d), CYAN = new THREE.Color(0x53e9ff), SEAM = new THREE.Color(0xffc356);
const OCHRE = new THREE.Color(0xe0a22c), SOOT = new THREE.Color(0x14161a), ORE = new THREE.Color(0xa6aeb5);
const SIDES = [-1, 1];

/** The machine for one bar of a hold, or null for anything else. The caller owns its geometry. */
export function buildHoldMachine(data) {
  const build = data.vaultId && KIT[data.placeId];
  const vault = build && WRECK_VAULTS.find(v => v.id === data.vaultId);
  const order = Number(String(data.worldRecordId).split('/').pop());
  if (!vault?.bars[order]) return null;
  const { steel, lamps } = machineGeometry(vault, order, build);
  const root = new THREE.Group();
  root.name = 'SF_HoldMachine_' + vault.bars[order][0];
  const add = (name, geometry, material, solid) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = solid;
    mesh.receiveShadow = true;
    root.add(mesh);
  };
  // The door keeps the name that its solid slab is measured by.
  add(build === door ? 'nb_slab' : 'hold_steel', steel, machineSurface(vault.id), true);
  add('hold_lamps', lamps, lampSurface(), false);
  return root;
}

export function machineGeometry(vault, order, build = null) {
  const { crane, lamp } = HOLDS[vault.id], length = vault.bars[order][3];
  const w = steelWriter(crane, lamp, 0, .8);
  w.lamps.add(SODIUM).add(CYAN).add(SEAM);
  const burning = [];
  const kit = build ?? { gantry, wall: louvres, rib: arch, conduit: pipes, rail: conveyor, baffle: door }[vault.bars[order][0]];
  kit(length, order + 1, { ...w, ...sections(w, burning) });
  shine(w, burning);
  const only = list => {
    const geometry = new THREE.BufferGeometry(), slot = new Map(), index = list.map(i => {
      if (!slot.has(i)) slot.set(i, slot.size);
      return slot.get(i);
    }), rows = [...slot.keys()];
    for (const [name, from, size] of [['position', w.positions, 3], ['color', w.colors, 3], ['uv', w.uv, 2], ['uv1', w.railUv, 2]]) {
      if (list === w.filaments && size === 2) continue;
      const to = new Float32Array(rows.length * size);
      rows.forEach((row, i) => { for (let k = 0; k < size; k++) to[i * size + k] = from[row * size + k]; });
      geometry.setAttribute(name, new THREE.BufferAttribute(to, size));
    }
    geometry.setIndex(index);
    // Each face owns its vertices, so every rolled edge stays hard.
    geometry.computeVertexNormals();
    return geometry;
  };
  return { steel: only(w.plates), lamps: only(w.filaments) };
}

/**
 * What the machine's own work lamps do to it, kept in the light map that the walls read their rail from. Every face is lit
 * at its corners, by how far off a lamp is and how far the face is turned to it.
 */
function shine({ positions: p, railUv, plates }, burning) {
  const [column, dark] = glow(0, true), rows = glow(1, true)[1] - dark;
  for (let i = 0; i < plates.length; i += 3) {
    const a = plates[i] * 3, b = plates[i + 1] * 3, c = plates[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, size = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    for (let k = 0; k < 3; k++) {
      const row = plates[i + k], slot = row * 2;
      // A face that was given a light of its own keeps it.
      if (railUv[slot + 1] >= dark) continue;
      let sum = 0;
      for (const [x, y, z, reach, power] of burning) {
        const dx = x - p[row * 3], dy = y - p[row * 3 + 1], dz = z - p[row * 3 + 2], far = dx * dx + dy * dy + dz * dz;
        if (far > 16 * reach * reach) continue;
        const turned = (nx * dx + ny * dy + nz * dz) / (size * Math.sqrt(far) || 1);
        if (turned > -.15) sum += power * (.2 + .8 * Math.max(0, turned)) / (1 + far / (reach * reach));
      }
      railUv[slot] = column;
      // The ramp in the map is a square. It saves its finest steps for the dark end.
      railUv[slot + 1] = dark + rows * Math.sqrt(Math.min(1, sum));
    }
  }
}

const add = (p, n, k) => [p[0] + n[0] * k, p[1] + n[1] * k, p[2] + n[2] * k];
const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const back = a => [-a[0], -a[1], -a[2]];

/** Rolled sections, laid from one point to another: [along the bar, up, across it]. */
function sections({ quad, sheet, steel, enamel, bright, grime, rust, neutral, filaments }, burning) {
  /** Forward, up and sideways of a run. A post has the bar for its `up`. */
  function frame(p, q) {
    const d = unit([q[0] - p[0], q[1] - p[1], q[2] - p[2]]), up = Math.abs(d[1]) > .94 ? [1, 0, 0] : [0, 1, 0];
    const n = unit(add(up, d, -(up[0] * d[0] + up[1] * d[1] + up[2] * d[2])));
    return { d, n, s: cross(d, n), len: Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) };
  }
  /** One long face of a run. It looks along `N`, `off` from the middle, `half` to either side, and can be slid sideways. */
  function face(p, q, d, N, off, half, tint, k0, k1 = k0, part = null, slide = 0, light = null, crop = null) {
    const e = cross(d, N), A = add(add(p, N, off), e, slide), B = add(add(q, N, off), e, slide);
    quad(add(A, e, -half), add(A, e, half), add(B, e, half), add(B, e, -half), tint, k0, k1, part, light, crop);
  }
  /** A plain square bar: diagonals, ties and rails. `open` leaves its ends open, for where they run into something. */
  function joist(p, q, w, h, tint = steel, k = .9, open = true) {
    const { d, n, s } = frame(p, q), slim = h < 1.8 ? .4 : .7;
    face(p, q, d, n, h / 2, w / 2, tint, k * 1.1, k, PART.flange);
    face(p, q, d, back(n), h / 2, w / 2, tint, k * .8, k * .7, PART.flange);
    // The side of a slim bar is less than a pixel high from above. It stays darker than the top, so that only one edge shows.
    for (const N of [s, back(s)]) face(p, q, d, N, w / 2, h / 2, tint, k * slim, k * slim * .8, PART.flange);
    if (!open) for (const [at, D] of [[p, back(d)], [q, d]]) {
      const e = cross(n, D), c = (a, b) => add(add(at, e, a * w / 2), n, b * h / 2);
      quad(c(-1, -1), c(1, -1), c(1, 1), c(-1, 1), bright, .5, .9, PART.bare);
    }
  }
  /** A rolled girder: two flanges and a web, in lengths that are spliced together with bolted plates. */
  function girder(p, q, w, h, tint = enamel, k = .9, seed = 0, lengths = 27) {
    const { d, n, s, len } = frame(p, q), count = Math.max(1, Math.round(len / lengths)), t = Math.min(h * .3, Math.max(.9, h * .14));
    for (let i = 0; i < count; i++) {
      const a = mix(p, q, i / count), b = mix(p, q, (i + 1) / count), wear = chance(seed, i, 71), g = k * (.8 + .4 * wear), c = wear > .9 ? rust : tint;
      face(a, b, d, n, h / 2, w / 2, c, g * 1.5, g * 1.35, wear > .45 ? PART.flange : PART.rail);
      face(a, b, d, back(n), h / 2, w / 2, c, g * .9, g * .8, PART.flange);
      for (const N of [s, back(s)]) {
        const lip = cross(d, N)[0] * n[0] + cross(d, N)[1] * n[1] + cross(d, N)[2] * n[2];
        face(a, b, d, N, w / 2, t / 2, c, g * 1.3, g * 1.2, PART.bare, lip * (h - t) / 2);
        face(a, b, d, N, w * .12, h / 2 - t, c, g * .42, g * .34, PART.slim);
        face(a, b, d, N, w / 2, t / 2, c, g * .9, g * .8, PART.bare, -lip * (h - t) / 2);
        // The lower flange catches grit and light between the web and its edge.
        face(add(a, N, w * .31), add(b, N, w * .31), d, n, -h / 2 + t, w * .19, neutral, g * .5, g * .42, PART.flange);
      }
      if (i) {
        const u = add(a, d, -1.9), v = add(a, d, 1.9);
        face(u, v, d, n, h / 2 + .14, w * .47, bright, .85, .65, PART.strap);
        for (const N of [s, back(s)]) face(u, v, d, N, w * .12 + .16, h * .34, steel, .9, .7, PART.strap);
      }
    }
  }
  /** A square casing. `skin` is what its tall sides are made of, `top` what its lid is. */
  function box([u0, u1], [y0, y1], [v0, v1], tint = enamel, k = .9, top = PART.plate, skin = null, light = null) {
    const c = (u, y, v) => [u ? u1 : u0, y ? y1 : y0, v ? v1 : v0];
    quad(c(0, 1, 1), c(1, 1, 1), c(1, 1, 0), c(0, 1, 0), tint, k * 1.1, k, top);
    quad(c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1), steel, k * .4, k * .4, PART.plate);
    for (const [a, b] of [[[0, 1], [1, 1]], [[1, 1], [1, 0]], [[1, 0], [0, 0]], [[0, 0], [0, 1]]]) {
      quad(c(a[0], 0, a[1]), c(b[0], 0, b[1]), c(b[0], 1, b[1]), c(a[0], 1, a[1]), tint, k * .5, k * .85, skin, light);
    }
  }
  /** A tube with flat facets. A collar or a wheel is a short one with its ends shut. */
  function tube(p, q, r, tint = enamel, k = .9, sides = 8, part = PART.rail, light = null) {
    const { d, n, s } = frame(p, q), at = (o, a) => add(add(o, n, r * Math.cos(a)), s, r * Math.sin(a));
    for (let i = 0; i < sides; i++) {
      const a = (i - .5) * 2 * Math.PI / sides, b = (i + .5) * 2 * Math.PI / sides, g = k * (.72 + .28 * Math.cos((a + b) / 2));
      quad(at(p, a), at(p, b), at(q, b), at(q, a), tint, g, g * .92, part, light);
    }
  }
  function disc(o, N, r, tint = steel, k = 1, sides = 12, part = PART.hub, light = null) {
    const e = Math.abs(N[1]) > .9 ? [1, 0, 0] : [0, 1, 0], f = cross(N, e);
    sheet(Array.from({ length: sides }, (_, i) => {
      const a = i * 2 * Math.PI / sides, c = Math.cos(a), t = Math.sin(a);
      return [add(add(o, e, r * c), f, r * t), .5 + .5 * c, .5 + .5 * t, k, light ?? undefined];
    }), tint, part);
  }
  function wheel(o, N, r, w, tint = steel, k = 1, sides = 12) {
    const a = add(o, N, -w / 2), b = add(o, N, w / 2);
    tube(a, b, r, tint, k * .9, sides, PART.flange);
    disc(b, N, r, tint, k, sides);
    disc(a, back(N), r, tint, k, sides);
  }
  /** Danger bars on a strip of plate, with a light of their own. Corners as for any face. Worn short here and there. */
  function hazard(a, b, d, e, bars, seed = 0) {
    const N = unit(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - b[0], d[1] - b[1], d[2] - b[2]])), lit = glow(.42, true);
    const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), high = Math.hypot(d[0] - b[0], d[1] - b[1], d[2] - b[2]);
    // A bar is never narrower than can be told from its neighbour at play distance. It leans by half the height of the strip.
    const count = Math.max(2, Math.min(bars, Math.floor(long / 5))), w = .5 / count, lean = Math.min(w, .5 * high / long);
    quad(a, b, d, e, SOOT, .8, .8, PART.slim, glow(0, true));
    const at = (s, t) => add(mix(mix(a, b, s), mix(e, d, s), t), N, .14);
    for (let i = 0; i < count; i++) {
      const s = (i + .2) / count, keep = chance(seed, i, 72) > .2 ? 1 : .7;
      quad(at(s, 0), at(s + w, 0), at(Math.min(1, s + w + lean * keep), keep), at(Math.min(1, s + lean * keep), keep), OCHRE, 1.4, 1.6, PART.bare, lit);
    }
  }
  /** A tube light in a hood. The lens looks up, so it is seen from the chase view and from overhead alike. */
  function lamp([u, y, v], tint, long = 3.4, wide = 1.3) {
    box([u - long / 2 - .5, u + long / 2 + .5], [y - .9, y], [v - wide / 2 - .5, v + wide / 2 + .5], grime, .8, PART.bare, PART.bare);
    const c = (a, b) => [u + a * long / 2, y + .12, v + b * wide / 2];
    quad(c(-1, 1), c(1, 1), c(1, -1), c(-1, -1), tint, 1.5, 1.5);
    for (const e of SIDES) quad([u - e * long / 2, y - .6, v + e * (wide / 2 + .56)], [u + e * long / 2, y - .6, v + e * (wide / 2 + .56)],
      [u + e * long / 2, y - .1, v + e * (wide / 2 + .56)], [u - e * long / 2, y - .1, v + e * (wide / 2 + .56)], tint, 1.2, 1.2);
    if (tint === SODIUM) burning.push([u, y + 1.5, v, 5, .4]);
  }
  /**
   * A work lamp slung under something, shining down. The lens is seen from below and what it lights from everywhere.
   * `reach` is where its light has fallen to half.
   */
  function flood([u, y, v], reach = 16, power = .7, size = 1.5) {
    const c = (a, b, k, h) => [u + a * k, h, v + b * k], ring = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
    for (let i = 0; i < 4; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % 4]];
      quad(c(...a, size * 1.3, y - 1.8), c(...b, size * 1.3, y - 1.8), c(...b, size * .6, y), c(...a, size * .6, y), grime, .8, .6, PART.bare);
    }
    quad(c(-1, -1, size, y - 1.7), c(1, -1, size, y - 1.7), c(1, 1, size, y - 1.7), c(-1, 1, size, y - 1.7), SODIUM, 1.5);
    burning.push([u, y - 2, v, reach, power]);
  }
  /** A broken block of ore. Pale where it is fresh, with the seam it was dug for in one of its faces. */
  function lump([u, y, v], r, seed) {
    const ring = Array.from({ length: 5 }, (_, i) => {
      const a = (i + .5 * chance(seed, i, 78)) * Math.PI * .4 + 6 * chance(seed, 1, 73), q = r * (.75 + .4 * chance(seed, i, 74));
      return [u + q * Math.cos(a), y + r * (.45 + .3 * chance(seed, i, 75)), v + q * Math.sin(a)];
    }), peak = [u + r * .7 * (chance(seed, 2, 76) - .5), y + r * (1 + .35 * chance(seed, 3, 76)), v + r * .7 * (chance(seed, 4, 76) - .5)];
    const seam = Math.floor(chance(seed, 5, 76) * 9);
    for (let i = 0; i < 5; i++) {
      const a = ring[i], b = ring[(i + 1) % 5], g = 1.05 + .95 * chance(seed, i, 77);
      quad(b, a, peak, null, ORE, g * .8, g, PART.plate);
      quad([b[0] * .9 + u * .1, y - .3, b[2] * .9 + v * .1], [a[0] * .9 + u * .1, y - .3, a[2] * .9 + v * .1], a, b, ORE, .25, g * .6, PART.slim);
      if (i === seam) {
        const up = (p, t) => { const m = mix(p, peak, t); return [m[0], m[1] + .12, m[2]]; };
        quad(up(b, .22), up(a, .1), up(a, .5), up(b, .58), SEAM, .8, 1.1);
      }
    }
  }
  /** Blocks of it, piled where the belt stopped. The biggest lie in the middle. */
  function heap([u, y, v], long, wide, r, count, seed) {
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + 6 * chance(seed, 0, 79), q = Math.sqrt(i / count), size = r * (1.15 - .55 * q) * (.8 + .4 * chance(seed, i, 79));
      lump([u + long * q * Math.cos(a), y + (i < count * .3 ? r * .45 : 0), v + wide * q * Math.sin(a)], size, seed * 7 + i);
    }
  }
  return { face, joist, girder, box, tube, disc, wheel, hazard, lamp, flood, heap, filaments };
}

/** A portal crane: two lattice girders on braced legs, with a walkway, a cable tray, a cab and a hoist. */
function gantry(length, seed, { girder, joist, box, wheel, tube, hazard, lamp, flood, quad, steel, enamel, bright, grime, rust, neutral, strip }) {
  const r = length / 1.7, lane = .175 * r, top = 1.04 * r, low = .925 * r, leg = .7 * r, end = .79 * r;
  const n = Math.max(4, Math.min(11, Math.round(2 * end / 16))), at = i => -end + 2 * end * i / n;
  const chord = Math.max(2.2, .036 * r), web = Math.max(1.2, .016 * r);
  const broken = 1 + Math.floor(chance(seed, 1) * (n - 2));
  for (const s of SIDES) {
    girder([-end, top, s * lane], [end, top, s * lane], chord, chord, enamel, 1, seed * 3 + s);
    joist([-end, low, s * lane], [end, low, s * lane], chord * .8, chord * .8, enamel, 1);
    for (let i = 0; i <= n; i++) {
      const u = at(i);
      if (i && i < n) joist([u, low, s * lane], [u, top - chord / 2, s * lane], web, web, steel, .5);
      if (i === n) continue;
      // One diagonal has parted at its upper pin and hangs by the other.
      const [a, b] = i % 2 ? [low, top - chord * .4] : [top - chord * .4, low];
      if (i === broken && s > 0) joist([at(i + (i % 2 ? 0 : 1)), low, s * lane], [at(i + .45), low - .1 * r, s * lane + 1.5], web, web, rust, .9, false);
      else joist([u, a, s * lane], [at(i + 1), b, s * lane], web, web, chance(seed, i, s) > .8 ? rust : steel, .5);
    }
  }
  for (let i = 0; i <= n; i++) {
    const u = at(i);
    if (i !== broken) joist([u, top, -lane + chord / 2], [u, top, lane - chord / 2], web * 1.2, web * 1.2, steel, .7);
    // Slung under every third tie, so the lattice is lit from inside and the hull below it is not.
    if (i % 3 === 1 && i !== broken && i < n) flood([u, top - web, 0], .15 * r, .75, Math.max(1.5, .018 * r));
    if (i < n && i % 2 === 0 && i !== broken) joist([u, top - .4, -lane + chord / 2], [at(i + 1), top - .4, lane - chord / 2], web * .8, web * .8, steel, .5);
    if (i === n) continue;
    // Grating along one girder. The rest of it has gone over the side.
    if (chance(seed, i, 3) > .2) {
      const v0 = lane + chord / 2 + .3, v1 = v0 + .05 * r, a = u + .5, b = at(i + 1) - .5, y = top + chord * .3;
      quad([a, y, v1], [b, y, v1], [b, y, v0], [a, y, v0], neutral, 1, .8, PART.louvre);
      quad([a, y - .3, v0], [b, y - .3, v0], [b, y - .3, v1], [a, y - .3, v1], grime, .5, .5, PART.louvre);
      joist([a, y + 3.6, v1], [b, y + (chance(seed, i, 4) > .8 ? 1 : 3.6), v1], 1.1, 1.1, OCHRE, 1);
      joist([a, y, v1], [a, y + 3.6, v1], 1.1, 1.1, OCHRE, .8);
    }
    if (i % 2) lamp([at(i + .5), top + chord * .5 + .9, -lane], SODIUM);
  }
  // The power tray and the cable that looped along it.
  const tray = -lane - chord * .5 - 1.7;
  joist([-end, top - .6, tray], [end, top - .6, tray], 2.6, 1, steel, .5);
  joist([-end, top + .2, tray], [end * .35, top + .2, tray], 1, .9, grime, .8, false);
  for (let i = 0; i < n * 2; i++) {
    if (chance(seed, i, 5) < .25) continue;
    const a = at(i / 2), b = at((i + 1) / 2), sag = .05 * r * (.6 + chance(seed, i, 6));
    joist([a, top - 1, tray], [(a + b) / 2, top - sag, tray], 1, 1, grime, .4);
    joist([(a + b) / 2, top - sag, tray], [b, top - 1, tray], 1, 1, grime, .4);
  }
  for (const e of SIDES) {
    // End carriage with its danger bars and a buffer.
    const near = Math.min(e * end, e * .83 * r), far = Math.max(e * end, e * .83 * r), deep = lane + chord * .8;
    box([near, far], [low, top + chord * .5], [-deep, deep], enamel, .9, PART.slim, PART.slim);
    const x = e * .83 * r + e * .1, y0 = low + .02 * r, y1 = top + chord * .3;
    hazard([x, y0, e * deep], [x, y0, -e * deep], [x, y1, -e * deep], [x, y1, e * deep], 7, seed + e);
    for (const s of SIDES) tube([e * .83 * r, (low + top) / 2, s * lane], [e * .85 * r, (low + top) / 2, s * lane], .018 * r, steel, .9, 6, PART.bare);
    // Legs: two columns leaning together, tied and braced, on a wheeled truck.
    const foot = .2 * r, base = .11 * r, col = .045 * r, v = y => foot + (lane - foot) * (y - base) / (low - base);
    for (const s of SIDES) {
      girder([e * leg, base, s * foot], [e * leg, low, s * lane], col, col, enamel, .9, seed * 5 + e + s * 2);
      joist([e * leg, .66 * r, s * v(.66 * r)], [e * .44 * r, low, s * lane], web * 1.4, web * 1.4, steel, .6);
      wheel([e * leg, .045 * r, s * .145 * r], [1, 0, 0], .045 * r, .1 * r, steel, .9);
    }
    const levels = [base + .02 * r, .38 * r, .65 * r, low];
    for (let i = 0; i < 3; i++) {
      const a = levels[i], b = levels[i + 1];
      if (i) joist([e * leg, a, -v(a)], [e * leg, a, v(a)], web * 1.2, web * 1.2, steel, .7);
      joist([e * leg, a, -v(a)], [e * leg, b, v(b)], web, web, i === 1 ? rust : steel, .5);
      if (i !== 1 || chance(seed, e, 7) > .5) joist([e * leg + web, a, v(a)], [e * leg + web, b, -v(b)], web, web, steel, .5);
    }
    box([e * leg - .05 * r, e * leg + .05 * r], [.03 * r, base], [-.235 * r, .235 * r], rust, .95, PART.strap, PART.strap);
    for (const s of SIDES) {
      const z = s * (.235 * r + .1), a = e * leg - s * .05 * r, b = e * leg + s * .05 * r;
      hazard([a, .035 * r, z], [b, .035 * r, z], [b, .105 * r, z], [a, .105 * r, z], 4, seed + s);
    }
    // A flood lamp in the crook of the leg lights the truck below it.
    lamp([e * (leg - .06 * r), base + 1.2, 0], SODIUM, 3, 2);
    flood([e * leg, .38 * r - web, 0], .16 * r, .8);
    quad([e * leg - .045 * r, base + .15, .07 * r], [e * leg + .045 * r, base + .15, .07 * r], [e * leg + .045 * r, base + .15, -.07 * r], [e * leg - .045 * r, base + .15, -.07 * r], steel, .9, .9, PART.strap, glow(.45, true));
  }
  // The driver's cab, under the girder at one end. Somebody left the panel on.
  const side = chance(seed, 2) > .5 ? 1 : -1, c = side * .55 * r, cab = .055 * r;
  box([c - cab, c + cab], [low - .1 * r, low], [-lane - cab * .6, -lane + cab], enamel, .9, PART.plate, TALL.panel);
  for (const [a, b] of [[.15, .85]]) {
    const z = -lane - cab * .6 - .12, y0 = low - .055 * r, y1 = low - .02 * r, u = t => c + cab * (1 - 2 * t);
    quad([u(a), y0, z], [u(b), y0, z], [u(b), y1, z], [u(a), y1, z], strip, .5, 1.1);
  }
  // The hoist: a truck on the two girders, its drum, two falls of rope and a hook block.
  const h = (chance(seed, 8) - .5) * .7 * r, half = .085 * r, y = top + chord * .5;
  for (const s of SIDES) {
    box([h - half, h + half], [y, y + .035 * r], [s * lane - chord * .55, s * lane + chord * .55], enamel, 1, PART.strap, PART.strap);
    joist([h + s * half * .8, y + .01 * r, -lane], [h + s * half * .8, y + .01 * r, lane], chord * .8, chord * .8, steel, .9);
  }
  tube([h, y + .035 * r, -lane * .72], [h, y + .035 * r, lane * .4], .036 * r, neutral, .9, 8, PART.louvre);
  wheel([h, y + .035 * r, lane * .5], [0, 0, 1], .055 * r, .03 * r, steel, 1);
  box([h - half * .75, h + half * .5], [y, y + .05 * r], [lane * .58, lane * .95], neutral, .6, PART.louvre, TALL.ochre);
  const hook = .5 * r;
  for (const s of SIDES) joist([h + s * .02 * r, y, 0], [h + s * .012 * r, hook + .05 * r, 0], .8, .8, grime, .9);
  wheel([h, hook + .03 * r, 0], [0, 0, 1], .042 * r, .035 * r, enamel, 1.3, 10);
  // The hoist lights its own hook.
  flood([h + half * .5, y - chord, -lane * .4], .3 * r, .9, Math.max(1.5, .018 * r));
  for (const [a, b] of [[[0, .0], [0, -.05]], [[0, -.05], [.03, -.085]], [[.03, -.085], [.062, -.06]], [[.062, -.06], [.06, -.03]]]) {
    joist([h + a[0] * r, hook + a[1] * r, 0], [h + b[0] * r, hook + b[1] * r, 0], .022 * r, .022 * r, OCHRE, 1.2, false);
  }
}

/** A blast wall: posts on spread feet, and louvres hung between them a bay at a time. */
function louvres(length, seed, { girder, joist, box, hazard, lamp, flood, quad, steel, enamel, bright, grime, rust, neutral }) {
  const r = length / 2.3, half = length / 2, n = Math.max(3, Math.round(length / 25)), high = .98 * r;
  const at = i => (-half + 2.6) + (length - 5.2) * i / n;
  for (let i = 0; i <= n; i++) {
    const u = at(i), last = !i || i === n, w = last ? 5.2 : 3.4, post = last ? enamel : steel;
    girder([u, .04 * r, 0], [u, high, 0], last ? 5.6 : 4, w, post, .9, seed * 7 + i, 30);
    box([u - w / 2, u + w / 2], [0, .045 * r], [-.25 * r, .33 * r], last ? rust : steel, .9, PART.strap, PART.flange);
    joist([u, .5 * r, 1], [u, .05 * r, .3 * r], 2, 2, last ? enamel : steel, .85);
    if (last) {
      const e = i ? 1 : -1, x = e * half;
      hazard([x, .06 * r, e * .07 * r], [x, .06 * r, -e * .07 * r], [x, .34 * r, -e * .07 * r], [x, .34 * r, e * .07 * r], 5, seed + e);
      joist([x - e * .3, .06 * r, 0], [x - e * .3, .36 * r, 0], .15 * r, .6, steel, .8);
    }
    if (i % 2 === 1) lamp([u, 1.03 * r + 4, .1 * r], SODIUM, 4, 1.5);
    // Under the head beam, on one face and then the other, down over the ends of the louvres.
    if (!last) for (const s of i % 2 ? [1] : [-1]) flood([u, .97 * r, s * .11 * r], Math.min(22, .24 * r), .5, 1.8);
  }
  // The head beam, a ledge in front of it and the cable that fed the lamps.
  girder([-half, 1.02 * r, 0], [half, 1.02 * r, 0], 4.6, 4.8, enamel, 1, seed * 11, 25);
  joist([-half + 3, 1.02 * r + 2.8, -1.1], [half * .2, 1.02 * r + 2.8, -1.1], .9, .8, grime, .8, false);
  for (let i = 0; i < n; i++) {
    const a = at(i) + 2.4, b = at(i + 1) - 2.4;
    if (chance(seed, i, 10) > .3) {
      quad([a, 1.02 * r, .14 * r], [b, 1.02 * r, .14 * r], [b, 1.02 * r, 2.6], [a, 1.02 * r, 2.6], neutral, 1, .8, PART.louvre);
      joist([a, 1.02 * r - .5, .14 * r], [b, 1.02 * r - .5, .14 * r], .8, 1.2, steel, .9);
    }
    // A work light left behind one bay shines up through its louvres.
    const lit = Math.floor(chance(seed, 9) * n) === i, tone = chance(seed, i, 11);
    for (let k = 0; k < 5; k++) {
      const lot = chance(seed * 5 + k, i, 12), y = (.15 + .185 * k) * r, d = .052 * r;
      if (lot < .1) continue;
      // Some hang from one pin.
      const drop = k && lot > .88 ? .11 * r : 0, lean = drop ? 2 : 0;
      const A = [a, y - d, -.04 * r], B = [b, y - d - drop, -.04 * r + lean], D = [b, y + d - drop, .04 * r + lean], E = [a, y + d, .04 * r];
      const tint = lot > .84 && lot < .9 ? rust : tone > .8 ? enamel : steel, g = .7 + .3 * chance(seed + k, i, 13), crop = lot * 9 % 1 > .5 ? [0, .5] : [.5, 1];
      quad(B, A, E, D, tint, g * .6, g * .9, PART.plate, lit && k < 3 ? glow(.5 - .13 * k, true) : null, crop);
      quad(A, B, D, E, tint, g * .4, g * .8, PART.plate, null, crop);
      // The folded lip along the top edge.
      quad(add(E, [0, -1, 0], 2), add(D, [0, -1, 0], 2), D, E, enamel, .7, .9, PART.bare);
      quad(E, D, add(D, [0, 0, -1], 1.6), add(E, [0, 0, -1], 1.6), enamel, 1.05, 1, PART.bare);
    }
  }
}

/** Shoring: two curved ribs side by side, tied together, with a winch at the crown. */
function arch(length, seed, { girder, joist, box, wheel, tube, hazard, lamp, flood, quad, steel, enamel, bright, grime, rust, neutral }) {
  const r = length / 2.35, gap = .19 * r, w = Math.max(2.4, .05 * r), h = Math.max(3, .065 * r), tie = Math.max(1.3, .022 * r);
  const run = [[-1.02, .06], [-1.02, .5], [-.95, .88], [-.7, 1.15], [-.36, 1.3], [0, 1.34], [.36, 1.3], [.7, 1.15], [.95, .88], [1.02, .5], [1.02, .06]].map(([u, y]) => [u * r, y * r]);
  const on = (i, v) => [run[i][0], run[i][1], v];
  for (let i = 1; i < run.length; i++) for (const s of SIDES) {
    girder(on(i - 1, s * gap), on(i, s * gap), w, h, enamel, .95, seed * 9 + i * 2 + s, 40);
    // A bolted gusset over every knuckle.
    if (i < run.length - 1) {
      const u = unit([run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1], 0]), v = unit([run[i + 1][0] - run[i][0], run[i + 1][1] - run[i][1], 0]);
      const t = unit(add(u, v, 1)), c = on(i, s * gap), up = [-t[1], t[0], 0], lift = h / 2 + .5;
      const p = add(add(c, t, -3), up, lift), q = add(add(c, t, 3), up, lift);
      quad([p[0], p[1], p[2] + w * .5], [q[0], q[1], q[2] + w * .5], [q[0], q[1], q[2] - w * .5], [p[0], p[1], p[2] - w * .5], bright, .9, .7, PART.strap);
      const z = s * (gap + w / 2 + .1), k = h * .62;
      const f = (a, b) => { const e = add(add(c, t, a), up, b); return [e[0], e[1], z]; };
      quad(f(-3.4 * s, -k), f(3.4 * s, -k), f(3.4 * s, k), f(-3.4 * s, k), steel, .7, .9, PART.strap);
    }
  }
  const lost = 2 + Math.floor(chance(seed, 20) * 2);
  for (let i = 1; i < run.length; i++) {
    joist(on(i, -gap + w / 2), on(i, gap - w / 2), tie * 1.2, tie * 1.2, steel, .7);
    if (i === 3 || i === 5 || i === 7) flood(add(on(i, 0), [0, -1, 0], tie * .6), .22 * r, .8, 1.8);
    const mid = mix(on(i - 1, 0), on(i, 0), .5);
    if (i !== lost) joist([mid[0], mid[1], -gap + w / 2], [mid[0], mid[1], gap - w / 2], tie, tie, steel, .5);
    else joist([mid[0], mid[1], -gap + w / 2], [mid[0] + 3, mid[1] - .2 * r, -gap * .5], tie, tie, rust, .9, false);
    joist(on(i - 1, -gap * (i % 2 ? 1 : -1)), on(i, gap * (i % 2 ? 1 : -1)), tie * .8, tie * .8, i % 4 ? steel : rust, .5);
  }
  for (const e of SIDES) {
    // The foot, its danger bars, and a switch box on the inner side of one leg.
    box([e > 0 ? .9 * r : -length / 2, e > 0 ? length / 2 : -.9 * r], [0, .06 * r], [-.34 * r, .34 * r], rust, .95, PART.strap, PART.strap);
    const x = e * (length / 2 + .05);
    hazard([x, .005 * r, e * .3 * r], [x, .005 * r, -e * .3 * r], [x, .055 * r, -e * .3 * r], [x, .055 * r, e * .3 * r], 9, seed + e);
    for (const s of SIDES) box([e * 1.02 * r - .06 * r, e * 1.02 * r + .06 * r], [.06 * r, .13 * r], [s * gap - .06 * r, s * gap + .06 * r], steel, .9, PART.strap, PART.strap);
  }
  const e = chance(seed, 21) > .5 ? 1 : -1, x = e * .97 * r;
  box([x - .03 * r, x + .03 * r], [.24 * r, .46 * r], [-.08 * r, .08 * r], enamel, .9, PART.plate, TALL.panel, null);
  // The winch. Its rope runs down to nothing.
  const y = 1.34 * r - h * .1;
  tube([0, y, -gap * .55], [0, y, gap * .55], .05 * r, neutral, .95, 8, PART.louvre);
  for (const s of SIDES) wheel([0, y, s * gap * .6], [0, 0, 1], .075 * r, .025 * r, s > 0 ? OCHRE : steel, .9, 14);
  joist([.05 * r, y, 0], [.05 * r, .95 * r, 2], .8, .8, grime, .8, false);
  for (const i of [3, 5, 7]) lamp([run[i][0], run[i][1] + h / 2 + 1.1, gap], SODIUM, 4, 1.4);
}

/** Three mains on trestles. One has lost a length. */
function pipes(length, seed, { joist, box, wheel, tube, disc, lamp, flood, steel, enamel, bright, grime, rust, neutral }) {
  const r = length / 2.6, half = length / 2, bore = .066 * r, n = Math.max(2, Math.round(length / 24));
  const mains = [[.5, -.16, steel, .7], [.67, 0, enamel, 1.5], [.84, .16, rust, 1.1]], gone = 1 + Math.floor(chance(seed, 30) * (n - 2));
  for (const [m, [y, v, tint, k]] of mains.entries()) {
    const at = (t, dy = 0) => [-half + length * t, y * r + dy, v * r];
    for (let i = 0; i < n; i++) {
      if (m === 2 && i === gone && n > 2) continue;
      // The ends beside the gap have sprung.
      const a = m === 2 && i === gone + 1 ? at(i / n, -.05 * r) : at(i / n), b = m === 2 && i === gone - 1 ? at((i + 1) / n, .05 * r) : at((i + 1) / n);
      const g = k * (.85 + .3 * chance(seed + m, i, 31));
      tube(a, b, bore, chance(seed + m, i, 32) > .8 ? neutral : tint, g, 8, i % 3 ? PART.slim : PART.rail);
      const d = unit([b[0] - a[0], b[1] - a[1], 0]);
      if (i) tube(add(a, d, -1.1), add(a, d, 1.1), bore * 1.3, bright, .75, 8, PART.strap);
      if (m === 2 && (i === gone - 1 || i === gone + 1)) {
        const [o, N] = i < gone ? [b, d] : [a, back(d)];
        disc(add(o, N, .02), N, bore, grime, .3, 8, PART.bare);
      }
    }
    for (const e of SIDES) wheel([e * (half - 1), y * r, v * r], [1, 0, 0], bore * 1.35, 2, steel, .9, 8);
  }
  const posts = Math.max(2, Math.round(length / 36));
  for (let i = 0; i <= posts; i++) {
    const u = -half * .86 + length * .86 * i / posts, splay = .21 * r, head = .95 * r;
    for (const s of SIDES) {
      joist([u, .03 * r, s * splay], [u, head, s * .14 * r], 2.4, 2.4, enamel, 1.1);
      box([u - .07 * r, u + .07 * r], [0, .035 * r], [s * splay - .035 * r, s * splay + .035 * r], rust, .9, PART.strap, PART.flange);
    }
    // A saddle under every main, and a brace across the lower half.
    for (const [y, v] of mains) joist([u, y * r - bore - .8, -.17 * r], [u, y * r - bore - .8, Math.max(.16, v) * r], 1.8, 1.5, steel, .85);
    joist([u, .06 * r, -splay], [u, .42 * r, splay * .85], 1.5, 1.5, steel, .5);
    joist([u, head, -.14 * r], [u, head, .14 * r], 2.4, 2, steel, .95);
    if (i % 2 === 0) lamp([u, head + 2.1, 0], CYAN, 3, 1.3);
    // Over the mains from the side where they are open to the sky.
    else flood([u, head - .6, -.17 * r], .2 * r, .8);
  }
  // The cable tray over the bundle, and the boxes it feeds.
  joist([-half * .86, .95 * r + 1.4, -.1 * r], [half * .86, .95 * r + 1.4, -.1 * r], 3, .8, steel, .9);
  for (const k of [0, 1]) joist([-half * .86, .95 * r + 2.1, -.1 * r - .7 + k * 1.4], [half * (.3 + .5 * k), .95 * r + 2.1, -.1 * r - .7 + k * 1.4], .8, .7, k ? grime : rust, .7, false);
  for (const s of SIDES) box([s * .55 * r - .11 * r, s * .55 * r + .11 * r], [.56 * r, .8 * r], [-.2 * r, -.06 * r], enamel, .9, PART.louvre, TALL.panel);
  // A hand valve on the top main.
  const u = .62 * r, y = .84 * r + bore;
  tube([u, y - 1, .16 * r], [u, y + .07 * r, .16 * r], .02 * r, steel, .9, 6, PART.bare);
  wheel([u, y + .08 * r, .16 * r], [0, 1, 0], .085 * r, 1.2, OCHRE, .8, 10);
}

/** An ore conveyor across the way through. The belt has gone from the middle, so a hull underneath is seen between the rollers. */
function conveyor(length, seed, { girder, joist, box, wheel, tube, hazard, lamp, flood, heap, quad, steel, enamel, bright, grime, rust, neutral }) {
  const r = length / 2.72, half = length / 2, head = .17 * r, lane = .24 * r, top = .245 * r, low = .035 * r;
  const end = half - head, n = Math.max(4, Math.round(2 * end / 15)), at = i => -end + 2 * end * i / n;
  const chord = Math.max(1.6, .045 * r), web = Math.max(.9, .02 * r);
  for (const s of SIDES) {
    girder([-end, top, s * lane], [end, top, s * lane], chord, chord, enamel, 1, seed * 13 + s);
    joist([-end, low, s * lane], [end, low, s * lane], chord * .9, chord * .8, enamel, 1);
    for (let i = 0; i < n; i++) {
      const [a, b] = i % 2 ? [low, top - chord * .4] : [top - chord * .4, low];
      joist([at(i), a, s * lane], [at(i + 1), b, s * lane], web, web, chance(seed, i, 40 + s) > .82 ? rust : steel, .5);
      if (i) joist([at(i), low, s * lane], [at(i), top - chord / 2, s * lane], web, web, steel, .5);
    }
  }
  for (let i = 1; i < n; i += 2) joist([at(i), low, -lane], [at(i), low, lane], web * 1.2, web * 1.2, steel, .7);
  // Under the near girder, in over the rollers and down the lattice: what a hull goes beneath has its lamps in sight.
  for (let i = 1; i < n; i += 3) flood([at(i), top - chord * .6, -lane + chord], .2 * r, .7);
  // Rollers. A few have dropped out of their brackets at one end or altogether.
  const roller = Math.max(.9, .024 * r), rows = n * 2, y = top + chord * .1;
  for (let i = 1; i < rows; i++) {
    const lot = chance(seed, i, 41);
    if (lot < .16) continue;
    const u = at(i / 2), dip = lot > .9 ? .14 * r : 0;
    tube([u, y, -lane + chord * .5], [u + dip * .5, y - dip, lane - chord * .5], roller, lot > .7 ? rust : bright, 1.2, 6, PART.flange);
  }
  // What is left of the belt, one rag at each end, and the ore that was on it.
  for (const e of SIDES) {
    const long = 2 * end * (e > 0 ? .2 : .13) * (.8 + .5 * chance(seed, e, 42)), cuts = 4, w = lane - chord * .7;
    const tip = Array.from({ length: cuts + 1 }, (_, j) => long * (.72 + .4 * chance(seed + e, j, 43)));
    for (let j = 0; j < cuts; j++) {
      const v0 = -w + 2 * w * j / cuts, v1 = -w + 2 * w * (j + 1) / cuts, u = t => e * (end - t), h = y + roller + .2;
      const c = [[u(0), h, v1], [u(tip[j + 1]), h - .1, v1], [u(tip[j]), h - .1, v0], [u(0), h, v0]];
      if (e > 0) c.reverse();
      quad(...c, SOOT, 1.5, 1.7, PART.slim);
      quad(c[3], c[2], c[1], c[0], SOOT, .8, .8, PART.slim);
    }
    heap([e * (end - long * .42), y + roller + .1, 0], long * .36, w * .62, .07 * r, 9, seed * 3 + e);
    // A lamp on a bent arm still shines on it.
    const mast = e * (end - long * .5), over = .33 * r;
    joist([mast, top, -lane], [mast, over, -lane], 1.3, 1.3, enamel, 1);
    joist([mast, over, -lane - .6], [mast, over, -lane * .55], 1.3, 1.3, enamel, 1);
    flood([mast, over - .6, -lane * .55], .17 * r, .9, 1.4);
    // The head: a pulley in a guarded housing, with its motor on the outside.
    const a = Math.min(e * end, e * half), b = Math.max(e * end, e * half);
    for (const s of SIDES) box([a, b], [0, .3 * r], [s * .29 * r - .035 * r, s * .29 * r + .035 * r], enamel, .95, PART.strap, PART.slim);
    tube([e * (half - head * .5), .17 * r, -.25 * r], [e * (half - head * .5), .17 * r, .25 * r], .1 * r, neutral, .9, 10, PART.louvre);
    for (const s of SIDES) wheel([e * (half - head * .5), .17 * r, s * .33 * r], [0, 0, 1], .065 * r, .025 * r, steel, 1, 10);
    const x = e * (half + .05);
    hazard([e * half, .31 * r, e * .25 * r], [e * half, .31 * r, -e * .25 * r], [e * (half - .05 * r), .31 * r, -e * .25 * r], [e * (half - .05 * r), .31 * r, e * .25 * r], 8, seed + e);
    joist([x - e * .9, .27 * r, -.25 * r], [x - e * .9, .27 * r, .25 * r], 1.8, .06 * r, steel, .9);
  }
  // A clearance board at mid span, on both faces: what hangs over the way through, and how low. It has a lamp of its own.
  const wide = Math.min(26, .3 * length), deep = Math.max(3.2, .07 * r), z0 = lane + chord * .62, y0 = low - chord * .4;
  for (const s of SIDES) {
    hazard([-s * wide / 2, y0, s * z0], [s * wide / 2, y0, s * z0], [s * wide / 2, y0 + deep, s * z0], [-s * wide / 2, y0 + deep, s * z0], 5, seed + s);
    joist([-wide / 2, y0 + deep + .5, s * (z0 - .2)], [wide / 2, y0 + deep + .5, s * (z0 - .2)], 1.4, 1.2, enamel, 1.2);
    for (const u of [-.32, .32]) flood([u * wide * 2, low - chord * .5, s * lane], .14 * r, .7, 1.4);
  }
  // The same blue marks as on every beam with a way under it.
  for (let i = 0; i < n; i += 2) for (const s of SIDES) if (s > 0 || i % 4 === 0) lamp([at(i + .5), top + chord / 2 + .9, s * lane], CYAN, 3, 1.1);
}

/** An armoured door lying between its ribs, with the lock wheel in the middle. Two of its plates have been cut out. */
function door(length, seed, { girder, joist, box, wheel, tube, disc, hazard, lamp, quad, steel, enamel, bright, grime, rust, neutral }) {
  const half = length / 2, r = length / 2.7, deep = .53 * r, top = .3 * r, rim = .075 * r, cols = 6;
  // Skirt: the thickness of the door, in panels.
  for (const s of SIDES) for (let i = 0; i < cols; i++) {
    const a = -half + length * i / cols, b = a + length / cols, z = s * deep, [p, q] = s > 0 ? [a, b] : [b, a];
    quad([p, 0, z], [q, 0, z], [q, top, z], [p, top, z], i % 3 === 1 ? steel : enamel, .4, .85, chance(seed, i, 50 + s) > .6 ? PART.louvre : PART.slim);
  }
  for (const e of SIDES) quad([e * half, 0, e * deep], [e * half, 0, -e * deep], [e * half, top, -e * deep], [e * half, top, e * deep], steel, .4, .8, PART.slim);
  quad([-half, 0, -deep], [half, 0, -deep], [half, 0, deep], [-half, 0, deep], steel, .4, .4, PART.plate);
  // The frame round it and the ribs across.
  for (const s of SIDES) girder([-half, top + rim / 2, s * (deep - rim / 2)], [half, top + rim / 2, s * (deep - rim / 2)], rim, rim, enamel, 1, seed * 17 + s);
  const ribs = [-half + rim / 2, -half * .62, -half * .33, half * .33, half * .62, half - rim / 2];
  for (const [i, u] of ribs.entries()) girder([u, top + rim / 2, -deep + rim], [u, top + rim / 2, deep - rim], rim * (i % 5 ? .8 : 1), rim, i % 5 ? steel : enamel, .95, seed * 19 + i);
  const cut = new Set([Math.floor(chance(seed, 51) * 2) * 2 + 1, 4 + Math.floor(chance(seed, 52) * 2) * 4]);
  for (const [i, [a, b]] of [[ribs[0], ribs[1]], [ribs[1], ribs[2]], [ribs[2], ribs[3]], [ribs[3], ribs[4]], [ribs[4], ribs[5]]].entries()) {
    for (const s of SIDES) {
      const u0 = a + rim * .45, u1 = b - rim * .45, v0 = s < 0 ? -deep + rim : .5, v1 = s < 0 ? -.5 : deep - rim, id = i * 2 + (s > 0 ? 1 : 0);
      const lot = chance(seed, id, 53), flat = (y, tint, k, part, light = null, crop = null) =>
        quad([u0, y, v1], [u1, y, v1], [u1, y, v0], [u0, y, v0], tint, k, k * .85, part, light, crop);
      if (i !== 2 && cut.has(id)) {
        // Cut out. Bare frames over the works below, with a lamp still burning there.
        flat(top * .3, steel, .9, PART.louvre, glow(.4, true));
        for (const t of [.33, .66]) joist([u0 + (u1 - u0) * t, top - 1, v0], [u0 + (u1 - u0) * t, top - 1, v1], 1.8, 3, steel, .95);
        quad([u0, top * .3, v0], [u1, top * .3, v0], [u1, top, v0], [u0, top, v0], grime, .8, .6, PART.slim, glow(.25, true));
        quad([u0 + 4, top * .3 + .3, v1 - 2], [u0 + 12, top * .3 + .3, v1 - 2], [u0 + 12, top * .3 + .3, v1 - 3.2], [u0 + 4, top * .3 + .3, v1 - 3.2], SODIUM, 1.1);
      } else flat(top + .4 + lot, lot > .85 ? rust : lot > .35 ? enamel : steel, .55 + .3 * lot, lot > .7 && i !== 2 ? PART.louvre : PART.plate, null, lot > .7 ? null : lot * 9 % 1 > .5 ? [0, .5] : [.5, 1]);
    }
  }
  // The lock: a toothed wheel on a turned seat, and four bars that it throws.
  const y = top + .6, lock = .24 * r;
  tube([0, y, 0], [0, y + .06 * r, 0], lock * 1.22, steel, .9, 16, PART.flange);
  disc([0, y + .06 * r, 0], [0, 1, 0], lock * 1.22, grime, .9, 16, PART.bare);
  wheel([0, y + .09 * r, 0], [0, 1, 0], lock, .07 * r, steel, 1.05, 16);
  for (let i = 0; i < 12; i++) {
    const a = (i + .2) * Math.PI / 6, c = Math.cos(a), t = Math.sin(a);
    if (i === seed % 12) continue;
    joist([lock * .97 * c, y + .09 * r, lock * .97 * t], [lock * 1.14 * c, y + .09 * r, lock * 1.14 * t], .07 * r, .055 * r, i % 5 ? neutral : rust, 1, false);
  }
  lamp([0, y + .135 * r, 0], CYAN, .09 * r, .09 * r);
  for (const e of SIDES) {
    joist([e * lock * 1.25, y + 1.4, 0], [e * (half - rim), y + 1.4, 0], .05 * r, .045 * r, bright, 1.3);
    for (const u of [.42, .8]) box([e * u * half - 2, e * u * half + 2], [y, y + .06 * r], [-.05 * r, .05 * r], steel, .95, PART.strap, PART.strap);
    joist([0, y + 1.4, e * lock * 1.25], [0, y + 1.4, e * (deep - rim)], .05 * r, .045 * r, bright, 1.3);
    // Danger bars at the two closing edges only.
    const a = e * (half - .02), b = e * (half - rim * .95), v = top + rim + .15;
    hazard([a, v, e * (deep - rim)], [a, v, -e * (deep - rim)], [b, v, -e * (deep - rim)], [b, v, e * (deep - rim)], 9, seed + e);
    for (const s of SIDES) {
      box([e * (half - .1 * r) - .085 * r, e * (half - .1 * r) + .085 * r], [top + rim, top + rim + .05 * r], [s * (deep - .1 * r) - .085 * r, s * (deep - .1 * r) + .085 * r], neutral, .55, TALL.ochre, PART.strap);
    }
  }
  for (const s of SIDES) for (const u of [-.72, -.47, -.18, .18, .47, .72]) lamp([u * half, top + rim + 1, s * (deep - rim / 2)], s < 0 ? SODIUM : CYAN, 4, 1.4);
}
