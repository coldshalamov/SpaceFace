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
// module only reads them and writes instance transforms. Zero per-frame allocation: the
// Matrix4/Color/Quaternion scratch is retained; instance buffers are allocated once at create.
//
// Accessibility: reduced motion drops the per-body idle bob — positions, headings, telegraphs
// and population stay exact.

import * as THREE from 'three';
import { SWARM_BROOD_FAMILIES, BROOD_SPITTER_SPLASH_RADIUS, BROOD_SPITTER_POOL_RADIUS,
  BROOD_SPITTER_WINDUP_S, BROOD_CHARGER_DASH_SPEED, BROOD_CHARGER_DASH_MAX_S,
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
  Object.freeze([1.05, 1.35, 1.1]),   // spitter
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

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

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
      // Floor marks are seen from above only: wind every face up, so one pass draws them.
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
  plate([3.1, 0, 0, 1.5], [0.7, 1.15, 0, 0.5], [0.2, 0.2, 1.15, 0.3]);
  plate([1.3, 0.55, 0, 1.3], [-0.7, 1.05, 0, 0.42], [-1.1, 0.1, 2.3, 0.75]);
  plate([-0.2, 0.6, 0, 1.1], [-2.0, 0.3, 0, 0.35], [-1.9, 0, 1.05, 0.3]);
  for (const side of [-1, 1]) {
    const wing = [-1.1, 0.1, side * 2.3, 0.2];
    tri([3.1, 0, 0, 0.3], wing, [-0.4, -0.75, 0, 0.12]);
    tri([-2.0, 0, 0, 0.12], [-0.4, -0.75, 0, 0.12], wing);
    tri([2.15, 0.52, side * 0.12, 4.5], [1.35, 0.92, side * 0.16, 3], [1.35, 0.62, side * 0.52, 3.6]);
  }
  return build();
}

// Floor marks and beams are one stock material: the shape and its light are in the vertices.
function markMaterial(color, opacity, additive = false) {
  return new THREE.MeshBasicMaterial({
    color, opacity, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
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
export function chargerLane(view, carrierRadius) {
  return {
    halfWidth: corridorHalfWidth(carrierRadius, victimRadiusOf(view)),
    reach: dashReach(BROOD_CHARGER_DASH_SPEED, BROOD_CHARGER_DASH_MAX_S),
  };
}

const RING_CAP = 32;
const LOB_MAX_ITER = 24; // = BROOD_LOB_MAX; lob slots are sparse
const POOL_CAP = 12;
const LINE_CAP = 32;
const LOB_CAP = 24;
const SEG_CAP = TENDRIL_SEG_MAX;

/**
 * Create the presentation. Returns { mesh, update(view, dt, opts), dispose() }.
 * `update` reads the engine's published view (schema spaceface.swarmBrood.v2).
 */
export function createBroodPresentation(scene, capacity = 400) {
  const geometry = buildBroodBodyGeometry();
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.18,
    vertexColors: true,
    emissive: new THREE.Color(0.22, 0.05, 0.02),
    emissiveIntensity: 0.25, // more glow than this hides the plates
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.name = 'sf-swarm-brood';
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.renderOrder = 2;
  scene.add(mesh);

  // The attack language: the acid's landing mark (four jaws, not a circle: owner 2026-11-23), acid
  // pools, the charger's committed lane, and the acid in the air.
  const ringGeo = buildJawGeometry();
  const ringMat = markMaterial(0x6cff9a, 0.95);
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, RING_CAP);
  rings.name = 'sf-swarm-brood-marks';
  rings.frustumCulled = false;
  rings.renderOrder = 6;
  rings.count = 0;
  rings.visible = false;
  scene.add(rings);

  const poolGeo = buildPoolGeometry();
  const poolMat = markMaterial(0xffffff, 1);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, POOL_CAP);
  pools.name = 'sf-swarm-brood-pools';
  pools.frustumCulled = false;
  pools.renderOrder = 5;
  pools.count = 0;
  pools.visible = false;
  scene.add(pools);

  // The lane is as wide and as long as the dash's damage query, so the dodge is read off the floor.
  const lanes = new THREE.InstancedMesh(buildLaneGeometry(), markMaterial(0xff7a2e, 0.9), LINE_CAP);
  lanes.name = 'sf-swarm-brood-lanes';
  lanes.frustumCulled = false;
  lanes.renderOrder = 5;
  lanes.count = 0;
  lanes.visible = false;
  scene.add(lanes);

  const lobMat = new THREE.MeshStandardMaterial({
    color: 0x8affb0,
    emissive: new THREE.Color(0.15, 0.5, 0.2),
    emissiveIntensity: 0.5,
    vertexColors: true,
    roughness: 0.35,
  });
  const lobs = new THREE.InstancedMesh(buildLobGeometry(), lobMat, LOB_CAP);
  lobs.name = 'sf-swarm-brood-lobs';
  lobs.frustumCulled = false;
  lobs.renderOrder = 3;
  lobs.count = 0;
  lobs.visible = false;
  scene.add(lobs);

  // B3 — the Tendril's body: jointed knuckles on the same dart geometry, drawn on their own
  // instanced mesh so the chain reads as one animal, not as flock bodies. Attached links run
  // the worm's carapace tone; a freed link (its lead died — the Centipede split) burns hotter
  // so the player's counter is visible at a glance.
  const segMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.55,
    metalness: 0.22,
    vertexColors: true,
    emissive: new THREE.Color(0.18, 0.09, 0.03),
    emissiveIntensity: 0.3,
    side: THREE.DoubleSide,
  });
  const segs = new THREE.InstancedMesh(geometry, segMat, SEG_CAP);
  segs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  segs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SEG_CAP * 3), 3);
  segs.instanceColor.setUsage(THREE.DynamicDrawUsage);
  segs.name = 'sf-swarm-tendril';
  segs.frustumCulled = false;
  segs.count = 0;
  segs.visible = false;
  segs.renderOrder = 2;
  scene.add(segs);
  const SEG_BODY_COLOR = new THREE.Color(0.42, 0.34, 0.18);  // carapace bronze

  // The Machine's instruments, drawn in its own cold voice: shield links are cyan chains
  // on the pair, beam sweeps are hot blades, magnet auras are violet jaws.
  const bladeGeo = buildBladeGeometry();
  const mlinks = new THREE.InstancedMesh(bladeGeo, markMaterial(0x66e0ff, 0.6, true), LINE_CAP);
  mlinks.name = 'sf-swarm-machine-links';
  mlinks.frustumCulled = false;
  mlinks.renderOrder = 6;
  mlinks.count = 0;
  mlinks.visible = false;
  scene.add(mlinks);

  const mbeams = new THREE.InstancedMesh(bladeGeo, markMaterial(0xffd28a, 0.9, true), LINE_CAP);
  mbeams.name = 'sf-swarm-machine-beams';
  mbeams.frustumCulled = false;
  mbeams.renderOrder = 6;
  mbeams.count = 0;
  mbeams.visible = false;
  scene.add(mbeams);

  const mauras = new THREE.InstancedMesh(ringGeo, markMaterial(0x7a7cff, 0.55), RING_CAP);
  mauras.name = 'sf-swarm-machine-auras';
  mauras.frustumCulled = false;
  mauras.renderOrder = 5;
  mauras.count = 0;
  mauras.visible = false;
  scene.add(mauras);
  const SEG_FREE_COLOR = new THREE.Color(0.9, 0.42, 0.16);   // the freed link burns hotter

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const color = new THREE.Color();
  const splitTint = new THREE.Color();

  const FAMILY_COLORS = DRAW_FAMILIES.map((def) => color.clone().setRGB(
    def.bodyColor[0], def.bodyColor[1], def.bodyColor[2],
  ));
  // The character sheet's draw scale, resolved once per family at create: the per-body loop used
  // to linear-scan the 9-row SWARM_BROOD_CHARACTER table per live body per frame for a value that
  // never changes for a family. Same fallback (`|| 1`) the scan used.
  const FAMILY_CHAR_SCALE = DRAW_FAMILIES.map((def) => swarmBroodCharacterFor(def.id)?.drawScale || 1);
  // The strain marks: byte index → the strain's authored tint (swarmBroodLate.js). A marked
  // body burns pale-hot over its family's recipe — the cooked flesh reads before it pops.
  const STRAIN_TINTS = SWARM_BROOD_STRAINS.map((strain) => color.clone().setRGB(
    strain.tint[0], strain.tint[1], strain.tint[2],
  ));
  // The cascade flush's scratch (zero per-frame allocation): the target colour and the
  // pure layer's output record, both retained.
  const flushColor = new THREE.Color();
  const flushScratch = { weight: 0, r: 0, g: 0, b: 0 };

  function dispose() {
    for (const m of [mesh, rings, pools, lanes, lobs, segs, mlinks, mbeams, mauras]) {
      scene.remove(m);
      m.geometry.dispose(); // shared ones dispose twice, which is harmless
      m.material.dispose();
    }
  }

  /** The jaws scaled to a world radius, drawn at the marker's point. */
  function writeRing(index, x, z, radius, grow) {
    quat.identity();
    pos.set(x, 0.25, z);
    const r = Math.max(0.5, radius * grow);
    scl.set(r, 1, r);
    matrix.compose(pos, quat, scl);
    rings.setMatrixAt(index, matrix);
  }

  /**
   * @param {object} view the engine's published view (may be null/empty)
   * @param {number} dt frame seconds
   * @param {{simTime?:number, reducedMotion?:boolean}} opts
   * @returns {boolean} true when anything was drawn this frame
   */
  function update(view, dt, opts = {}) {
    void dt;
    const bodies = !!(view && view.alive && view.aliveCount > 0);
    if (!bodies) {
      mesh.count = 0;
      mesh.visible = false;
    }
    const simTime = Number.isFinite(opts.simTime) ? opts.simTime : 0;
    const reduced = opts.reducedMotion === true;

    // ---- bodies ------------------------------------------------------------------
    let written = 0;
    let chargersWinding = 0;
    if (bodies) {
      const count = Math.min(view.cap, capacity);
      const { px, pz, heading, family, alive, phase, seedPhase, teleX, teleZ } = view;
      for (let i = 0; i < count; i++) {
        if (!alive[i]) continue;
        const bob = reduced ? 0 : Math.sin(simTime * 5.1 + seedPhase[i]) * 0.35;
        // Simulation headings rotate +X toward +Z; Three's positive Y rotation does the opposite.
        quat.setFromAxisAngle(axis, -heading[i]);
        pos.set(px[i], 0.6 + bob, pz[i]);
        const fam = family[i];
        const drawn = fam >= 0 && fam < FAMILY_N ? DRAW_FAMILIES[fam] : null;
        // S6: the E1 draw scale lives on Lane F's character sheet (drawScale 1.5 — draw only,
        // the collision radius in swarmBrood.js never moves). Resolved per family at create.
        const charScale = drawn ? FAMILY_CHAR_SCALE[fam] : 1;
        const base = (drawn ? drawn.radius / 2.4 : 1) * charScale;
        const stretch = familyStretch(fam);
        scl.set(base * stretch[0], base * stretch[1], base * stretch[2]);
        matrix.compose(pos, quat, scl);
        mesh.setMatrixAt(written, matrix);
        const c = drawn ? FAMILY_COLORS[fam] : FAMILY_COLORS[0];
        color.copy(c);
        if (drawn && Array.isArray(drawn.bodyEmissive)
            && (drawn.splits || drawn.births || MACHINE_SET.has(drawn))) {
          splitTint.setRGB(drawn.bodyEmissive[0], drawn.bodyEmissive[1], drawn.bodyEmissive[2]);
          color.lerp(splitTint, drawn.births ? 0.55 : 0.45);
        }
        if (view.affix && view.affix[i] > 0) {
          const markTint = STRAIN_TINTS[view.affix[i] - 1];
          if (markTint) color.lerp(markTint, 0.72);
        }
        // inf-brood-cascade-flush: the coupling web's flush, keyed to the view kind the
        // engine publishes — panic flares the pack hot, grief cools it toward its dead.
        // No cascade live (or an unwired kind) leaves the colour exactly as it was.
        const flush = view.cascade && view.cascade !== BROOD_CASCADE_NONE
          ? resolveBroodCascadeFlush(view.cascade, simTime,
            (seedPhase[i] % TAU) / TAU, reduced, flushScratch)
          : null;
        if (flush) {
          flushColor.setRGB(flush.r, flush.g, flush.b);
          color.lerp(flushColor, flush.weight);
        }
        mesh.setColorAt(written, color);
        // The committed-pass telegraph: the lane down the committed bearing for the charger, and
        // for the formation drone's peel dive, which is the same law.
        if (phase[i] === 1 && chargersWinding < LINE_CAP && drawn && (drawn.id === 'charger' || drawn.formation)) {
          const dx = teleX[i] - px[i];
          const dz = teleZ[i] - pz[i];
          const len = Math.sqrt(dx * dx + dz * dz);
          if (len > 1) {
            const lane = chargerLane(view, drawn.radius);
            quat.setFromAxisAngle(axis, -Math.atan2(dz, dx));
            pos.set(px[i] + (dx / len) * lane.reach * 0.5, 0.3, pz[i] + (dz / len) * lane.reach * 0.5);
            scl.set(lane.reach, 1, lane.halfWidth * 2);
            matrix.compose(pos, quat, scl);
            lanes.setMatrixAt(chargersWinding, matrix);
            chargersWinding += 1;
          }
        }
        written += 1;
      }
    }
    mesh.count = written;
    mesh.visible = written > 0;
    if (written > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // ---- the attack language -------------------------------------------------------

    // Spitter marks close in as the acid comes.
    // The Machine's weld channels ride the same marker language: jaws on the wreck
    // tightening as the channel lands — the salvager's teleX tracks the remain it eats.
    let ringN = 0;
    if (bodies) {
      const count = Math.min(view.cap, capacity);
      const { alive, phase, family, teleX, teleZ, timer } = view;
      for (let i = 0; i < count && ringN < RING_CAP; i++) {
        if (!alive[i] || phase[i] !== 1) continue;
        const fam = family[i];
        if (!(fam >= 0 && fam < FAMILY_N)) continue;
        const drawn = DRAW_FAMILIES[fam];
        if (drawn.id === 'spitter') {
          // The jaws close in on the true splash and stand on it from the spit to the landing.
          writeRing(ringN, teleX[i], teleZ[i], spitterFootprintRadius(view), 1 + 0.4 * clamp01(timer[i] / BROOD_SPITTER_WINDUP_S));
          ringN += 1;
        } else if (drawn.repairs || drawn.assembles) {
          const channelS = drawn.repairs ? drawn.repairS : drawn.assembleS;
          const grow = 1 + 0.8 * clamp01(timer[i] / (channelS > 0 ? channelS : 3));
          writeRing(ringN, teleX[i], teleZ[i], 7, grow);
          ringN += 1;
        }
      }
    }
    // The acid is in the air: its mark stays down until it lands. A gob the pilot has turned is no threat.
    for (let i = 0; view && view.lobCount > 0 && i < LOB_MAX_ITER && ringN < RING_CAP; i++) {
      if (!view.lobAlive[i] || view.lobTurned[i]) continue;
      writeRing(ringN, view.lobTX[i], view.lobTZ[i], spitterFootprintRadius(view), 1);
      ringN += 1;
    }
    rings.count = ringN;
    rings.visible = ringN > 0;
    if (ringN > 0) rings.instanceMatrix.needsUpdate = true;

    // Acid pools: eaten deck, slowly turning as it works.
    let poolN = 0;
    if (view && view.poolCount > 0) {
      for (let i = 0; i < POOL_CAP; i++) {
        const age = view.poolAge[i];
        const ttl = view.poolTtl[i];
        if (!(ttl > 0) || age >= ttl) continue;
        quat.setFromAxisAngle(axis, i * 2.4 + (reduced ? 0 : age * 0.22));
        pos.set(view.poolX[i], 0.15, view.poolZ[i]);
        const r = poolFootprintRadius(view); // the acid query does not shrink as the pool cools
        scl.set(r, 1, r);
        matrix.compose(pos, quat, scl);
        pools.setMatrixAt(poolN, matrix);
        poolN += 1;
      }
    }
    pools.count = poolN;
    pools.visible = poolN > 0;
    if (poolN > 0) pools.instanceMatrix.needsUpdate = true;

    // Charger lanes.
    lanes.count = chargersWinding;
    lanes.visible = chargersWinding > 0;
    if (chargersWinding > 0) {
      lanes.instanceMatrix.needsUpdate = true;
    }

    // ---- the Machine's instruments ---------------------------------------------------
    // Shield links: one cyan line per live beam, linker to charge.
    let linkN = 0;
    if (view && Array.isArray(view.links)) {
      for (const link of view.links) {
        if (linkN >= LINE_CAP) break;
        const dx = link.x2 - link.x1;
        const dz = link.z2 - link.z1;
        const len = Math.sqrt(dx * dx + dz * dz);
        if (!(len > 1)) continue;
        quat.setFromAxisAngle(axis, -Math.atan2(dz, dx));
        pos.set(link.x1 + dx * 0.5, 0.5, link.z1 + dz * 0.5);
        scl.set(len, 1, 1.6);
        matrix.compose(pos, quat, scl);
        mlinks.setMatrixAt(linkN, matrix);
        linkN += 1;
      }
    }
    mlinks.count = linkN;
    mlinks.visible = linkN > 0;
    if (linkN > 0) mlinks.instanceMatrix.needsUpdate = true;

    // Beam instruments: a windup draws both arc edges as faint blades; a live sweep
    // draws the walking edge at full burn — the marker IS the segment the engine cuts.
    let beamN = 0;
    if (view && Array.isArray(view.beams)) {
      // Sim headings turn +X toward +Z, opposite Three's positive Y rotation.
      for (const beam of view.beams) {
        // A covered muzzle has no edge. Never submit a singular zero-scale matrix.
        if (!(beam.range > 0)) continue;
        if (beam.state === 0) {
          if (beamN < LINE_CAP) {
            quat.setFromAxisAngle(axis, -beam.a0);
            pos.set(beam.x + Math.cos(beam.a0) * beam.range * 0.5, 0.35,
              beam.z + Math.sin(beam.a0) * beam.range * 0.5);
            scl.set(beam.range, 1, 1.2);
            matrix.compose(pos, quat, scl);
            mbeams.setMatrixAt(beamN, matrix);
            beamN += 1;
          }
          if (beamN < LINE_CAP) {
            quat.setFromAxisAngle(axis, -beam.a1);
            pos.set(beam.x + Math.cos(beam.a1) * beam.range * 0.5, 0.35,
              beam.z + Math.sin(beam.a1) * beam.range * 0.5);
            scl.set(beam.range, 1, 1.2);
            matrix.compose(pos, quat, scl);
            mbeams.setMatrixAt(beamN, matrix);
            beamN += 1;
          }
          continue;
        }
        if (beamN >= LINE_CAP) break;
        const t = beam.total > 0 ? Math.min(1, beam.t / beam.total) : 1;
        const a = beam.a0 + (beam.a1 - beam.a0) * t;
        quat.setFromAxisAngle(axis, -a);
        pos.set(beam.x + Math.cos(a) * beam.range * 0.5, 0.45,
          beam.z + Math.sin(a) * beam.range * 0.5);
        scl.set(beam.range, 1, Math.max(0.14, beam.width));
        matrix.compose(pos, quat, scl);
        mbeams.setMatrixAt(beamN, matrix);
        beamN += 1;
      }
    }
    mbeams.count = beamN;
    mbeams.visible = beamN > 0;
    if (beamN > 0) mbeams.instanceMatrix.needsUpdate = true;

    // Magnet auras: the field your shots bend into.
    let auraN = 0;
    if (view && Array.isArray(view.auras)) {
      for (const aura of view.auras) {
        if (auraN >= RING_CAP) break;
        quat.identity();
        pos.set(aura.x, 0.3, aura.z);
        scl.set(aura.r, 1, aura.r);
        matrix.compose(pos, quat, scl);
        mauras.setMatrixAt(auraN, matrix);
        auraN += 1;
      }
    }
    mauras.count = auraN;
    mauras.visible = auraN > 0;
    if (auraN > 0) mauras.instanceMatrix.needsUpdate = true;

    // Acid lobs in flight: a dot on the arc, height keyed to flight progress.
    let lobN = 0;
    if (view && view.lobCount > 0) {
      const n = Math.min(view.lobCount, LOB_CAP);
      for (let i = 0; i < LOB_MAX_ITER && lobN < n; i++) {
        if (!view.lobAlive[i]) continue;
        const progress = view.lobTotal[i] > 0 ? Math.min(1, view.lobT[i] / view.lobTotal[i]) : 1;
        const height = Math.sin(Math.PI * progress) * 22;
        quat.setFromAxisAngle(axis, progress * Math.PI * 2);
        pos.set(view.lobX[i], 0.8 + height, view.lobZ[i]);
        scl.set(1, 1, 1);
        matrix.compose(pos, quat, scl);
        lobs.setMatrixAt(lobN, matrix);
        lobN += 1;
      }
    }
    lobs.count = lobN;
    lobs.visible = lobN > 0;
    if (lobN > 0) lobs.instanceMatrix.needsUpdate = true;

    // ---- B3: the Tendril's chain ----------------------------------------------------
    // Read-only over the published segment buffers: jointed darts on the same geometry,
    // stretched lengthwise into knuckles. A freed link (SEG_LEAD_FREE) tints hot — the
    // Centipede split made visible. Reduced motion drops the tail sway only.
    let segN = 0;
    if (view && view.tendril && view.segAliveCount > 0 && view.segAlive) {
      const freeLead = view.segLeadFree;
      const base = (view.segRadius || TENDRIL_SEG_RADIUS) / 2.4;
      for (let i = 0; i < SEG_CAP && segN < SEG_CAP; i++) {
        if (!view.segAlive[i]) continue;
        const sway = reduced ? 0 : Math.sin(simTime * 6.4 + i * 0.9) * 0.28;
        quat.setFromAxisAngle(axis, view.segHeading ? -view.segHeading[i] : 0);
        pos.set(view.segX[i], 0.7 + sway, view.segZ[i]);
        // The knuckle: longer than the dart, narrower — one link of a worm, not a ship.
        scl.set(base * 1.7, base * 0.8, base * 0.85);
        matrix.compose(pos, quat, scl);
        segs.setMatrixAt(segN, matrix);
        color.copy(view.segLead[i] === freeLead ? SEG_FREE_COLOR : SEG_BODY_COLOR);
        segs.setColorAt(segN, color);
        segN += 1;
      }
    }
    segs.count = segN;
    segs.visible = segN > 0;
    if (segN > 0) {
      segs.instanceMatrix.needsUpdate = true;
      if (segs.instanceColor) segs.instanceColor.needsUpdate = true;
    }

    return written > 0 || ringN > 0 || poolN > 0 || chargersWinding > 0 || lobN > 0 || segN > 0
      || linkN > 0 || beamN > 0 || auraN > 0;
  }

  return { mesh, rings, pools, lanes, lobs, segs, mlinks, mbeams, mauras, update, dispose };
}

