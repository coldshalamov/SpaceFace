// Directed wear: ONE trim sheet per hull class (the Hitch, each raider weight) that makes a hull
// read used where flow and impacts would put the marks: engine streaks running tail-ward off panel
// seams, scorch behind the nozzles, bright dock rash on the flanks and nose edge.
//
// FORGE rule 6 bans broadband grime. Every mark here is a placed, seeded shape; no value-noise or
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
import { hash32 } from '../core/rng.js';

export const WEAR_SHEET = 1024;
export const WEAR_CLASSES = Object.freeze(['hitch', 'raider-light', 'raider-medium', 'raider-heavy']);
export const WEAR_STREAKS = 18;
export const WEAR_SEAMS = 8;
export const WEAR_RASH_BITES = 60;
export const WEAR_SCORCH_V = Object.freeze([0.30, 0.50, 0.70]);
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

function hashString(text) {
  return hash32(text);
}
// Zero-seed mulberry variant: identical draw arithmetic to the canonical
// core/rng.js mulberry32, but seed 0 is kept instead of mapped to 1, so the
// wear sheets are unchanged. Name says how this copy differs.
function mulberry32ZeroSeed(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The placed marks of one class, in normalised sheet units. Seeded by class id only. */
export function wearPlanFor(classId) {
  const rng = mulberry32ZeroSeed(hashString(`sf-wear:${classId}`));
  const range = (lo, hi) => lo + (hi - lo) * rng();
  // Seam lines across u at hull panel breaks: eight, spread over the hull with a seeded jitter.
  const seams = [];
  for (let i = 0; i < WEAR_SEAMS; i++) seams.push(0.10 + (i + 0.5) * (0.82 / WEAR_SEAMS) + range(-0.025, 0.025));
  // Streaks start on a seam and run tail-ward (-u), tapering and fading.
  const streaks = [];
  for (let i = 0; i < WEAR_STREAKS; i++) {
    const head = seams[i % seams.length];
    const length = Math.min(range(0.15, 0.45), head);
    streaks.push({ head, length, v: range(0.12, 0.88), width: range(0.004, 0.012), drift: range(-0.012, 0.012) });
  }
  const scorch = WEAR_SCORCH_V.map((v) => {
    const u = range(0.02, 0.05);
    return { u, v, ru: Math.min(range(0.10, 0.16), WEAR_SCORCH_U_MAX - 0.004 - u), rv: range(0.06, 0.09) };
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
  return { classId, seams, streaks, scorch, rash, edgePolish };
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
        const v = (255 * WEAR_SCORCH_ALPHA * a * a * a * a + 0.5) | 0;
        if (v > data[p]) data[p] = v;
      }
    }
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
    const last = width - first - (slot < 3 && i > 4 ? 1 : 0);
    for (let j = first; j < last; j++) {
      const skip = j === first && i > 4 && slot <= 3;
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
    // The GPU keeps the sheet; the 4 MB CPU copy is dropped after each upload. The seeded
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
