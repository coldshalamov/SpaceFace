// SWARM-07 B1+B2 — the Brood presentation: the second population, instanced like the asteroid
// batch path (SWARM_EXPANSION §4 B1, §4 B2).
//
// The Brood are DESIGNED bodies, never camera-facing soft squares: each body is a faceted
// low-poly dart creature — three overlapping back plates, a belly keel and a pair of hot eye slits — drawn as
// ONE InstancedMesh so 400 bodies cost one draw call and per-frame buffer bytes. Families
// differ by silhouette stretch and colour (the family table's recipe). The attack language is
// drawn as designed telegraph instruments: the spitter's closing jaws, the acid pool it
// leaves, the charger's committed lane, the acid lob itself — every one reads BEFORE the
// hit it warns about. The sim (src/systems/swarmBrood.js) owns the flat typed arrays; this
// module writes only changed packed rows and retains any pending GPU ranges
// until the driver takes them.
//
// Accessibility: reduced motion drops the per-body idle bob — positions, headings, telegraphs
// and population stay exact.

import { clamp01 } from '../core/math.js';
import * as THREE from 'three';
import { createRowPublisher } from './dynamicBufferRanges.js';
import { SWARM_BROOD_MAX, SWARM_BROOD_FAMILIES, BROOD_SPITTER_SPLASH_RADIUS, BROOD_SPITTER_POOL_RADIUS,
  BROOD_SPITTER_WINDUP_S, BROOD_CHARGER_DASH_SPEED, BROOD_CHARGER_DASH_MAX_S, BROOD_CHARGER_WINDUP_S,
  BROOD_CASCADE_NONE, BROOD_CASCADE_PANIC, BROOD_CASCADE_AGGRESSION, BROOD_CASCADE_GRIEF,
  TENDRIL_SEG_MAX, TENDRIL_SEG_RADIUS } from '../data/swarmBrood.js';
import { SWARM_BROOD_LATE_FAMILIES, SWARM_BROOD_STRAINS } from '../data/swarmBroodLate.js';
import { SWARM_MACHINE_FAMILIES } from '../data/swarmMachine.js';
import { swarmBroodCharacterFor } from '../data/swarmCharacter.js';
import { circleHitRadius, corridorHalfWidth, dashReach } from '../combat/telegraphFootprint.js';

const DRAW_FAMILIES = SWARM_BROOD_FAMILIES.concat(SWARM_BROOD_LATE_FAMILIES, SWARM_MACHINE_FAMILIES);
const FAMILY_N = DRAW_FAMILIES.length;
const MACHINE_SET = new Set(SWARM_MACHINE_FAMILIES);
const TAU = Math.PI * 2;

function familyStretch(fam) {
  const drawn = fam >= 0 && fam < FAMILY_N ? DRAW_FAMILIES[fam] : null;
  if (drawn && Array.isArray(drawn.stretch)) return drawn.stretch;
  if (fam >= 0 && fam < FAMILY_STRETCH.length) return FAMILY_STRETCH[fam];
  return FAMILY_STRETCH[0];
}

// Per-family silhouette stretch over the shared dart body: the spitter runs fat, the charger
// long, the leecher low and wide — distinct moving silhouettes, one geometry.
const FAMILY_STRETCH = Object.freeze([
  Object.freeze([1.0, 1.0, 1.0]),     // mite
  Object.freeze([0.93, 1.35, 1.24]),  // spitter — broad acid sacs, unlike the round drifting seed
  Object.freeze([0.9, 1.25, 0.9]),    // spore_drift — a fat drifting seed
  Object.freeze([1.55, 0.85, 0.85]),  // charger
  Object.freeze([1.15, 1.45, 1.15]),  // lantern_cyst — a round lit bomb
  Object.freeze([0.8, 0.75, 1.35]),   // leecher
  Object.freeze([1.25, 0.7, 1.5]),    // glassback — a flat armored shell
  Object.freeze([1.9, 0.55, 0.65]),   // wake_eel — long ribbon
  Object.freeze([0.95, 1.5, 1.35]),   // bellows — a swelling sac
]);

// ---- inf-brood-cascade-flush — the pack's coupling finally reads -----------------------------
//
// The Bloom spine authors the coupling web ("faint green filaments join members within this
// radius; a node's death flares the web", bloomLadder.js) and the data contract on the cascade
// kinds names the duty ("published on the view; the renderer flushes the filaments on them") —
// yet the picture kept every body its calm family colour. The BLOOM pathology's authored
// cascades ran as motion only, and in a 200-body furball a pack scattering in panic and a pack
// feeding read identically until you have watched the motion for seconds.
//
// The honest reader is the filament flush the contract names, keyed to the view kind the sim
// already publishes (view.cascade):
//   PANIC — the web flares: bodies sweep hot pale acid green (the coupling lighting up as one
//           animal breaks), an urgent pulse with a per-body stagger so the flare waves through
//           the pack instead of recolouring it at once.
//   GRIEF — the pack cools: bodies sink toward a desaturated slate (mourning dimming around
//           the corpse), a slow breath.
//   NONE  — null: the caller's colours stay bit-identical to the unwired path.
// The flush rides the flock mesh only — the cascade windows arm cells, never Tendril segments.
// The aggression kind is wired: the sim publishes it when a relay/Queen hit arms the rush
// (swarmBrood relayHit → view.cascade), and its flush is the data contract's own words —
// "the Queen (or a relay) taking a hit turns every linked member on the player at once;
// the filaments flush red" (src/data/swarmBrood.js W-COUPLING).

/** The web's flare: pale-hot acid green — the coupling colour burning, not a new family voice. */
export const BROOD_FLUSH_PANIC_RGB = Object.freeze([0.86, 1.0, 0.68]);
/** The mourning slate: desaturated, cool — the pack dimming around its dead. */
export const BROOD_FLUSH_GRIEF_RGB = Object.freeze([0.3, 0.36, 0.33]);
/** The aggression flush: hot anger red — the authored "filaments flush red" on the rush. */
export const BROOD_FLUSH_AGGRESSION_RGB = Object.freeze([1.0, 0.3, 0.16]);

const FLUSH_PANIC_HZ = 1.8;      // the flare's urgent pulse
const FLUSH_GRIEF_PERIOD_S = 2.4; // the mourning breath
const FLUSH_AGGRESSION_HZ = 2.6; // the rush's hotter beat — angrier than the panic flare

/**
 * The filament flush for one body of the pack. Pure function of (kind, simTime, phase,
 * reducedMotion) — test-seam, no allocation (writes `out`). Returns null when no flush
 * owns the view kind (NONE, unknown), so callers keep their exact unwired colours.
 */
export function resolveBroodCascadeFlush(cascade, simTime, phase01, reducedMotion, out = null) {
  const t = Number.isFinite(simTime) ? simTime : 0;
  const ph = Number.isFinite(phase01) ? phase01 : 0;
  const rec = out || { weight: 0, r: 0, g: 0, b: 0 };
  if (cascade === BROOD_CASCADE_PANIC) {
    rec.r = BROOD_FLUSH_PANIC_RGB[0];
    rec.g = BROOD_FLUSH_PANIC_RGB[1];
    rec.b = BROOD_FLUSH_PANIC_RGB[2];
    // Reduced motion holds the flare at its floor weight — the coupling still reads,
    // nothing pulses. The stagger (phase01) waves the flare through the pack.
    rec.weight = reducedMotion
      ? 0.5
      : clamp01(0.5 + 0.18 * Math.sin((t * FLUSH_PANIC_HZ + ph * 0.35) * Math.PI * 2));
    return rec;
  }
  if (cascade === BROOD_CASCADE_AGGRESSION) {
    rec.r = BROOD_FLUSH_AGGRESSION_RGB[0];
    rec.g = BROOD_FLUSH_AGGRESSION_RGB[1];
    rec.b = BROOD_FLUSH_AGGRESSION_RGB[2];
    // The rush's read: a hotter, faster beat than the panic flare — the pack is one angry
    // animal charging you, not scattering. Same stagger law (the web lights up in a wave),
    // and reduced motion holds a steady anger floor, never silent.
    rec.weight = reducedMotion
      ? 0.45
      : clamp01(0.55 + 0.16 * Math.sin((t * FLUSH_AGGRESSION_HZ + ph * 0.5) * Math.PI * 2));
    return rec;
  }
  if (cascade === BROOD_CASCADE_GRIEF) {
    rec.r = BROOD_FLUSH_GRIEF_RGB[0];
    rec.g = BROOD_FLUSH_GRIEF_RGB[1];
    rec.b = BROOD_FLUSH_GRIEF_RGB[2];
    rec.weight = reducedMotion
      ? 0.4
      : clamp01(0.4 + 0.08 * Math.sin(t * (Math.PI * 2 / FLUSH_GRIEF_PERIOD_S) + ph * 2.1));
    return rec;
  }
  return null;
}

// Triangles gathered with a colour (and alpha) per corner. Non-indexed, so every face keeps its own normal.
function shapeBuilder(alpha) {
  const positions = [], colors = [];
  const n = alpha ? 4 : 3;
  function tri(...corners) {
    if (alpha) {
      // Keep the flight plane's upper face consistent across all marks.
      const [[ax, , az], [bx, , bz], [cx, , cz]] = corners;
      if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) corners.reverse();
    }
    for (const c of corners) {
      positions.push(c[0], c[1], c[2]);
      for (let i = 0; i < n; i++) colors.push(c[3 + Math.min(i, c.length - 4)]);
    }
  }
  function build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, n));
    geometry.computeVertexNormals();
    return geometry;
  }
  return { tri, quad: (a, b, c, d) => { tri(a, b, c); tri(a, c, d); }, build };
}

/**
 * The shared body: an armoured dart, nose on +X, up on +Y, in the XZ flight plane. Three plates overlap
 * down its back, each lit along its leading ridge and dark where it slides under the next, over a dark
 * keel, with two hot slits in the brow. A corner is [x, y, z, shade]; shade multiplies the family colour.
 */
function buildBroodBodyGeometry() {
  const { tri, build } = shapeBuilder(false);
  const plate = (front, ridge, wing) => {
    for (const side of [-1, 1]) {
      const tip = [wing[0], wing[1], side * wing[2], wing[3]];
      tri(front, ridge, tip);
      tri(ridge, [ridge[0] + 0.1, ridge[1] - 0.45, 0, 0.05], tip); // the lip, in its own shadow
    }
  };
  // A dark brow separates the paired hot blades from the broad family paint
  // on the shoulders. The trailing shell stays quiet even during a windup.
  plate([3.1, 0, 0, 0.82], [0.7, 1.15, 0, 0.14], [0.2, 0.2, 1.15, 0.12]);
  plate([1.3, 0.55, 0, 1.55], [-0.7, 1.05, 0, 0.34], [-1.1, 0.1, 2.3, 0.95]);
  plate([-0.2, 0.6, 0, 0.74], [-2.0, 0.3, 0, 0.22], [-1.9, 0, 1.05, 0.14]);
  for (const side of [-1, 1]) {
    const wing = [-1.1, 0.1, side * 2.3, 0.2];
    tri([3.1, 0, 0, 0.3], wing, [-0.4, -0.75, 0, 0.12]);
    tri([-2.0, 0, 0, 0.12], [-0.4, -0.75, 0, 0.12], wing);
    tri([2.52, 0.22, side * 0.10, 4.1], [0.95, 0.94, side * 0.13, 2.3], [0.94, 0.28, side * 0.77, 3.2]);
  }
  return build();
}

// Keep the nose and keel pinned. Open the shoulders for the tell and sweep
// them back for the pass. Move every copy of a corner (including the belly
// seam) together and light the new facets with their own normals.
function bindBroodPlates(mesh, capacity) {
  const g = mesh.geometry;
  const { position, normal } = g.attributes;
  g.morphTargetsRelative = true;
  g.morphAttributes.position = [];
  g.morphAttributes.normal = [];
  for (const open of [true, false]) {
    const target = new THREE.BufferGeometry();
    const out = position.clone();
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const span = Math.max(0, (Math.abs(z) - .8) / 1.5);
      const ridge = x < 0 && y > .5 ? 1 : 0;
      out.setXYZ(i, x + span * (open ? .62 : -.85),
        y + span * (open ? .83 : .39) + ridge * (open ? .54 : -.21),
        z * (1 + span * (open ? .19 : -.38)));
    }
    target.setAttribute('position', out);
    target.computeVertexNormals();
    const lit = target.attributes.normal;
    for (let j = 0; j < out.array.length; j++) {
      out.array[j] -= position.array[j];
      lit.array[j] -= normal.array[j];
    }
    g.morphAttributes.position.push(out);
    g.morphAttributes.normal.push(lit);
  }
  // Allocate against capacity once, before the first sparse publication.
  const sample = { morphTargetInfluences: new Float32Array(2) };
  mesh.count = capacity;
  mesh.setMorphAt(0, sample);
  mesh.count = 0;
  const current = new Float32Array(capacity);
  const seeds = new Float32Array(capacity).fill(NaN);
  const stamps = new Float64Array(capacity);
  let dirty = false;
  return {
    place(row, slot, family, phase, timer, seed, time, still) {
      const speed = family?.speed || 30;
      const cycle = time * (3.1 + speed * .083) + seed;
      let target = still || MACHINE_SET.has(family) ? 0
        : (.34 * Math.sin(cycle) + .085 * Math.sin(2 * cycle)) * (family?.id === 'glassback' ? .4 : 1);
      if (phase === 1) {
        const duration = family?.id === 'spitter' ? BROOD_SPITTER_WINDUP_S : BROOD_CHARGER_WINDUP_S;
        const wind = clamp01(1 - (timer || 0) / duration);
        target = still ? .65 : .32 + .68 * wind * wind * (3 - 2 * wind);
      } else if (phase === 2 || phase === 4) target = phase === 2 ? -1 : -.62;
      const dt = time - stamps[slot];
      const cut = still || dt < 0 || dt > .25 || seeds[slot] !== Math.fround(seed);
      const blend = cut ? 1 : -Math.expm1(-dt * (phase === 2 ? 42 : 17));
      const value = current[slot] + (target - current[slot]) * blend;
      current[slot] = value;
      stamps[slot] = time;
      seeds[slot] = seed;
      const weights = sample.morphTargetInfluences;
      weights[0] = Math.max(0, value);
      weights[1] = Math.max(0, -value);
      const data = mesh.morphTexture.image.data;
      const at = row * 3;
      if (data[at] !== 1 || data[at + 1] !== weights[0] || data[at + 2] !== weights[1]) {
        mesh.setMorphAt(row, sample);
        dirty = true;
      }
    },
    publish() {
      if (dirty) mesh.morphTexture.needsUpdate = true;
      dirty = false;
    },
  };
}

// Floor marks and beams are one stock material: the shape and its light are in the vertices.
function markMaterial(color, opacity, additive = false) {
  return new THREE.MeshBasicMaterial({
    color, opacity, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
    // Chase can dive below the attack plane. Each mark is a single sheet.
    side: THREE.DoubleSide, forceSinglePass: true,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/** Four jaws of teeth standing on the unit circle and biting inward, over the shadow of what is coming. */
function buildJawGeometry() {
  const { tri, build } = shapeBuilder(true);
  const at = (r, a, gain, alpha) => [r * Math.cos(a), 0, r * Math.sin(a), gain, gain, gain, alpha];
  for (let i = 0; i < 24; i++) {
    const a = i * TAU / 24;
    tri([0, 0, 0, 0, 0, 0, 0.62], at(0.8, a, 0, 0), at(0.8, a + TAU / 24, 0, 0));
  }
  for (let jaw = 0; jaw < 4; jaw++) {
    [0.12, 0.26, 0.42, 0.26, 0.12].forEach((bite, i) => {
      const a = (jaw + 0.5) * TAU / 4 + (i - 2) * 0.17;
      const root = [at(1, a - 0.07, 1.2, 1), at(1, a + 0.07, 0.5, 0.95)];
      const tip = at(1 - bite, a, 0.22, 0.5);
      const spine = at(1 - bite * 0.3, a, 1.7, 1);
      tri(root[0], spine, tip); tri(root[1], spine, tip); tri(root[0], root[1], spine);
    });
  }
  return build();
}

/** Deck eaten by acid: a black pit with a chewed lip, bubbles standing in it, wet and bright to the true edge. */
function buildPoolGeometry() {
  const { tri, quad, build } = shapeBuilder(true);
  const N = 40;
  const chew = a => Math.sin(a * 3 + 0.7) + 0.7 * Math.sin(a * 7 + 2) + 0.5 * Math.sin(a * 13);
  const bands = [ // radius, how far the chew moves it, colour, alpha
    [0.4, 0.05, 0.004, 0.02, 0.006, 0.94],
    [0.74, 0.06, 0.012, 0.09, 0.02, 0.92],
    [0.84, 0.05, 0.05, 0.3, 0.03, 0.88],
    [0.95, 0, 0.09, 0.46, 0.05, 0.86],
    [1, 0, 0.36, 1.15, 0.16, 0.95],
  ];
  const at = (band, i) => {
    const [r, move, red, green, blue, alpha] = bands[band];
    const a = i * TAU / N, wet = 0.62 + 0.4 * Math.sin(a * 2 + band * 0.5) + 0.13 * chew(a * 2);
    const radius = r + move * chew(a);
    return [radius * Math.cos(a), 0, radius * Math.sin(a), red * wet, green * wet, blue * wet, alpha];
  };
  for (let i = 0; i < N; i++) {
    tri([0, 0, 0, 0.002, 0.012, 0.004, 0.94], at(0, i), at(0, i + 1));
    for (let b = 1; b < bands.length; b++) quad(at(b - 1, i), at(b, i), at(b, i + 1), at(b - 1, i + 1));
  }
  for (const [x, z, r] of [[-0.3, 0.12, 0.13], [0.22, -0.34, 0.1], [0.1, 0.38, 0.15], [0.46, 0.16, 0.08],
    [-0.12, -0.5, 0.07], [-0.52, -0.2, 0.09], [0.02, -0.06, 0.06]]) {
    const top = [x - r * 0.3, 0.1, z - r * 0.35, 0.75, 1.5, 0.35, 1];
    for (let i = 0; i < 8; i++) {
      const rim = k => [x + r * Math.cos(k * TAU / 8), 0.1, z + r * Math.sin(k * TAU / 8), 0.03, 0.3, 0.04, 0.95];
      tri(top, rim(i), rim(i + 1));
    }
  }
  return build();
}

/** A unit strip along +X: hazard teeth raked forward down both edges, chevrons down the middle, dying out ahead. */
function buildLaneGeometry() {
  const { tri, quad, build } = shapeBuilder(true);
  const fade = x => 1 - 0.68 * (x + 0.5);
  const at = (x, z, gain, alpha) => [x, 0, z, gain, gain, gain, alpha * fade(x)];
  quad(at(-0.5, -0.5, 0.12, 0.6), at(0.5, -0.5, 0.05, 0.3), at(0.5, 0.5, 0.05, 0.3), at(-0.5, 0.5, 0.12, 0.6));
  for (let i = 0; i < 16; i++) {
    const x = -0.5 + i / 16;
    for (const side of [-0.5, 0.5]) {
      tri(at(x, side, 0.5, 0.95), at(x + 0.036, side, 1.1, 1), at(x + 0.052, side * 0.66, 0.3, 0.7));
    }
  }
  for (let i = 0; i < 8; i++) {
    const x = -0.44 + i / 8.4;
    for (const side of [-0.24, 0.24]) {
      quad(at(x + 0.03, 0, 1.35, 1), at(x + 0.055, 0, 0.45, 0.9), at(x + 0.025, side, 0.12, 0.6), at(x, side, 0.6, 0.8));
    }
  }
  return build();
}

/** A unit strip along +X with a hot core and cooler shoulders, knotted along its length like a chain. */
function buildBladeGeometry() {
  const { quad, build } = shapeBuilder(true);
  const across = [[-0.5, 0.3], [-0.16, 0.7], [0, 1.6], [0.16, 0.7], [0.5, 0.3]];
  const at = (i, j) => {
    const knot = i % 2 ? 1 : 0.5;
    return [i / 24 - 0.5, 0, across[j][0], across[j][1] * knot, across[j][1] * knot, across[j][1] * knot, 1];
  };
  for (let i = 0; i < 24; i++) for (let j = 1; j < across.length; j++) {
    quad(at(i, j - 1), at(i + 1, j - 1), at(i + 1, j), at(i, j));
  }
  return build();
}

/** A flung gob of acid: ribbed like the sac it came out of, bright on top. */
function buildLobGeometry() {
  const geometry = new THREE.IcosahedronGeometry(1.9, 1);
  const p = geometry.attributes.position, colors = [];
  for (let i = 0; i < p.count; i++) {
    const rib = Math.abs(Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 2.5));
    p.setXYZ(i, p.getX(i) * (0.7 + 0.5 * rib), p.getY(i), p.getZ(i) * (0.7 + 0.5 * rib));
    const shade = 0.25 + 1.1 * (1 - rib);
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// Footprint = damage query (packet 02). The engine's splash / pool / dash queries and these drawn
// footprints call the SAME functions (combat/telegraphFootprint.js) with the engine's published
// victim radius, so a marker's rim IS where the hurt starts.
const DEFAULT_VICTIM_RADIUS = 6; // the engine's own default before a victim is cached

function victimRadiusOf(view) {
  const r = view && view.victimRadius;
  return Number.isFinite(r) && r > 0 ? r : DEFAULT_VICTIM_RADIUS;
}

/** World radius of the spitter's splash marker at impact. */
export function spitterFootprintRadius(view) {
  return circleHitRadius(BROOD_SPITTER_SPLASH_RADIUS, victimRadiusOf(view));
}

/** World radius of a lingering acid pool: constant over its life — the query does not shrink. */
export function poolFootprintRadius(view) {
  return circleHitRadius(BROOD_SPITTER_POOL_RADIUS, victimRadiusOf(view));
}

/** The charger's committed lane: half-width (the two radii touching) and reach (speed x max time). */
export function chargerLane(view, carrierRadius, out = {}) {
  out.halfWidth = corridorHalfWidth(carrierRadius, victimRadiusOf(view));
  out.reach = dashReach(BROOD_CHARGER_DASH_SPEED, BROOD_CHARGER_DASH_MAX_S);
  return out;
}

const RING_CAP = 32;
const LOB_MAX_ITER = 24; // = BROOD_LOB_MAX; lob slots are sparse
const POOL_CAP = 12;
const LINE_CAP = 32;
const LOB_CAP = 24;
const SEG_CAP = TENDRIL_SEG_MAX;

// The swarm has one body style and a few strain variants per family. Only
// cascade colour and pose depend on the live frame.
function familyAppearance(drawn, index) {
  const base = drawn ? drawn.radius / 2.4 * (swarmBroodCharacterFor(drawn.id)?.drawScale || 1) : 1;
  const [x, y, z] = familyStretch(index);
  const tint = new THREE.Color().setRGB(...(drawn || DRAW_FAMILIES[0]).bodyColor);
  if (Array.isArray(drawn?.bodyEmissive) && (drawn.splits || drawn.births || MACHINE_SET.has(drawn))) {
    tint.lerp(new THREE.Color().setRGB(...drawn.bodyEmissive), drawn.births ? 0.55 : 0.45);
  }
  const colors = [tint];
  for (const strain of SWARM_BROOD_STRAINS) {
    colors.push(tint.clone().lerp(new THREE.Color().setRGB(...strain.tint), 0.72));
  }
  // Match the committed source to its acid jaws or amber lane, retaining
  // the strain beneath. Cache the two states so a held tell never pulses.
  const heat = drawn?.repairs || drawn?.assembles ? new THREE.Color(.18, .8, 1.55)
    : drawn?.id === 'spitter' ? new THREE.Color(0.38, 1.55, 0.29)
    : drawn?.id === 'charger' || drawn?.formation ? new THREE.Color(1.65, 0.59, 0.06) : null;
  const windup = heat && colors.map(baseColor => baseColor.clone().multiplyScalar(0.64).add(heat));
  return { drawn, sx: base * x, sy: base * y, sz: base * z, colors, windup };
}

const APPEARANCES = DRAW_FAMILIES.map(familyAppearance);
const DEFAULT_APPEARANCE = familyAppearance(null, -1);
const SEG_FREE_COLOR = new THREE.Color(0.9, 0.42, 0.16);
const SEG_BODY_COLOR = new THREE.Color(0.42, 0.34, 0.18);

function createBatch(scene, name, geometry, material, capacity, order, colored = false) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = 'sf-swarm-' + name;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.count = 0;
  mesh.visible = false;
  scene.add(mesh);

  const matrices = mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const poses = createRowPublisher(matrices);
  const data = matrices.array;
  const colors = colored ? new Float32Array(capacity * 3) : null;
  if (colors) mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage);
  const tints = colored ? createRowPublisher(mesh.instanceColor) : null;

  // Every pose is a yaw and scale. Use the same half-angle operations as
  // Three's quaternion compose, leaving the identity matrix's fixed lanes alone.
  function place(i, x, y, z, yaw, sx, sy, sz) {
    const h = Math.sin(yaw * 0.5);
    const cos = 1 - h * (h + h);
    const sin = Math.cos(yaw * 0.5) * (h + h);
    const xx = Math.fround(cos * sx), xz = Math.fround((0 - sin) * sx);
    const zx = Math.fround((0 + sin) * sz), zz = Math.fround(cos * sz);
    x = Math.fround(x); y = Math.fround(y); z = Math.fround(z); sy = Math.fround(sy);
    const at = i * 16;
    if (data[at + 12] === x && data[at + 13] === y && data[at + 14] === z
        && data[at] === xx && data[at + 2] === xz && data[at + 5] === sy
        && data[at + 8] === zx && data[at + 10] === zz) return;
    data[at] = xx; data[at + 2] = xz; data[at + 5] = sy;
    data[at + 8] = zx; data[at + 10] = zz;
    data[at + 12] = x; data[at + 13] = y; data[at + 14] = z;
    poses.mark(i);
  }

  function tint(i, color) {
    const at = i * 3;
    const r = Math.fround(color.r), g = Math.fround(color.g), b = Math.fround(color.b);
    if (colors[at] === r && colors[at + 1] === g && colors[at + 2] === b) return;
    colors[at] = r; colors[at + 1] = g; colors[at + 2] = b;
    tints.mark(i);
  }

  function publish(count) {
    mesh.count = count;
    mesh.visible = count > 0;
    poses.flush();
    tints?.flush();
  }
  return { mesh, place, tint, publish };
}

// Only solid bodies cast onto the deck. The other batches are attack cues.
const bodiesByScene = new WeakMap();
export function broodBodiesForScene(scene) {
  return bodiesByScene.get(scene);
}

export function createBroodContactPass(scene, poolBucketFor, cast, contactStrength, minStrength, shadowOffset) {
  const broodClip = new THREE.Matrix4();
  const broodFrustum = new THREE.Frustum();
  const broodFootprint = new THREE.Sphere();
  // Brood bodies share a yaw-only mesh but stretch it differently per family.
  // Close off skylight right beneath each one, without a second projected
  // layer or a work-light lookup per insect. Test the receiving patch itself.
  return function mirrorBrood(camera, floorY) {
    const mesh = broodBodiesForScene(scene);
    if (!mesh?.visible || mesh.parent !== scene || !mesh.count) return;
    const bucket = poolBucketFor(mesh, 'brood');
    if (!bucket) return;
    broodClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    broodFrustum.setFromProjectionMatrix(broodClip, camera.coordinateSystem, camera.reversedDepth);
    const { span, minY } = bucket.box;
    const m = mesh.instanceMatrix.array;
    for (let at = 0; at < mesh.count * 16; at += 16) {
      const y = m[at + 13];
      if (!(y > floorY - 8)) continue;
      const sx2 = m[at] ** 2 + m[at + 2] ** 2;
      const sz2 = m[at + 8] ** 2 + m[at + 10] ** 2;
      const span2 = span * span * Math.max(sx2, sz2);
      // A latched body rises with its victim above the normal flight plane.
      const lift = Math.max(0, y + minY * m[at + 5]);
      const strength = contactStrength * span2 / (span2 + lift * lift);
      if (!(strength > minStrength)) continue;
      broodFootprint.center.set(m[at + 12], floorY + shadowOffset, m[at + 14]);
      broodFootprint.radius = Math.sqrt(span2);
      if (!broodFrustum.intersectsSphere(broodFootprint)) continue;
      cast(bucket, m, at, strength);
    }
  };
}

/** Read the engine's published view (schema spaceface.swarmBrood.v2). */
export function createBroodPresentation(scene, capacity = SWARM_BROOD_MAX) {
  const bodyGeo = buildBroodBodyGeometry();
  const body = createBatch(scene, 'brood', bodyGeo, new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.62, metalness: 0.18, vertexColors: true,
    emissive: new THREE.Color(0.22, 0.05, 0.02), emissiveIntensity: 0.25, side: THREE.DoubleSide,
  }), capacity, 2, true);
  const plates = bindBroodPlates(body.mesh, capacity);
  const jawGeo = buildJawGeometry();
  const jaws = createBatch(scene, 'brood-marks', jawGeo, markMaterial(0xffffff, 0.95), RING_CAP, 6, true);
  const acidTint = new THREE.Color(0x6cff9a), weldTint = new THREE.Color(0x6ae2ff);
  const weldSlots = new Uint16Array(RING_CAP);
  const acid = createBatch(scene, 'brood-pools', buildPoolGeometry(), markMaterial(0xffffff, 1), POOL_CAP, 5);
  const dash = createBatch(scene, 'brood-lanes', buildLaneGeometry(), markMaterial(0xff7a2e, 0.9), LINE_CAP, 5);
  const lobs = createBatch(scene, 'brood-lobs', buildLobGeometry(), new THREE.MeshStandardMaterial({
    color: 0x8affb0, emissive: new THREE.Color(0.15, 0.5, 0.2),
    emissiveIntensity: 0.5, vertexColors: true, roughness: 0.35,
  }), LOB_CAP, 3);
  const chain = createBatch(scene, 'tendril', buildBroodBodyGeometry(), new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.55, metalness: 0.22, vertexColors: true,
    emissive: new THREE.Color(0.18, 0.09, 0.03), emissiveIntensity: 0.3, side: THREE.DoubleSide,
  }), SEG_CAP, 2, true);
  const bladeGeo = buildBladeGeometry();
  const links = createBatch(scene, 'machine-links', bladeGeo, markMaterial(0x66e0ff, 0.6, true), LINE_CAP, 6);
  const beams = createBatch(scene, 'machine-beams', bladeGeo, markMaterial(0xffd28a, 0.9, true), LINE_CAP, 6);
  const auras = createBatch(scene, 'machine-auras', jawGeo, markMaterial(0x7a7cff, 0.55), RING_CAP, 5);
  const color = new THREE.Color();
  const flushScratch = { weight: 0, r: 0, g: 0, b: 0 };
  const lane = {};
  bodiesByScene.set(scene, body.mesh);

  function dispose() {
    if (bodiesByScene.get(scene) === body.mesh) bodiesByScene.delete(scene);
    for (const batch of [body, jaws, acid, dash, lobs, chain, links, beams, auras]) {
      scene.remove(batch.mesh);
      batch.mesh.dispose();
      batch.mesh.material.dispose();
    }
    for (const batch of [body, jaws, acid, dash, lobs, chain, links]) batch.mesh.geometry.dispose();
  }

  function writeRing(index, x, z, radius) {
    const r = Math.max(0.5, radius);
    jaws.place(index, x, 0.25, z, 0, r, 1, r);
    jaws.tint(index, acidTint);
  }

  function writeBeam(index, beam, angle, y, width) {
    beams.place(index, beam.x + Math.cos(angle) * beam.range * 0.5, y,
      beam.z + Math.sin(angle) * beam.range * 0.5, -angle, beam.range, 1, width);
  }

  function update(view, dt, opts = {}) {
    const simTime = Number.isFinite(opts.simTime) ? opts.simTime : 0;
    const reduced = opts.reducedMotion === true;
    const splash = spitterFootprintRadius(view);
    let written = 0, ringN = 0, laneN = 0, weldN = 0;
    if (view?.alive && view.aliveCount > 0) {
      const count = Math.min(view.cap, capacity);
      const victimY = Number.isFinite(view.victimY) ? view.victimY : 0;
      const { px, pz, heading, family, alive, phase, seedPhase, teleX, teleZ, timer, affix, cascade } = view;
      for (let i = 0; i < count; i++) {
        if (!alive[i]) continue;
        const bob = reduced ? 0 : Math.sin(simTime * 5.1 + seedPhase[i]) * 0.35;
        const { drawn, sx, sy, sz, colors, windup } = APPEARANCES[family[i]] || DEFAULT_APPEARANCE;
        // Sim headings turn +X toward +Z, opposite Three's positive Y rotation.
        const hostY = phase[i] === 4 /* BROOD_PHASE_LATCHED */ ? victimY : 0;
        body.place(written, px[i], hostY + 0.6 + bob, pz[i], -heading[i], sx, sy, sz);
        plates.place(written, i, drawn, phase[i], timer?.[i], seedPhase[i], simTime, reduced);
        const palette = phase[i] === 1 && windup ? windup : colors;
        const base = palette[affix?.[i]] || palette[0];
        const flush = cascade && cascade !== BROOD_CASCADE_NONE
          ? resolveBroodCascadeFlush(cascade, simTime, (seedPhase[i] % TAU) / TAU, reduced, flushScratch)
          : null;
        body.tint(written++, flush ? color.copy(base).lerp(flush, flush.weight) : base);

        // The committed attack is on this same row. Jaws close over the acid
        // landing or weld target, while a charge lane spans the damage query.
        if (phase[i] !== 1 || !drawn) continue;
        if (laneN < LINE_CAP && (drawn.id === 'charger' || drawn.formation)) {
          const dx = teleX[i] - px[i], dz = teleZ[i] - pz[i];
          const len = Math.sqrt(dx * dx + dz * dz);
          if (len > 1) {
            chargerLane(view, drawn.radius, lane);
            dash.place(laneN++, px[i] + (dx / len) * lane.reach * 0.5, 0.3,
              pz[i] + (dz / len) * lane.reach * 0.5, -Math.atan2(dz, dx), lane.reach, 1, lane.halfWidth * 2);
          }
        }
        if (ringN >= RING_CAP) continue;
        if (drawn.id === 'spitter') {
          const grow = 1 + 0.4 * clamp01(timer[i] / BROOD_SPITTER_WINDUP_S);
          writeRing(ringN++, teleX[i], teleZ[i], splash * grow);
        } else if ((drawn.repairs || drawn.assembles) && weldN < RING_CAP) weldSlots[weldN++] = i;
      }
    }
    plates.publish();
    body.publish(written);
    dash.publish(laneN);

    // Lobs outlive their shooters. A reflected lob keeps flying but loses its
    // target mark. Both lists retain their independent caps and sparse order.
    let lobN = 0;
    if (view?.lobCount > 0) {
      const n = Math.min(view.lobCount, LOB_CAP);
      for (let i = 0; i < LOB_MAX_ITER; i++) {
        if (!view.lobAlive[i]) continue;
        if (ringN < RING_CAP && !view.lobTurned[i]) writeRing(ringN++, view.lobTX[i], view.lobTZ[i], splash);
        if (lobN >= n) continue;
        const progress = view.lobTotal[i] > 0 ? Math.min(1, view.lobT[i] / view.lobTotal[i]) : 1;
        const height = Math.sin(Math.PI * progress) * 22;
        lobs.place(lobN++, view.lobX[i], 0.8 + height, view.lobZ[i], progress * Math.PI * 2, 1, 1, 1);
      }
    }
    // Give every acid landing first claim. Close two pairs of cyan teeth
    // along the actual welder-to-wreck span, never a damage radius on scrap.
    for (let j = 0; j < weldN && ringN < RING_CAP; j++) {
      const i = weldSlots[j], def = DRAW_FAMILIES[view.family[i]];
      const dx = view.teleX[i] - view.px[i], dz = view.teleZ[i] - view.pz[i];
      const reach = Math.hypot(dx, dz);
      const open = clamp01(view.timer[i] / (def.repairS || def.assembleS));
      // The four teeth sit at 45 degrees. Their centres straddle each end.
      jaws.place(ringN, view.px[i] + dx * .5, .38, view.pz[i] + dz * .5,
        reach > .1 ? -Math.atan2(dz, dx) : -view.heading[i], Math.max(7, reach * Math.SQRT1_2), 1, 2 + 3 * open);
      jaws.tint(ringN++, weldTint);
    }
    jaws.publish(ringN);
    lobs.publish(lobN);

    let poolN = 0;
    if (view?.poolCount > 0) {
      const r = poolFootprintRadius(view);
      for (let i = 0; i < POOL_CAP; i++) {
        const age = view.poolAge[i], ttl = view.poolTtl[i];
        if (!(ttl > 0) || age >= ttl) continue;
        acid.place(poolN++, view.poolX[i], 0.15, view.poolZ[i], i * 2.4 + (reduced ? 0 : age * 0.22), r, 1, r);
      }
    }
    acid.publish(poolN);

    let linkN = 0;
    if (Array.isArray(view?.links)) {
      for (const link of view.links) {
        if (linkN >= LINE_CAP) break;
        const dx = link.x2 - link.x1, dz = link.z2 - link.z1;
        const len = Math.sqrt(dx * dx + dz * dz);
        if (!(len > 1)) continue;
        links.place(linkN++, link.x1 + dx * 0.5, 0.5, link.z1 + dz * 0.5, -Math.atan2(dz, dx), len, 1, 1.6);
      }
    }
    links.publish(linkN);

    // A windup shows both arc edges. A live sweep follows the actual blade.
    let beamN = 0;
    if (Array.isArray(view?.beams)) {
      for (const beam of view.beams) {
        if (beamN >= LINE_CAP) break;
        if (!(beam.range > 0)) continue;
        if (beam.state === 0) {
          writeBeam(beamN++, beam, beam.a0, 0.35, 1.2);
          if (beamN < LINE_CAP) writeBeam(beamN++, beam, beam.a1, 0.35, 1.2);
        } else {
          const t = beam.total > 0 ? Math.min(1, beam.t / beam.total) : 1;
          // The sim adds beam.width to the hull radius. The strip spans -0.5 to +0.5.
          writeBeam(beamN++, beam, beam.a0 + (beam.a1 - beam.a0) * t, 0.45, Math.max(0.14, 2 * beam.width));
        }
      }
    }
    beams.publish(beamN);

    let auraN = 0;
    if (Array.isArray(view?.auras)) {
      for (const aura of view.auras) {
        if (auraN >= RING_CAP) break;
        auras.place(auraN++, aura.x, 0.3, aura.z, 0, aura.r, 1, aura.r);
      }
    }
    auras.publish(auraN);

    // A freed link burns hotter. Reduced motion drops only the tail sway.
    let segN = 0;
    if (view?.tendril && view.segAliveCount > 0 && view.segAlive) {
      const base = (view.segRadius || TENDRIL_SEG_RADIUS) / 2.4;
      for (let i = 0; i < SEG_CAP; i++) {
        if (!view.segAlive[i]) continue;
        const sway = reduced ? 0 : Math.sin(simTime * 6.4 + i * 0.9) * 0.28;
        chain.place(segN, view.segX[i], 0.7 + sway, view.segZ[i], view.segHeading ? -view.segHeading[i] : 0,
          base * 1.7, base * 0.8, base * 0.85);
        chain.tint(segN++, view.segLead[i] === view.segLeadFree ? SEG_FREE_COLOR : SEG_BODY_COLOR);
      }
    }
    chain.publish(segN);
    return written + ringN + poolN + laneN + lobN + segN + linkN + beamN + auraN > 0;
  }

  return {
    mesh: body.mesh, rings: jaws.mesh, pools: acid.mesh, lanes: dash.mesh, lobs: lobs.mesh,
    segs: chain.mesh, mlinks: links.mesh, mbeams: beams.mesh, mauras: auras.mesh,
    update, dispose,
  };
}
