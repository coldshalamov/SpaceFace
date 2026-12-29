// The Foundry's floor is laid out here: plates of many sizes in uneven bays, and between the bays open channels you see
// DOWN into. A channel is four corners of the sub-floor sheet, so all of it is one draw: the sheet's shader follows the
// eye through the grating to slag running, gear trains turning, billets riding a roller bed and pipes in their tray.
// Pure plan and shader text; foundrySet.js mounts it and foundryLightBake.js bakes the glow it throws on the plates.
import { hash32 } from '../../core/rng.js';
import {
  FOUNDRY_FLOOR_TOP_Y, FOUNDRY_FREIGHT_LANE_Z, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z, FOUNDRY_HALL_START,
  FOUNDRY_PARTITION_X, planFoundryHall,
} from '../../data/foundryHall.js';

const HX = FOUNDRY_HALL_HALF_X;
const HZ = FOUNDRY_HALL_HALF_Z;
// The fight camera shows about 390 x 240 WU of deck. No bay is much larger, so every view holds a channel or its light.
const BAY_MAX_X = 440;
const BAY_MAX_Z = 320;
const FREIGHT_HALF = 44;

/** What runs under the floor. `half` is the channel's half width, curb included. */
export const FOUNDRY_CHANNEL = Object.freeze({
  slag: Object.freeze({ id: 1, half: 32 }),
  gears: Object.freeze({ id: 2, half: 34 }),
  pipes: Object.freeze({ id: 3, half: 17 }),
  billets: Object.freeze({ id: 4, half: 27 }),
});

const unit = (...key) => (hash32('foundry-floor', ...key) % 4096) / 4096;

function footprints(hall) {
  return hall.solids.map(piece => {
    if (piece.hallPiece === 'obstacle' || piece.hallPiece === 'gatehouse') return [piece.local.x, piece.local.z, piece.halfX, piece.halfZ];
    return Math.abs(piece.normal.z) > 0.5 ? [piece.local.x, piece.local.z, piece.halfWidth, piece.halfDepth]
      : [piece.local.x, piece.local.z, piece.halfDepth, piece.halfWidth];
  });
}

function planFloor(hall) {
  const channels = [];
  const bays = [];
  const solids = footprints(hall);
  const covered = (pieces, x0, x1, z0, z1) => pieces.reduce((sum, [x, z, hx, hz]) =>
    sum + Math.max(0, Math.min(x1, x + hx) - Math.max(x0, x - hx)) * Math.max(0, Math.min(z1, z + hz) - Math.max(z0, z - hz)), 0);
  // Cut a room across its long way until every bay fits a view. Long cuts carry the big works, short ones the services.
  function cut(x0, x1, z0, z1, at = null, pieces = solids) {
    const w = x1 - x0;
    const h = z1 - z0;
    if (w <= BAY_MAX_X && h <= BAY_MAX_Z) { bays.push({ x0, x1, z0, z1 }); return; }
    // A machine outside this bay cannot cover a cut in either child.
    const local = pieces.filter(([x, z, hx, hz]) => x + hx > x0 && x - hx < x1 && z + hz > z0 && z - hz < z1);
    const alongX = h / BAY_MAX_Z >= w / BAY_MAX_X;
    const length = alongX ? w : h;
    const pick = unit(x0, z0, x1, z1);
    const kind = at?.kind ?? (length > 900 ? (pick < 0.6 ? 'slag' : 'billets') : length > 420 ? (pick < 0.34 ? 'gears' : pick < 0.62 ? 'billets' : pick < 0.78 ? 'slag' : 'pipes')
      : pick < 0.42 ? 'pipes' : pick < 0.62 ? 'gears' : 'seam');
    const half = FOUNDRY_CHANNEL[kind]?.half ?? 0;
    // Uneven bays, and the works run where the fewest machines stand on them.
    let best = at?.line ?? 0;
    if (!at) {
      let least = Infinity;
      for (let i = 0; i < 9; i++) {
        const t = 0.32 + 0.045 * ((i * 4 + Math.floor(pick * 9)) % 9);
        const line = Math.round(((alongX ? z0 : x0) + (alongX ? h : w) * t) / 5) * 5;
        const over = alongX ? covered(local, x0, x1, line - half - 4, line + half + 4)
          : covered(local, line - half - 4, line + half + 4, z0, z1);
        if (over < least) { least = over; best = line; }
        if (least === 0) break;
      }
    }
    if (half) channels.push({ kind, x: alongX ? (x0 + x1) / 2 : best, z: alongX ? best : (z0 + z1) / 2,
      halfX: alongX ? w / 2 : half, halfZ: alongX ? half : h / 2, alongX, phase: pick });
    const gap = half || 1.5;
    if (alongX) { cut(x0, x1, z0, best - gap, null, local); cut(x0, x1, best + gap, z1, null, local); }
    else { cut(x0, best - gap, z0, z1, null, local); cut(best + gap, x1, z0, z1, null, local); }
  }
  const freight = [FOUNDRY_FREIGHT_LANE_Z - FREIGHT_HALF, FOUNDRY_FREIGHT_LANE_Z + FREIGHT_HALF];
  for (const [x0, x1] of [[-HX, -FOUNDRY_PARTITION_X], [-FOUNDRY_PARTITION_X, FOUNDRY_PARTITION_X], [FOUNDRY_PARTITION_X, HX]]) {
    // The hearth stands on the hall's main slag run.
    cut(x0, x1, -HZ, freight[0], x0 === -FOUNDRY_PARTITION_X ? { kind: 'slag', line: 0 } : null);
    cut(x0, x1, freight[1], HZ);
  }
  bays.push({ x0: -HX, x1: HX, z0: freight[0], z1: freight[1], sleepers: true });
  return { channels, bays };
}

let floorPlan;
/** The floor of the hall, hall-local: { channels, bays }. */
export function foundryFloorPlan(hall = null) {
  if (hall) return planFloor(hall);
  return floorPlan ??= planFloor(planFoundryHall());
}

/** Calls `visit(x, z, width, depth, bay, i)` for every plate of every bay: whole sheets, halves, planks and framed sheets. */
export function forEachFoundryPlate(visit, plan = foundryFloorPlan()) {
  plan.bays.forEach((bay, n) => {
    const w = bay.x1 - bay.x0;
    const h = bay.z1 - bay.z0;
    let i = 0;
    const lay = (x0, x1, z0, z1, nx, nz) => {
      const pw = (x1 - x0) / nx;
      const ph = (z1 - z0) / nz;
      for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) visit(x0 + (c + 0.5) * pw, z0 + (r + 0.5) * ph, pw - 1, ph - 1, n, i++);
    };
    const pick = unit(bay.x0, bay.z0, 'plates');
    const near = (size, pitch) => Math.max(1, Math.round(size / pitch));
    if (bay.sleepers) lay(bay.x0, bay.x1, bay.z0, bay.z1, near(w, 200), 1);
    else if (pick < 0.3) { // one great sheet, and its offcuts down one side and one end
      const x = bay.x0 + Math.min(290, w * 0.68);
      const z = bay.z0 + Math.min(230, h * 0.7);
      lay(bay.x0, x, bay.z0, z, 1, 1);
      lay(x, bay.x1, bay.z0, bay.z1, 1, near(h, 130));
      lay(bay.x0, x, z, bay.z1, near(x - bay.x0, 150), 1);
    } else if (pick < 0.5) { // planks, laid the long way
      if (w > h) lay(bay.x0, bay.x1, bay.z0, bay.z1, near(w, 260), near(h, 62));
      else lay(bay.x0, bay.x1, bay.z0, bay.z1, near(w, 62), near(h, 260));
    } else if (pick < 0.75 && Math.min(w, h) > 150) { // one sheet in a frame of small ones
      const f = 38;
      lay(bay.x0 + f, bay.x1 - f, bay.z0 + f, bay.z1 - f, near(w - 2 * f, 240), 1);
      lay(bay.x0, bay.x1, bay.z0, bay.z0 + f, near(w, 120), 1);
      lay(bay.x0, bay.x1, bay.z1 - f, bay.z1, near(w, 120), 1);
      lay(bay.x0, bay.x0 + f, bay.z0 + f, bay.z1 - f, 1, near(h, 130));
      lay(bay.x1 - f, bay.x1, bay.z0 + f, bay.z1 - f, 1, near(h, 130));
    } else { // courses of two widths
      const z = bay.z0 + h * 0.36;
      lay(bay.x0, bay.x1, bay.z0, z, near(w, 105), 1);
      lay(bay.x0, bay.x1, z, bay.z1, near(w, 190), near(h * 0.64, 170));
    }
  });
}

/** How much of a flat rectangle (hall-local centre and half sizes) lies over an open channel, 0..1. */
export function foundryOverChannel(x, z, halfX, halfZ, plan = foundryFloorPlan()) {
  let area = 0;
  for (const c of plan.channels) {
    area += Math.max(0, Math.min(x + halfX, c.x + c.halfX) - Math.max(x - halfX, c.x - c.halfX))
      * Math.max(0, Math.min(z + halfZ, c.z + c.halfZ) - Math.max(z - halfZ, c.z - c.halfZ));
  }
  return area / (4 * halfX * halfZ);
}

// No place on the floor stands further than this from a hot channel or a pool.
const DARK_REACH = 125;

/**
 * Lamps the floor plan itself asks for: the glow out of every hot channel, then a flood wherever a fight would still
 * find itself in the dark. `lit` lists the pools the hall already has.
 */
export function foundryFloorLamps(hall, lit = [], plan = foundryFloorPlan()) {
  const solids = footprints(hall);
  const buried = (x, z, pad) => solids.some(([sx, sz, hx, hz]) => Math.abs(x - sx) < hx + pad && Math.abs(z - sz) < hz + pad);
  const start = FOUNDRY_HALL_START;
  const onStart = (x, z, radius) => Math.hypot(x - start.x, z - start.z) < Math.max(radius + 8, 150);
  const glow = [];
  for (const { kind, x, z, halfX, halfZ, alongX } of plan.channels) {
    const heat = { slag: 0.5, billets: 0.26, gears: 0.24 }[kind];
    if (!heat) continue;
    const length = 2 * (alongX ? halfX : halfZ);
    const n = Math.max(1, Math.round(length / 78));
    for (let i = 0; i < n; i++) {
      const t = -length / 2 + (i + 0.5) * length / n;
      const lx = alongX ? x + t : x;
      const lz = alongX ? z : z + t;
      const radius = kind === 'slag' ? 92 : 72;
      if (buried(lx, lz, 2) || onStart(lx, lz, radius)) continue;
      // The run is hot in stretches: the fire wanders along it instead of drawing a ruled line.
      glow.push({ x: lx, z: lz, radius, strength: heat * (0.45 + 0.75 * unit(Math.round(lx), Math.round(lz), 'glow')) });
    }
  }
  // The candidate positions form a fixed grid. Stamp coverage onto that grid
  // as each lamp is admitted instead of retesting every pool at every spot.
  const step = 55, x0 = -HX + 90, z0 = -HZ + 90;
  const width = Math.floor(-2 * x0 / step) + 1, height = Math.floor(-2 * z0 / step) + 1;
  const covered = new Uint8Array(width * height);
  function cover(x, z, hx, hz, round) {
    const right = Math.min(width - 1, Math.floor((x + hx - x0) / step));
    const bottom = Math.min(height - 1, Math.floor((z + hz - z0) / step));
    const top = Math.max(0, Math.ceil((z - hz - z0) / step));
    for (let i = Math.max(0, Math.ceil((x - hx - x0) / step)); i <= right; i++) {
      const dx = x - (x0 + i * step);
      for (let j = top; j <= bottom; j++) {
        const index = i * height + j;
        if (covered[index]) continue;
        const dz = z - (z0 + j * step);
        if (round ? Math.hypot(dx, dz) < hx : Math.abs(dx) < hx && Math.abs(dz) < hz) covered[index] = 1;
      }
    }
  }
  function light(lamp) {
    const reach = DARK_REACH + 0.35 * lamp.radius;
    cover(lamp.x, lamp.z, reach, reach, true);
  }
  for (const [x, z, hx, hz] of solids) cover(x, z, hx + 24, hz + 24, false);
  for (const lamp of glow) if (lamp.strength > 0.3) light(lamp);
  for (const lamp of lit) light(lamp);
  const floods = [];
  const spots = [];
  for (let i = 0; i < width; i++) for (let j = 0; j < height; j++) {
    const index = i * height + j;
    if (covered[index]) continue;
    const x = x0 + i * step, z = z0 + j * step;
    spots.push([unit(x, z, 'spot'), x, z, index]);
  }
  spots.sort((a, b) => a[0] - b[0]);
  for (const [, x, z, index] of spots) {
    if (covered[index]) continue;
    const radius = Math.round(118 + 47 * unit(x, z, 'size'));
    if (onStart(x, z, radius)) continue;
    const flood = { x, z, radius, strength: 0.8 + 0.2 * unit(z, x, 'burn') };
    floods.push(flood);
    light(flood);
  }
  return { glow, floods };
}

/** Channels sit this far under the plates' tops, so a plate edge stands over them. */
const CHANNEL_DROP = 0.35;

/** The sub-floor sheet in one buffer set: `base` (a flat rectangle) and four corners per channel. */
export function writeFoundryUnderfloor(geometry, BufferAttribute, base, plan = foundryFloorPlan()) {
  const rects = [{ x: (base.minX + base.maxX) / 2, z: (base.minZ + base.maxZ) / 2, halfX: (base.maxX - base.minX) / 2,
    halfZ: (base.maxZ - base.minZ) / 2, y: base.y, id: 0, phase: 0 },
  ...plan.channels.map(channel => ({ ...channel, y: FOUNDRY_FLOOR_TOP_Y - CHANNEL_DROP, id: FOUNDRY_CHANNEL[channel.kind].id }))];
  const position = new Float32Array(rects.length * 12);
  const normal = new Float32Array(rects.length * 12);
  const seat = new Float32Array(rects.length * 16);
  const works = new Float32Array(rects.length * 8);
  const index = new Uint16Array(rects.length * 6);
  rects.forEach(({ x, z, halfX, halfZ, y, id, phase }, i) => {
    [[-1, -1], [-1, 1], [1, 1], [1, -1]].forEach(([sx, sz], k) => {
      const v = i * 4 + k;
      position.set([x + sx * halfX, y, z + sz * halfZ], v * 3);
      normal[v * 3 + 1] = 1;
      seat.set([x, z, halfX, halfZ], v * 4);
      works.set([id, phase], v * 2);
    });
    // Channels stand above the sheet. Draw them first so early depth
    // rejection leaves only exposed seams to shade on the large base.
    const draw = i === 0 ? rects.length - 1 : i - 1;
    index.set([0, 1, 2, 0, 2, 3].map(k => i * 4 + k), draw * 6);
  });
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('foundrySeat', new BufferAttribute(seat, 4));
  geometry.setAttribute('foundryWork', new BufferAttribute(works, 2));
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-underfloor';
  return geometry;
}

export const underfloorVertexPars = /* glsl */`
attribute vec4 foundrySeat;
attribute vec2 foundryWork;
varying vec4 vFoundrySeat;
varying vec2 vFoundryWork;
`;
export const underfloorVertex = /* glsl */`
vFoundrySeat = foundrySeat;
vFoundryWork = foundryWork;
`;

/**
 * `soft` is a pixel's width on the deck. It comes from the caller because a derivative inside a branch makes D3D run
 * the branch for every pixel of the floor. Needs `foundryGrain`, `foundryWorks` (x: the works' clock in seconds) and `foundryDeckXZ` in scope. Writes the steel
 * seen at this pixel (`body`), how much of the hall's own light still reaches it (`open`) and the fire below (`fire`).
 */
export const underfloorFragmentPars = /* glsl */`
varying vec4 vFoundrySeat;
varying vec2 vFoundryWork;
uniform sampler2D foundrySinter;
uniform vec2 foundryHeatClock;
float foundryBar(float at, float pitch, float width, float soft) {
  float d = abs(fract(at / pitch) - 0.5) * pitch;
  return 1.0 - smoothstep(width * 0.5 - soft, width * 0.5 + soft, d);
}
// Draw the same tiling field on castings and in the melt. Use an explicit
// footprint because a derivative across a moving tooth or bar sees two depths.
vec3 foundryScale(vec2 uv, float width) {
  if (foundryHeatClock.y < 0.5) return vec3(.30, .50, .52);
  return textureGrad(foundrySinter, uv, vec2(width, 0.0), vec2(0.0, width)).rgb;
}
float foundryLip(float d, float halfWidth, float aa) {
  return 1.0 - smoothstep(halfWidth - aa, halfWidth + aa, abs(d));
}
void foundryUnderfloor(vec3 eye, float soft, out vec3 body, out float open, out vec3 fire) {
  vec2 p = foundryDeckXZ - vFoundrySeat.xy;
  bool along = vFoundrySeat.z >= vFoundrySeat.w;
  float u = along ? p.x : p.y, v = along ? p.y : p.x;
  float L = max(vFoundrySeat.z, vFoundrySeat.w), W = min(vFoundrySeat.z, vFoundrySeat.w);
  vec3 look = vec3(foundryDeckXZ.x, ${FOUNDRY_FLOOR_TOP_Y.toFixed(1)}, foundryDeckXZ.y) - eye;
  vec2 lean = (along ? look.xz : look.zx) / max(-look.y, 1.0);
  float kind = vFoundryWork.x, clock = foundryWorks.x;
  vec3 scuff = foundryScale(vec2(u, v) / 74.0, soft / 64.0);
  float grime = mix(scuff.g, scuff.b, .65);
  float aa = max(.055, soft * .80);
  float polish = 1.0 - smoothstep(.63, 3.0, soft);
  vec3 steel = vec3(.072, .086, .096) * (.36 + 1.36 * grime);
  vec3 shine = vec3(.043, .065, .083) * (.18 + 1.13 * scuff.b) * polish;
  float patina = smoothstep(.20, .62, scuff.g * .63 + scuff.b * .37);
  body = steel; open = 1.0; fire = vec3(0.0);
  // The curb: a flange with its bolts, and a rubbed inner lip.
  float edge = min(W - abs(v), L - abs(u));
  float curb = kind > 2.5 && kind < 3.5 ? 3.0 : 5.0;
  if (edge < curb) {
    vec2 bolt = vec2(fract(u / 24.0) * 24.0 - 12.0, W - abs(v) - curb * 0.5);
    float face = length(bolt);
    float collar = foundryLip(face - 1.45, .24, aa);
    float cap = foundryLip(face, 1.01, aa);
    float junction = foundryBar(u + 6.0, 48.0, .6, aa);
    body *= 1.32 - .96 * cap - .88 * junction;
    body += steel * collar * (1.25 - bolt.y * .6);
    float key = foundryLip(edge - (curb - .66), .35, aa) + .6 * foundryLip(edge - .6, .26, aa);
    fire = shine * (key * patina + .51 * collar + .65 * cap * smoothstep(-.15, .6, bolt.y));
    return;
  }
  W -= curb;
  // How deep the eye gets before it meets a side wall.
  float wall = abs(lean.y) > 1e-4 ? (sign(lean.y) * W - v) / lean.y : 1e4;
  // Heavy sections are plated over; the rest is open grating.
  float bay = floor((u + L) / 118.0 + vFoundryWork.y * 7.0);
  float section = fract(sin(bay * 91.7 + vFoundryWork.y * 41.0) * 4375.85);
  float rim = 59.0 - abs(fract((u + L) / 118.0 + vFoundryWork.y * 7.0) - 0.5) * 118.0;
  if (kind > 2.5 && kind < 3.5) {
    // Pipes in a shallow tray, clamped down every few strides.
    vec2 q = vec2(u, v) + lean * min(5.0, wall);
    float lane = floor((q.y + W) / (2.0 * W) * 3.0), f = fract((q.y + W) / (2.0 * W) * 3.0) * 2.0 - 1.0;
    float round = sqrt(max(0.0, 1.0 - f * f * 1.35));
    vec3 paint = lane < 0.5 ? vec3(0.105, 0.052, 0.022) : lane < 1.5 ? vec3(0.030, 0.062, 0.068) : vec3(0.078, 0.080, 0.084);
    float runs = u + vFoundryWork.y * 60.0;
    float clamps = foundryBar(runs, 64.0, 7.0, soft);
    float clampLip = foundryBar(runs + 2.3, 64.0, 1.8, soft);
    // A narrow line of roof light on the rolled side, cut by each raised
    // strap. The dark edge falls away first as the tray recedes.
    float crown = 1.0 - smoothstep(0.03, 0.36, abs(f + 0.28));
    float resolve = 1.0 - smoothstep(0.6, 3.5, soft);
    vec3 cylinder = paint * (0.22 + 1.20 * round * round) + vec3(0.055, 0.094, 0.116) * crown * resolve;
    fire = shine * (.79 * crown * (1.0 - clamps) + .88 * clampLip + .32 * foundryBar(runs - 13.0, 64.0, 2.4, aa));
    body = mix(cylinder * (0.65 + 0.7 * grime), steel * (0.83 + 1.9 * clampLip * resolve), clamps);
    body *= 1.0 - 0.52 * resolve * foundryBar(runs - 4.7, 64.0, 2.4, soft);
    open = mix(0.12 + 0.88 * round, 1.0, clamps);
    if (wall < 5.0) { body = steel * 0.5; open = 0.4; fire = vec3(0.0); }
    return;
  }
  if (section < (kind > 1.5 && kind < 2.5 ? 0.5 : 0.36)) {
    // A cover plate, with three hand slots burnt through it.
    vec2 slot = vec2(59.0 - rim, v);
    body = steel * (rim < 2.2 ? 0.3 : 1.05 + 0.5 * step(rim, 3.6));
    float slots = foundryBar(slot.x, 22.0, 5.0, soft) * step(slot.x, 34.0) * step(abs(v), W * 0.55);
    float recessed = foundryLip(abs(v) - W + 3.5, .48, aa);
    float screw = foundryLip(length(vec2(rim - 7.0, W - abs(v) - 5.0)), 1.18, aa);
    float groove = foundryLip(abs(v) - W * .61, .39, aa) * (1.0 - smoothstep(35.0, 40.0, slot.x));
    body *= (1.0 - .80 * slots) * (1.0 - .73 * (screw + .62 * groove + recessed));
    open = 1.0;
    float press = foundryBar(slot.x + 1.95, 22.0, .8, aa) * step(slot.x, 34.0) * step(abs(v), W * .55);
    fire = vec3(.062, .009, .002) * slots * (kind < 1.5 ? 1.0 : .30)
      + shine * (.7 * screw + .77 * press + .10 * scuff.r + patina * (.45 * groove + .29 * recessed
        + .65 * foundryLip(rim - 3.3, .53, aa) + .46 * foundryLip(abs(v) - W + 1.3, .31, aa)));
    return;
  }
  // The grating itself, seen first: flats across the run and two stringers along it, thick enough to show a side.
  float pitch = kind > 1.5 && kind < 2.5 ? 29.5 : 14.75;
  float bars = max(foundryBar(u + L, pitch, 4.2, soft), kind < 1.5 ? foundryBar(v + W * 0.5, W, 3.0, soft) : 0.0);
  float under = foundryBar(u + L + lean.x * 4.0, pitch, 4.2, soft + 0.4);
  vec3 depth = vec3(0.0); // the glow of whatever lies below, before the bars cut it
  vec3 deep = steel * 0.5;
  float reach = 0.35;
  vec3 glint = vec3(0.0);
  if (kind < 1.5) {
    // Slag, creeping along under a broken crust.
    const float H = 26.0;
    if (wall < H) {
      // Firebrick steps down to the run. Leave a line of heat on each lip.
      float block = foundryBar(u + lean.x * wall, 18.0, 1.1, aa);
      float face = clamp(wall / H, .0, 1.0);
      float course = foundryBar(wall, 9.5, 1.6, aa);
      depth = vec3(.48, .074, .007) * (face * face + .09) * (.52 + scuff.g)
        * (1.0 - .67 * max(block, course));
    } else {
      vec2 q = vec2(u, v) + lean * H;
      vec2 at = vec2(q.x - clock * 3.2 + vFoundryWork.y * 135.0, q.y);
      vec3 scale = foundryScale(at / 135.0, soft / 112.0);
      float rift = foundryScale((at.yx + vec2(18.0, -clock * 1.3)) / 65.0, soft / 55.0).r;
      float stretch = smoothstep(.22, .78, foundryGrain(vec2(q.x * .009 + vFoundryWork.y * 17.0, 3.0)));
      float bank = smoothstep(.0, 14.0, W - abs(q.y) + 6.0 * (scale.g - .5));
      float glow = (.21 + .73 * stretch) * (.10 + .90 * bank);
      float heat = clamp((.02 + 1.02 * scale.r + .31 * rift + .39 * (scale.g - .5)) * glow, .0, 1.0);
      depth = vec3(.021, .0028, .001) + vec3(.95, .275, .044) * vec3(heat, heat * heat, heat * heat * heat);
    }
  } else if (kind < 2.5) {
    // A gear train: each wheel turns against the next over a low red light.
    const float H = 10.0;
    float R = W * 0.93, P = 2.0 * R;
    vec2 q = vec2(u, v) + lean * min(H, wall);
    float wheel = floor(q.x / P + 0.5), way = mod(wheel, 2.0) < 0.5 ? 1.0 : -1.0;
    vec2 g = vec2(q.x - wheel * P, q.y);
    float r = length(g), a = atan(g.y, g.x);
    const float TEETH = 14.0;
    float turn = clock * 0.42 * way + (way < 0.0 ? 3.14159 / TEETH : 0.0);
    float tooth = smoothstep(-0.35, 0.35, cos((a - turn) * TEETH));
    float rimR = R * 0.94 + 4.0 * tooth - 1.5;
    float iron = 1.0 - smoothstep(rimR - soft, rimR + soft, r);
    float web = smoothstep(R * 0.30 - soft, R * 0.30 + soft, r) * (1.0 - smoothstep(R * 0.70 - soft, R * 0.70 + soft, r))
      * smoothstep(-0.25, 0.1, cos((a - turn) * 5.0));
    iron *= 1.0 - web;
    // A counterbored spindle, twin machined rims, five shoulder bolts.
    float groove = foundryLip(r - R * .78, .58, aa) + foundryLip(r - R * .16, .49, aa);
    float edgeLight = foundryLip(r - rimR + 1.0, .68, aa) + foundryLip(r - R * .83, .44, aa)
      + foundryLip(r - R * .28, .57, aa);
    float cheek = dot(g, vec2(.61, -.79)) / max(1.0, r);
    float screw = foundryLip(length(vec2(r - R * .49, 9.0 * sin((a - turn) * 2.5 - 1.5708))), 1.3, aa);
    // A raised bearing and a second plane 4.5 units below the gear face.
    // Offset the silhouette in the actual eye direction for the chase view.
    vec2 bearing = g - lean * min(H, 5.5);
    float reachHub = length(bearing);
    float collar = foundryLip(reachHub, R * .25, aa);
    float core = foundryLip(reachHub, R * .105, aa);
    float race = foundryLip(reachHub - R * .213, .61, aa);
    vec2 recessed = g + lean * 4.5;
    float rr = length(recessed);
    float ar = atan(recessed.y, recessed.x) - turn;
    float sidewall = foundryLip(rr - R * .80, R * .13, aa)
      + foundryLip(rr, R * .33, aa)
      + foundryLip(rr - R * .51, R * .2, aa) * smoothstep(-.12, .37, -cos(ar * 5.0));
    float undercut = clamp(sidewall, .0, 1.0) * (1.0 - iron);
    iron = max(iron, collar);
    vec2 b = vec2(u, v) + lean * min(30.0, wall);
    // A caged fire under every fourth wheel, far down, one burning up and the next low: the rest turn in the dark.
    float cage = floor(b.x / (4.0 * P));
    vec2 pit = vec2(b.x - (cage + 0.5) * 4.0 * P, b.y);
    float lamp = exp(-dot(pit, pit) / (0.55 * W * W)) * (0.45 + 0.55 * fract(cage * 0.618 + vFoundryWork.y * 13.0));
    float bed = foundryScale(b / 107.0, soft / 90.0).r;
    depth = (wall < 30.0 ? .6 : 1.0) * mix(vec3(.021, .0035, .0015), vec3(.68, .15, .012), lamp)
      * (.47 + bed) * (1.0 - iron) * (1.0 - .91 * undercut);
    vec3 casting = mix(vec3(.149, .14, .129), vec3(.31, .162, .051), collar + .6 * screw);
    casting *= (.44 + 1.05 * grime) * (1.0 - .82 * groove) * (1.0 - .86 * core);
    deep = mix(steel * .3, casting * (1.0 + .52 * edgeLight + screw), iron);
    glint = iron * (shine * (.08 + .27 * cheek * cheek + .75 * screw
        + edgeLight * (.19 + .99 * max(0.0, cheek)) * (.5 + patina) + race * (1.0 + .74 * cheek))
      + vec3(.104, .039, .008) * (lamp + .18) * (1.0 + edgeLight) * (.48 + .52 * max(0.0, -cheek)));
    glint += vec3(.055, .023, .006) * undercut * (.24 + .76 * max(0.0, -cheek));
    reach = mix(.2, .84, iron);
    if (section < 0.62) { bars = 0.0; under = 0.0; } // some of the train stands open
  } else {
    // A roller bed with hot billets riding along it.
    const float H = 15.0;
    vec2 q = vec2(u, v) + lean * min(H, wall);
    float ride = q.x - clock * 17.0 + vFoundryWork.y * 230.0;
    vec2 at = vec2(abs(fract(ride / 230.0) - 0.5) * 230.0, abs(q.y));
    vec2 size = vec2(38.0, W * 0.60);
    // The slab stands 7 off its rollers: a bright heart, chilled edges, flakes of black scale, and a dull side.
    vec2 top = q - lean * 7.0;
    vec2 lip = size - vec2(abs(fract((ride - lean.x * 7.0) / 230.0) - 0.5) * 230.0, abs(top.y));
    float inset = min(lip.x, lip.y);
    vec3 scale = foundryScale(vec2(ride - lean.x * 7.0, top.y) / 88.0, soft / 75.0);
    float heart = smoothstep(0.0, 11.0, inset) * (.52 + .32 * scale.r + .42 * scale.g);
    float peel = smoothstep(.55, .82, scale.g + .31 * (scale.b - .5));
    float slab = smoothstep(-soft, soft, inset);
    float side = smoothstep(-soft, soft, min(size.x - at.x, size.y - at.y)) * (1.0 - slab);
    float roller = abs(fract(q.x / 11.0) - 0.5) * 2.0;
    float barrel = (1.0 - roller) * (1.0 - roller);
    vec2 off = max(at - size, 0.0);
    depth = vec3(0.34, 0.040, 0.006) * exp(-length(off) / 20.0) * (0.15 + 0.85 * barrel);
    depth = mix(depth, vec3(0.22, 0.020, 0.004), side);
    vec3 billet = mix(vec3(.18, .016, .002), vec3(.62, .126, .021), heart);
    billet *= (.53 + scale.b) * (1.0 - .79 * peel);
    depth = mix(depth, billet + vec3(.31, .074, .012) * foundryLip(inset - 1.1, .72, aa), slab);
    glint = shine * (1.0 - slab) * (foundryBar(q.x + 1.3, 11.0, .9, aa) + .26 * barrel);
    deep = steel * (0.3 + 1.7 * barrel) * (1.0 - max(slab, side)) * step(H, wall);
    reach = 0.55;
  }
  // Every open length ends on a crossbeam, and the fire dims under it.
  bars = max(bars, 1.0 - smoothstep(3.0 - soft, 3.0 + soft, rim));
  depth *= mix(0.35, 1.0, smoothstep(2.0, 13.0, rim));
  // A bar's near face is unlit; its top takes the hall's light.
  float side = max(under - bars, 0.0);
  float lip = foundryBar(u + L + 1.56, pitch, .76, aa);
  float tie = foundryLip(rim - 1.6, .6, aa);
  float rivet = foundryLip(length(vec2(fract((u + L) / pitch) * pitch - pitch * .5,
    W - abs(v) - 2.65)), 1.12, aa);
  float gleam = max(lip * (.49 + .51 * scuff.g), tie) + .45 * rivet;
  vec3 rail = steel * (1.35 + 1.9 * gleam - .94 * rivet);
  body = mix(mix(deep, vec3(.012), side), rail, bars);
  open = mix(reach, 1.0, bars);
  // A bright rolled edge and the thin hot reflection on the underside put
  // the grill physically in front of the mechanism, even at overhead pitch.
  vec3 lattice = shine * (.13 + (.42 + .67 * patina) * gleam) * bars;
  vec3 bounce = vec3(.087, .025, .006) * (side + bars * .42 * lip) * min(1.0, depth.r * 4.0);
  fire = ((depth + glint) * (1.0 - bars) * (1.0 - .91 * side) + lattice + bounce)
    * smoothstep(.0, 5.0, edge - curb + 1.0);
}
`;
