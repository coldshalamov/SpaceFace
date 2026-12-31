// Directed wear: one trim sheet per working hull or raider weight that makes a hull
// read used where flow and impacts would put the marks: engine streaks running tail-ward off panel
// seams, scorch behind the nozzles, bright dock rash on the flanks and nose edge.
//
// Every mark here is a placed, seeded shape. No value-noise or
// fbm layer exists in the sheet. Civil hulls never receive a payload, so their program takes the
// strength-0 branch and stays bit-identical to the clean paint.
//
// The sheet is raster data, not a canvas: a packed RGBA mask in normalised hull space, built once
// per class at material admission (deterministic, so tests can read the bytes) and sampled with
// one fetch from the illustrated-surface hook.
//   R streak soot   G nozzle scorch   B dock rash   A panel seam
// +u is the nose (hull +x), v runs across the beam. u,v both span the hull's own bounds, so the
// "edge" bands are the real flanks and nose of the hull, whatever its aspect.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, UnsignedByteType } from 'three';
import { hash32, mulberry32 } from '../core/rng.js';

// The chase ship spans about 300 pixels. A two-texel cut now survives that mip.
// One MiB before mips per mounted class, allocated on first use.
export const WEAR_SHEET = 512;
export function playerWearClass(forgeShip) {
  switch (forgeShip) {
    case 'saucer': return null;
    case 'wasp': return 'shiv';
    case 'pelican':
    case 'ranger': return 'outrigger';
    case 'mule':
    case 'ironback':
    case 'drifter':
    case 'atlas':
    case 'hornet':
    case 'bastion':
    case 'warden':
    case 'colossus':
    case 'leviathan': return forgeShip;
    default: return 'hitch';
  }
}

// Stations along +X, drive centres across Z, then runs of handled metal.
// Each run is [aft, forward, beam, width, drift]. Rub through the paint on
// the raised lip. The channel right beside it collects dark lubricant.
const stock = {
  hitch: {
    seams: [.11, .165, .242, .344, .51, .635, .728, .856],
    bells: [.5],
    // The tug's flanking load trays, one long hook slip and the drum shoulders.
    runs: [[.18,.68,.074,5,0], [.24,.71,.926,5,0], [.21,.39,.16,3,.035],
      [.205,.329,.288,4,0], [.205,.329,.712,4,0], [.045,.166,.406,2,0], [.045,.166,.594,2,0]],
  },
  shiv: {
    seams: [.066, .14, .249, .325, .486, .588, .723, .792],
    bells: [.234, .766],
    // Long race nacelles, then the swept leading edges out to the winglets.
    runs: [[.092,.69,.20,3,0], [.092,.69,.80,3,0], [.126,.26,.017,2,.155],
      [.126,.26,.983,2,-.155], [.155,.295,.452,2,0], [.155,.295,.548,2,0]],
  },
  mule: {
    seams: [.09, .19, .29, .513, .593, .692, .805, .889],
    bells: [.31, .50, .69],
    // Oily slide rails ending at the hydraulic yoke. Seven impact tracks
    // cut back from the teeth, longest on the two that take the first hit.
    runs: [[.17,.58,.187,5,0], [.17,.58,.813,5,0], [.55,.77,.246,6,.02], [.55,.77,.754,6,-.02],
      [.790,.922,.082,4,.018], [.808,.958,.218,4,.014], [.764,.977,.36,6,.008], [.862,.997,.5,5,0],
      [.813,.978,.64,4,-.01], [.774,.951,.782,6,-.013], [.806,.916,.918,4,-.015]],
  },
  // Coordinates measured across the Forge bodies, port to starboard.
  // Each pair of widely spaced drives leaves a clean gap between the bells.
  // On the Drifter the crane moves over the port runner, the freezer lid
  // takes repeated short bites on the opposite side.
  drifter: {
    bells: [.203, .505, .807], radius: .083,
    runs: [[.11,.59,.2,5,0], [.31,.56,.255,3,-.04], [.26,.47,.926,4,0],
      [.38,.45,.68,4,.22], [.485,.516,.67,3,.25], [.65,.85,.46,2,-.055]],
  },
  // The mill jaws wipe two paths back into the throat. The clamp feet
  // catch the staggered lower edges of the armoured carapace.
  ironback: {
    bells: [.316,.684],
    seams: [.079,.162,.254,.356,.46,.584,.732,.876],
    runs: [[.72,.964,.206,6,.04], [.72,.964,.794,6,-.04],
      [.795,.884,.361,4,.045], [.795,.884,.639,4,-.045],
      [.21,.51,.15,3,-.092], [.21,.51,.85,3,.092]],
  },
  // Ranger and Pelican carry their engines at the ends of the wings.
  outrigger: {
    bells: [.11,.5,.89], radius: .073,
    runs: [[.057,.351,.105,4,0], [.057,.351,.895,4,0],
      [.27,.49,.153,3,.207], [.27,.49,.847,3,-.207], [.69,.914,.503,2,0]],
  },
  // The Hornet's jets sit together, well inboard of the gun slides.
  hornet: {
    bells: [.443,.557], radius: .052,
    runs: [[.084,.38,.032,3,0], [.084,.38,.968,3,0],
      [.327,.65,.098,3,.324], [.327,.65,.902,3,-.324],
      [.09,.176,.21,2,.151], [.09,.176,.79,2,-.151]],
  },
  // Freight locks slide across the deck and bruise short lengths of
  // the outboard sills. Twin stacks of engines share two heat plumes.
  atlas: {
    bells: [.381,.619], radius: .086,
    seams: [.098,.197,.304,.395,.512,.601,.744,.838],
    runs: [[.18,.304,.078,6,0], [.413,.54,.077,5,0], [.601,.734,.075,5,0],
      [.24,.644,.909,5,0], [.286,.323,.13,3,.206], [.489,.527,.873,4,-.195]],
  },
  bastion: {
    // Aft deck, citadel shoulders, three armour breaks and the bow stripe.
    seams: [.096,.167,.245,.406,.584,.641,.816,.906],
    bells: [.343,.5,.657], radius: .069,
    runs: [[.063,.28,.268,3,0], [.063,.28,.732,3,0],
      [.284,.723,.108,4,.21], [.284,.723,.892,4,-.21], [.78,.93,.51,3,0]],
  },
  warden: {
    bells: [.124,.336,.5,.664,.876], radius: .058,
    runs: [[.112,.474,.13,4,.083], [.112,.474,.87,4,-.083],
      [.42,.78,.285,3,.098], [.42,.78,.715,3,-.098], [.59,.823,.502,2,0]],
  },
  // Keep the Colossus flight deck dark between its two long guide rails.
  colossus: {
    bells: [.283,.42,.58,.717], radius: .065,
    runs: [[.11,.924,.365,4,0], [.11,.924,.635,4,0], [.15,.56,.388,2,0],
      [.185,.782,.612,2,0], [.29,.391,.106,5,0], [.29,.391,.894,5,0]],
  },
  leviathan: {
    bells: [.038,.234,.337,.444,.556,.663,.766,.962], radius: .036,
    runs: [[.113,.347,.039,3,0], [.113,.347,.961,3,0],
      [.24,.545,.189,3,.14], [.24,.545,.811,3,-.14],
      [.51,.88,.417,3,.045], [.51,.88,.583,3,-.045]],
  },
  'raider-light': { bells: [.5], runs: [[.104,.286,.33,3,.033], [.15,.29,.718,4,-.04]] },
  'raider-medium': { bells: [.30,.70], runs: [[.16,.57,.316,5,.04], [.29,.34,.30,5,.17], [.26,.52,.69,3,0]] },
  'raider-heavy': { bells: [.19,.5,.81], runs: [[.09,.68,.196,5,0], [.09,.44,.804,5,0],
    [.31,.38,.59,6,.16], [.335,.405,.59,3,.16], [.59,.83,.49,5,.012]] },
};
export const WEAR_CLASSES = Object.freeze(Object.keys(stock));
export const WEAR_STREAKS = 18;
export const WEAR_SEAMS = 8;
export const WEAR_RASH_BITES = 60;
export const WEAR_SCORCH_U_MAX = 0.18;
export const WEAR_SCORCH_ALPHA = 0.55;
export const WEAR_RASH_EDGE_V = 0.06;
export const WEAR_RASH_NOSE_U = 0.9;
// SHIFT-32: polished rubs hugging the exposed rim itself (the flank edges and the nose edge),
// on top of the scattered rash bites inside the same bands. Placed segments, never a noise layer.
export const WEAR_EDGE_POLISH_SEGMENTS = 42;

/**
 * How exposed a sheet point is (0 recessed .. 1 on an edge): the flank bands (v within
 * WEAR_RASH_EDGE_V of either beam edge) and the nose band (u past WEAR_RASH_NOSE_U) wear at
 * full weight; the recessed centre wears least. The generator uses it to weight seams and
 * edge polish, so a lit edge reads polished beside recessed paint.
 */
export function wearBandWeight(u, v) {
  const uu = Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : 0.5;
  const vv = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5;
  const bandStep = (edge0, edge1, x) => {
    const t = Math.min(1, Math.max(0, (x - edge0) / ((edge1 - edge0) || 1)));
    return t * t * (3 - 2 * t);
  };
  const flank = 1 - bandStep(WEAR_RASH_EDGE_V * 0.4, WEAR_RASH_EDGE_V, Math.min(vv, 1 - vv));
  const nose = bandStep(WEAR_RASH_NOSE_U, 1.0, uu);
  return Math.max(flank, nose);
}

/** The placed marks of one class, in normalised sheet units. Seeded by class id only. */
export function wearPlanFor(classId) {
  const rng = mulberry32(hash32(`sf-wear:${classId}`));
  const range = (lo, hi) => lo + (hi - lo) * rng();
  const { seams = Array.from({ length: WEAR_SEAMS }, (_, i) =>
    0.10 + (i + 0.5) * (0.82 / WEAR_SEAMS) + range(-0.025, 0.025)), bells, runs, radius } = stock[classId];
  // Streaks start on a seam and run tail-ward (-u), tapering and fading.
  const streaks = [];
  for (let i = 0; i < WEAR_STREAKS; i++) {
    const head = seams[i % seams.length];
    const length = Math.min(range(0.15, 0.45), head);
    streaks.push({ head, length, v: range(0.12, 0.88), width: range(0.006, 0.012), drift: range(-0.012, 0.012) });
  }
  const scorch = bells.map((v) => {
    const u = classId === 'mule' && v !== .5 ? .103 : .052;
    return { u, v, ru: WEAR_SCORCH_U_MAX - .004 - u, rv: radius ?? (bells.length === 1 ? .174 : .095) };
  });
  // Dock rash: short bright bites on both flanks and the nose edge, in equal thirds.
  const rash = [];
  for (let i = 0; i < WEAR_RASH_BITES; i++) {
    const length = range(0.01, 0.03);
    const part = i % 3;
    if (part === 2) rash.push({ u: range(WEAR_RASH_NOSE_U + 0.005, 0.985), v: range(0.10, 0.90), du: 0.006, dv: length });
    else rash.push({ u: range(0.06, 0.94), v: part === 0 ? range(0.008, WEAR_RASH_EDGE_V - 0.012) : range(1 - WEAR_RASH_EDGE_V + 0.012, 0.992), du: length, dv: 0.005 });
  }
  // Edge polish (SHIFT-32): longer rubs seated on the rim itself - the outer half of each
  // flank band and the last sliver of the nose band - in the same thirds as the rash. Drawn
  // after the rash, so every mark above keeps its seeded place exactly as before.
  const edgePolish = [];
  for (let i = 0; i < WEAR_EDGE_POLISH_SEGMENTS; i++) {
    const length = range(0.02, 0.06);
    const part = i % 3;
    if (part === 2) edgePolish.push({ u: range(0.986, 0.994), v: range(0.08, 0.92), du: 0.004, dv: length });
    else edgePolish.push({ u: range(0.05, 0.90), v: part === 0 ? range(0.002, 0.014) : range(0.986, 0.998), du: length, dv: 0.004 });
  }
  return { classId, seams, streaks, scorch, rash, edgePolish, runs };
}

const smooth = (t) => t * t * (3 - 2 * t);

function paintMax(data, x, y, channel, alpha) {
  if (x < 0 || y < 0 || x >= WEAR_SHEET || y >= WEAR_SHEET) return;
  const i = (y * WEAR_SHEET + x) * 4 + channel;
  const a = Math.round(alpha * 255);
  if (a > data[i]) data[i] = a;
}

// Draw only the dirty range of each row. Pitch changes once per row and
// the parabolic skirt fades completely before the limit of the nozzle.
function scorch(data, plan, N) {
  for (const c of plan.scorch) {
    const cx = c.u * N, cy = c.v * N;
    const rx = c.ru * N, ry = c.rv * N;
    const ix = 1 / rx, iy = 1 / ry;
    for (let y = Math.ceil(cy - ry - 0.5); y < cy + ry - 0.5; y++) {
      const dy = (y + 0.5 - cy) * iy;
      const height = 1 - dy * dy;
      const dx = Math.sqrt(height) * rx;
      const hi = Math.min(N, Math.ceil(cx + dx - 0.5));
      const lo = Math.max(0, Math.ceil(cx - dx - 0.5));
      let p = (y * N + lo) * 4 + 1;
      for (let x = lo; x < hi; x++, p += 4) {
        const u = (x + 0.5 - cx) * ix;
        const a = height - u * u;
        const v = (255 * WEAR_SCORCH_ALPHA * a * a + 0.5) | 0;
        if (v > data[p]) data[p] = v;
      }
    }
  }
}

// A raised runner seen from above. Interrupted steel reveals a dirty edge,
// with a hard sill on the outboard side and a soft trapped-oil line inboard.
function rub(data, [start, end, beam, width, drift], N) {
  const side = beam > .5 ? -1 : 1;
  const a = Math.round(start * N), b = Math.round(end * N);
  let chip = 0;
  for (let x = a; x < b; x++) {
    const t = (x - a) / (b - a);
    const y = Math.round(N * (beam + t * drift));
    const exposure = Math.min(1, 12 * t, (1 - t) * 8);
    // Knocked paint gathers into chips, with bare stretches between them.
    if (x === a || x % 5 === 0) chip = (Math.imul(x ^ a, 0x45d9f3b) >>> 29);
    const nick = Math.round(exposure * width * (chip + 1) / 8);
    for (let j = 0; j < width; j++) {
      paintMax(data, x, y - side * j, 2, exposure * (j < nick ? .74 : .09));
      paintMax(data, x, y + side * (j + 2), 0, exposure * .84 * (1 - j / width));
    }
    paintMax(data, x, y + side, 3, exposure);
    if (chip >= 5) paintMax(data, x, y - side * (width + 2), 2, .38 * exposure);
  }
}

// A cut starts with a bite of missing paint. A series of narrower drag
// marks picks up at its trailing edge and skips as the rubbing hull rolls.
function scrape(data, b, N, polish) {
  const across = b.dv > b.du;
  const len = Math.round((across ? b.dv : b.du) * N);
  const width = Math.round((across ? b.du : b.dv) * N);
  const x = Math.round(b.u * N), y = Math.round(b.v * N);
  for (let i = 0; i < len; i++) {
    const t = (i + 0.5) / len;
    const lobe = 4 * t * (1 - t);
    const slot = (x + 3 * y + i) % 11;
    const power = polish ? 0.91 * lobe : 0.97 - 0.38 * t;
    const depth = polish ? lobe : 1 - t * t;
    const first = Math.floor((1 - depth) * (width - 1) * 0.5);
    const chip = slot < 3 && i > 4 && (!polish || lobe < .91);
    const last = width - first - (chip ? 1 : 0);
    for (let j = first; j < last; j++) {
      const skip = j === first && chip;
      paintMax(data, x + (across ? j : i), y + (across ? i : j), 2, skip ? power * 0.22 : power);
    }
    if (t > 0.19 && slot > 2) {
      const a = x + (across ? width + 2 : i), c = y + (across ? i : width + 2);
      if (a / N > WEAR_RASH_NOSE_U || c / N < WEAR_RASH_EDGE_V || c / N > 1 - WEAR_RASH_EDGE_V) {
        paintMax(data, a, c, 2, power * 0.54);
      }
    }
  }
}

// Stagger access plates on either side of each transverse seam. Double
// fasteners, chamfered corners and vent cuts share the existing alpha lane.
function plateEdges(data, plan, N) {
  for (const u of plan.seams) {
    const x = Math.round(u * N);
    let row = 0, side = x & 1 ? 1 : -1;
    for (let start = 0; start < N; start += 128) {
      const a = start + 17 + ((x + row * 17) % 27);
      const l = 26 + ((x + row * 11) % 44);
      const width = 9 + (x + row * 9) % 15;
      for (let j = 0; j < 128; j++) {
        const y = start + j;
        const d = Math.min(y - a, a + l - y);
        const offset = Math.min(6, Math.max(0, d));
        const edge = x + side * offset;
        const k = Math.min(y, N - y - 1);
        const opacity = k < 64 ? 0.88 - 0.46 * smooth(k / 64) : 0.42;
        paintMax(data, edge, y, 3, opacity);
        paintMax(data, edge + 1, y, 3, opacity * 0.68);
        if (d < 0) continue;
        const outer = edge + side * width;
        paintMax(data, outer, y, 3, 0.48);
        if (d < 2) {
          for (let i = 1; i < width; i++) paintMax(data, edge + side * i, y, 3, 0.62);
        } else if (d >= 7 && d < 12) {
          const span = 2 - (d === 7 || d === 11 ? 1 : 0);
          const bolt = edge + side * (width >> 1);
          for (let i = -span; i <= span; i++) paintMax(data, bolt + i, y, 3, 1);
        } else if (d > 15 && width >= 14 && (d % 6) < 3) {
          for (let i = 4; i < width - 3; i++) paintMax(data, edge + side * i, y, 3, 0.87);
        }
      }
      row++;
      side = -side;
    }
  }
}

/** The sheet's RGBA bytes for a class. Pure, deterministic, no canvas. */
export function wearSheetPixels(classId) {
  const N = WEAR_SHEET;
  const data = new Uint8Array(N * N * 4);
  const plan = wearPlanFor(classId);
  // Streaks: a tapered ribbon, full soot at the seam, fading to nothing at the tail.
  for (const s of plan.streaks) {
    const x0 = Math.round((s.head - s.length) * N), x1 = Math.round(s.head * N);
    for (let x = x0; x <= x1; x++) {
      const t = (x1 - x) / Math.max(1, x1 - x0); // 0 at the seam, 1 at the tail
      const cy = (s.v + s.drift * t) * N;
      const half = (s.width * N * 0.5) * (1 - 0.75 * t);
      const fade = 0.9 * (1 - t) * Math.sqrt(1 - t);
      const yLo = Math.floor(cy - half - 1), yHi = Math.ceil(cy + half + 1);
      for (let y = yLo; y <= yHi; y++) {
        const edge = 1 - Math.min(1, Math.abs(y + 0.5 - cy) / (half + 0.5));
        if (edge > 0) paintMax(data, x, y, 0, fade * smooth(edge));
      }
    }
  }
  scorch(data, plan, N);
  for (const run of plan.runs) rub(data, run, N);
  for (const r of plan.rash) scrape(data, r, N, false);
  for (const r of plan.edgePolish) scrape(data, r, N, true);
  plateEdges(data, plan, N);
  return data;
}

const sheets = new Map();

/** The class's shared sheet. Built once, cached; a texture is created only where a GPU exists. */
export function wearSheetFor(classId) {
  if (!WEAR_CLASSES.includes(classId)) return null;
  let sheet = sheets.get(classId);
  if (!sheet) {
    // The GPU keeps the sheet; the 1 MiB CPU copy is dropped after each upload. The seeded
    // generator rebuilds identical bytes if a restored context or a second renderer asks.
    let pixels = wearSheetPixels(classId);
    const texture = new DataTexture(pixels, WEAR_SHEET, WEAR_SHEET, RGBAFormat, UnsignedByteType);
    Object.defineProperty(texture.image, 'data', {
      enumerable: true,
      configurable: true,
      get: () => pixels ?? (pixels = wearSheetPixels(classId)),
      set: () => {},
    });
    texture.onUpdate = () => { pixels = null; };
    texture.name = `sf-wear-${classId}`;
    texture.colorSpace = NoColorSpace;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    sheet = { classId, texture };
    sheets.set(classId, sheet);
  }
  return sheet;
}

/** The per-material payload the illustrated-surface hook reads at compile time. */
export function wearPayloadFor(classId, bounds) {
  const sheet = wearSheetFor(classId);
  if (!sheet || !bounds || !Array.isArray(bounds.center) || !Array.isArray(bounds.size)) return null;
  return {
    classId,
    texture: sheet.texture,
    center: bounds.center.slice(0, 3),
    size: bounds.size.slice(0, 3),
  };
}

/** Sampled inside the illustrated-surface colour block; strength 0 never reaches it. Hull-bounds
 * projection from above: sides catch the same marks at reduced weight. */
export const WEAR_GLSL = /* glsl */`
  vec3 sfWP = (vSfHullPosition - sfWearCenter) / max(sfWearSize, vec3(0.001));
  vec2 sfWUv = vec2(sfWP.x + 0.5, sfWP.z + 0.5);
  float sfWIn = step(0.0, sfWUv.x) * step(sfWUv.x, 1.0) * step(0.0, sfWUv.y) * step(sfWUv.y, 1.0);
  vec3 sfWFace = cross(dFdx(vSfHullPosition), dFdy(vSfHullPosition));
  float sfWTop = mix(0.55, 1.0, smoothstep(0.35, 0.75, abs(sfWFace.y) / max(length(sfWFace), 0.00001)));
  vec4 sfWm = texture2D(sfWearMap, sfWUv);
  float sfWk = sfWearStrength * sfWIn * sfWTop;
  float sfWStreak = sfWm.r * sfWk, sfWScorch = sfWm.g * sfWk, sfWRash = sfWm.b * sfWk, sfWSeam = sfWm.a * sfWk;
  diffuseColor.rgb *= (1.0 - 0.55 * sfWStreak) * (1.0 - 0.30 * sfWSeam);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030, 0.024, 0.020), clamp(sfWScorch * 1.4, 0.0, 0.85));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.69, 0.62), clamp(sfWRash * 0.9, 0.0, 0.85));
  sfSurfaceRoughnessDelta += sfWScorch * 0.35 + sfWStreak * 0.12 - sfWRash * 0.20;
  sfSurfaceMetalnessScale *= (1.0 - sfWScorch * 0.6);
`;
