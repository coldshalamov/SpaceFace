// HAZARD-TOW-1 — the Arc Coil's picture: its body, the arcs crawling over its skin, the reach ring
// while it is charged, and the discharge bolts (src/systems/hazardTotems.js owns the law).
//
// Render-only and read-only. It never writes entity.data or state; it listens to the sim's two
// events ('hazard:totemMode', 'hazard:arcDischarge') and draws.
//
//   * The body is the coil entity's own mesh: installHazardTotemVisuals() wraps the visual factory's
//     build() (outside the hero/authored overrides) so a body tagged data.hazardTotem gets this
//     procedural drum instead of the factory's fail-closed fallback. It rides the ordinary pose
//     pipeline (presented clock, floor-law height and tilt, culling) like any other loose body.
//   * Materials: the drum, windings and band are MeshStandardMaterial in the shared HULL role with
//     the illustrated lighting hook, the same family as every other procedural body. Arcs, the ring
//     and the hit flashes are additive MeshBasicMaterial. Every arc program is drawn (degenerate,
//     not culled) from the moment the first coil body is built — inside round planning, behind the
//     loading veil — so the first discharge compiles nothing on glass.
//   * Arcs are discrete and readable: a jagged bolt, bright for ~110 ms, re-jagged twice (three
//     shapes), a fork off the middle on a charged hop, and a flash where it lands. The struck hull's
//     spark and flash come from combat's own damage receipt (HIT-FEEL-1's impact read), not here.
//   * A towed coil is a storm you drag: while charged (and through the 2 s afterglow) helical arcs
//     revolve around the drum and short ground-strike arcs jump from it to the deck, the ring edge
//     and loose debris inside the reach, a few per second. Both are cosmetic, drawn from a hash of
//     the sim tick and the coil id, and add no damage. A tow with nothing in reach still reads hot.
//   * Cosmetic variation is a hash of (coil id, serial, step), never Math.random: two frames of the
//     same discharge always agree, and a reduced-motion player gets one steady bolt; reduced-flash
//     dims and slows the strikes.

import * as THREE from 'three';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from '../sharedMaterialRoles.js';
import { installIllustratedSurface, canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';
import { buildHazardKindVisual, updateHazardKindVisuals } from './hazardKindVisuals.js';
import { HAZARD_TOTEM_TAG, hazardTotemKind } from '../../data/hazardTotems.js';
import { buildFireBrazierVisual, updateFireBrazierVisuals } from './hazardFireVfx.js';
import { attachGravityFx, tickGravityFx, disposeGravityFx } from './hazardGravityVfx.js';
import { attachHeatFx, tickHeatFx, disposeHeatFx } from './hazardHeatVfx.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

const BOLT_LIFE_S = 0.11;
const BOLT_REJAG_S = 0.04;
const FLASH_LIFE_S = 0.14;
const BOLT_POOL = 28;
const FLASH_POOL = 20;
const WARM_FRAMES = 45;
const MAIN_POINTS = 9;
const FORK_POINTS = 4;
const CRAWL_POINTS = 6;
const SWIRL_POINTS = 7;
const BOLT_Y = 5;
const BOLT_TOP_Y = 14;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

function hash01(a, b, c) {
  let h = (Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x27d4eb2f, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 15) ^ Math.imul((c | 0) + 0x165667b1, 0x27d4eb2f), 0x2c1b3c6d) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// ---- shared materials and geometry (module-scoped, never disposed: a handful of tiny buffers) ----

function gradientTexture(radial) {
  const n = 64;
  const h = radial ? 64 : 1;
  const data = new Uint8Array(n * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < n; x++) {
      let k;
      if (radial) {
        const r = Math.hypot((x + 0.5) / n * 2 - 1, (y + 0.5) / h * 2 - 1);
        k = Math.pow(Math.max(0, 1 - r), 2.2);
      } else {
        // Across a ribbon: a hot centre that falls off softly to nothing at both edges.
        const v = Math.abs((x + 0.5) / n * 2 - 1);
        k = Math.pow(Math.max(0, 1 - v), 1.7);
      }
      const o = (y * n + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.round(255 * k);
      data[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, n, h, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  t.dispose = () => {};
  return t;
}

let _shared = null;
function shared() {
  if (_shared) return _shared;
  const look = hazardTotemKind('arc').look;
  const lit = (params) => {
    const m = stampSharedMaterialRole(new THREE.MeshStandardMaterial(params), SHARED_MATERIAL_ROLE.HULL);
    installIllustratedSurface(m);
    m.dispose = () => {};
    return m;
  };
  const across = gradientTexture(false);
  const radial = gradientTexture(true);
  // `hdr` lifts the colour past 1 so the bolt feeds the bloom like the rest of the game's energy
  // (toneMapped off: the value reaches the HDR target as written).
  const additive = (color, opacity, map = across, hdr = 1) => {
    const m = new THREE.MeshBasicMaterial({
      color, map, transparent: true, opacity, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, side: THREE.DoubleSide, fog: false,
    });
    if (hdr !== 1) m.color.multiplyScalar(hdr);
    m.forceSinglePass = true;
    m.dispose = () => {};
    return m;
  };
  const geo = (g) => { g.dispose = () => {}; return g; };
  _shared = {
    look,
    steel: lit({ color: look.bodyColor, roughness: 0.46, metalness: 0.82 }),
    steelDark: lit({ color: 0x15181c, roughness: 0.6, metalness: 0.7 }),
    copper: lit({ color: look.copperColor, roughness: 0.32, metalness: 0.92 }),
    ceramic: lit({ color: 0xd9d2c3, roughness: 0.38, metalness: 0.05 }),
    boltCore: additive(0xf4fbff, 1.0, across, 3.2),
    boltGlow: additive(look.arcGlow, 0.85, across, 1.6),
    crawl: additive(look.arcColor, 1.0, across, 2.2),
    flash: additive(0xbfe6ff, 1.0, radial, 2.4),
    ring: additive(look.arcGlow, 0.16, null),
    // Unit-scale geometry, scaled per coil radius.
    drum: geo(new THREE.CylinderGeometry(0.8, 0.86, 1, 28, 1)),
    flange: geo(new THREE.CylinderGeometry(0.98, 1.0, 1, 28, 1)),
    winding: geo(new THREE.TorusGeometry(0.84, 0.065, 8, 40)),
    bandRing: geo(new THREE.TorusGeometry(0.5, 0.05, 8, 48)),
    cap: geo(new THREE.CylinderGeometry(0.62, 0.7, 1, 24, 1)),
    stud: geo(new THREE.CylinderGeometry(0.07, 0.09, 1, 8, 1)),
    eye: geo(new THREE.CircleGeometry(0.17, 24)),
    well: geo(new THREE.CylinderGeometry(0.42, 0.42, 1, 32, 1)),
    flashDisc: geo(new THREE.CircleGeometry(1, 20)),
    rib: geo(new THREE.BoxGeometry(0.1, 1, 0.16)),
  };
  return _shared;
}

/** A writable ribbon buffer: up to `quads` flat quads (indexed, two triangles each, u across). */
function ribbonGeometry(quads) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(quads * 4 * 3);
  const uv = new Float32Array(quads * 4 * 2);
  const idx = new Uint16Array(quads * 6);
  for (let q = 0; q < quads; q++) {
    const v = q * 4;
    idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], q * 6);
    uv.set([0, 0, 1, 0, 0, 1, 1, 1], q * 8);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

const _side = new Float32Array(32 * 2);

/**
 * Write a polyline as one continuous ribbon (mitred joints, no gaps), flat across in XZ, starting
 * at quad `q0`; the height runs from y0 at the first point to y1 at the last. Returns the next quad.
 */
function writeStrip(geometry, q0, pts, count, halfWidth, y0, y1 = y0) {
  const pos = geometry.attributes.position.array;
  for (let i = 0; i < count; i++) {
    let nx = 0;
    let nz = 0;
    for (let j = i - 1; j <= i; j++) {
      if (j < 0 || j >= count - 1) continue;
      const dx = pts[j * 2 + 2] - pts[j * 2];
      const dz = pts[j * 2 + 3] - pts[j * 2 + 1];
      const d = Math.hypot(dx, dz) || 1;
      nx += -dz / d;
      nz += dx / d;
    }
    const n = Math.hypot(nx, nz) || 1;
    // Mitre: widen at a bend so the ribbon keeps its width, capped so a hairpin cannot spike.
    let cosHalf = 1;
    if (i > 0 && i < count - 1) {
      const ax = pts[i * 2] - pts[i * 2 - 2];
      const az = pts[i * 2 + 1] - pts[i * 2 - 1];
      const la = Math.hypot(ax, az) || 1;
      cosHalf = Math.max(0.55, Math.abs((ax / la) * (nz / n) - (az / la) * (nx / n)));
    }
    // Taper both ends: the bolt reads as a strike, not a bar.
    const t = count > 1 ? i / (count - 1) : 0;
    const taper = i === 0 ? 0.5 : i === count - 1 ? 0.25 : 1 - 0.25 * t;
    const w = (halfWidth * taper) / cosHalf;
    _side[i * 2] = (nx / n) * w;
    _side[i * 2 + 1] = (nz / n) * w;
  }
  let q = q0;
  for (let i = 0; i < count - 1; i++) {
    const ya = y0 + (y1 - y0) * (i / (count - 1));
    const yb = y0 + (y1 - y0) * ((i + 1) / (count - 1));
    const ax = pts[i * 2];
    const az = pts[i * 2 + 1];
    const bx = pts[i * 2 + 2];
    const bz = pts[i * 2 + 3];
    const o = q * 12;
    pos[o] = ax + _side[i * 2]; pos[o + 1] = ya; pos[o + 2] = az + _side[i * 2 + 1];
    pos[o + 3] = ax - _side[i * 2]; pos[o + 4] = ya; pos[o + 5] = az - _side[i * 2 + 1];
    pos[o + 6] = bx + _side[i * 2 + 2]; pos[o + 7] = yb; pos[o + 8] = bz + _side[i * 2 + 3];
    pos[o + 9] = bx - _side[i * 2 + 2]; pos[o + 10] = yb; pos[o + 11] = bz - _side[i * 2 + 3];
    q++;
  }
  return q;
}

function clearFrom(geometry, q0) {
  const pos = geometry.attributes.position.array;
  pos.fill(0, q0 * 12);
}

const _main = new Float32Array(MAIN_POINTS * 2);
const _fork = new Float32Array(FORK_POINTS * 2);

/** Jag a segment into _main (and _fork when `fork`). Pure of (endpoints, seed, step). */
function jag(ax, az, bx, bz, seed, step, fork) {
  const len = Math.hypot(bx - ax, bz - az) || 1;
  const nx = -(bz - az) / len;
  const nz = (bx - ax) / len;
  const amp = Math.min(20, Math.max(4, len * 0.13));
  for (let i = 0; i < MAIN_POINTS; i++) {
    const t = i / (MAIN_POINTS - 1);
    const env = Math.sin(Math.PI * t);
    const off = (hash01(seed, step, i) * 2 - 1) * amp * env;
    _main[i * 2] = ax + (bx - ax) * t + nx * off;
    _main[i * 2 + 1] = az + (bz - az) * t + nz * off;
  }
  if (!fork) return 0;
  const k = 3 + Math.floor(hash01(seed, step, 97) * 3);
  const side = hash01(seed, step, 98) < 0.5 ? -1 : 1;
  const ang = Math.atan2(bz - az, bx - ax) + side * (0.5 + hash01(seed, step, 99) * 0.35);
  const flen = len * 0.26;
  _fork[0] = _main[k * 2];
  _fork[1] = _main[k * 2 + 1];
  for (let i = 1; i < FORK_POINTS; i++) {
    const t = i / (FORK_POINTS - 1);
    const off = (hash01(seed, step, 120 + i) * 2 - 1) * amp * 0.4;
    _fork[i * 2] = _fork[0] + Math.cos(ang) * flen * t - Math.sin(ang) * off;
    _fork[i * 2 + 1] = _fork[1] + Math.sin(ang) * flen * t + Math.cos(ang) * off;
  }
  return FORK_POINTS;
}

// ---- the coil body ------------------------------------------------------------------------------

/** True for a body the hazard owner spawned (its entity carries the kind tag). */
export function isHazardTotemEntity(entity) {
  return !!(entity && entity.data && typeof entity.data[HAZARD_TOTEM_TAG] === 'string');
}

const coilRoots = new Map(); // entity id -> root
const coreRoots = new Map(); // gravity / heat core entity id -> { root, kind, fx }: each kind is its own module

/** PURE-ish builder: the Arc Coil's drum, sized to the entity's collider. */
export function buildArcCoilVisual(entity) {
  const s = shared();
  const kind = hazardTotemKind(entity.data[HAZARD_TOTEM_TAG]) || hazardTotemKind('arc');
  const r = Number(entity.radius) > 0 ? Number(entity.radius) : kind.radius;
  const root = new THREE.Group();
  root.name = 'HazardArcCoil';
  // The drum stands on the Foundry deck: its foot sits 0.92 r under the body centre, so with the
  // floor law off (centre on the play plane) it hovers a hair over the deck, and with the law on
  // (centre at deck + 0.8 r) its foot is just inside it.
  const foot = -0.92 * r;
  const top = 0.5 * r;
  const h = top - foot;
  const add = (geo, mat, name, sx, sy, sz, y, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.scale.set(sx, sy, sz);
    m.position.y = y;
    m.rotation.x = rx;
    root.add(m);
    return m;
  };
  add(s.flange, s.steelDark, 'coil-foot', r, h * 0.12, r, foot + h * 0.06);
  add(s.drum, s.steel, 'coil-drum', r, h * 0.86, r, foot + h * 0.12 + h * 0.43);
  for (let i = 0; i < 3; i++) {
    add(s.winding, s.copper, `coil-winding-${i}`, r, r, r * 0.9, foot + h * (0.3 + i * 0.17), Math.PI / 2);
  }
  // Six steel ribs hold the windings: the drum reads as a machine from any heading.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const rib = add(s.rib, s.steelDark, `coil-rib-${i}`, r, h * 0.7, r, foot + h * 0.52);
    rib.position.x = Math.cos(a) * r * 0.86;
    rib.position.z = Math.sin(a) * r * 0.86;
    rib.rotation.y = -a;
  }
  add(s.cap, s.steelDark, 'coil-cap', r, h * 0.08, r, top - h * 0.04);
  // The core well: a dark recess the band rings and the eye sits in.
  add(s.well, s.steelDark, 'coil-core-well', r, 0.6, r, top + 0.1);
  // The core band: one blue-white ring on the top face, the thing the top-down camera reads.
  const bandMat = cloneMaterialPreservingShaderHooks(s.copper);
  bandMat.color.setHex(0x101820);
  bandMat.emissive = new THREE.Color(kind.look.coreColor);
  bandMat.emissiveIntensity = 0.9;
  bandMat.roughness = 0.25;
  bandMat.metalness = 0.4;
  installIllustratedSurface(bandMat);
  const band = add(s.bandRing, bandMat, 'coil-core-band', r, r, r, top + 0.4, Math.PI / 2);
  const eyeMat = cloneMaterialPreservingShaderHooks(bandMat);
  installIllustratedSurface(eyeMat);
  const eye = add(s.eye, eyeMat, 'coil-core-eye', r, r, r, top + 0.6, -Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const stud = add(s.stud, s.ceramic, `coil-insulator-${i}`, r, h * 0.16, r, top + h * 0.08);
    stud.position.x = Math.cos(a) * r * 0.82;
    stud.position.z = Math.sin(a) * r * 0.82;
  }
  // Two crawling arcs live on the skin (children: they ride the body).
  const crawls = [];
  for (let i = 0; i < 2; i++) {
    const g = ribbonGeometry(CRAWL_POINTS - 1);
    const m = new THREE.Mesh(g, s.crawl);
    m.name = `coil-crawl-${i}`;
    m.frustumCulled = false;
    m.renderOrder = 6;
    root.add(m);
    crawls.push(m);
  }
  // The storm: helical arcs that revolve up the drum while the coil is towed. Same additive and
  // geometry family as the crawls, so they are drawn (and linked) from the first coil build.
  const swirls = [];
  const swirlCount = Math.max(1, (kind.look.storm && kind.look.storm.swirlCount) || 3);
  for (let i = 0; i < swirlCount; i++) {
    const g = ribbonGeometry(SWIRL_POINTS - 1);
    const m = new THREE.Mesh(g, s.crawl);
    m.name = `coil-swirl-${i}`;
    m.frustumCulled = false;
    m.renderOrder = 6;
    m.visible = false;
    root.add(m);
    swirls.push(m);
  }
  // The reach ring: on the deck, shown while the coil is charged.
  const ringGeo = new THREE.RingGeometry(0.985, 1, 128);
  const ring = new THREE.Mesh(ringGeo, s.ring);
  ring.name = 'coil-reach-ring';
  ring.rotation.x = -Math.PI / 2;
  ring.frustumCulled = false;
  ring.renderOrder = 5;
  ring.visible = true; // warm; the first frames hide it unless charged
  root.add(ring);
  const ownedMaterials = [bandMat, eyeMat];
  const ownedGeometries = [ringGeo, ...crawls.map((m) => m.geometry), ...swirls.map((m) => m.geometry)];
  root.userData.kind = 'prop';
  root.userData.hazardTotem = kind.id;
  root.userData.generatedVisualProducer = 'visual-factory-procedural';
  root.userData.hazardCoil = {
    entityId: entity.id, kind, r, top, foot, band, eye, bandMat, eyeMat, crawls, swirls, ring,
    crawlNextAt: 0, crawlUntil: 0, crawlStep: 0, warmFrames: WARM_FRAMES,
    groundNextAt: 0, groundStep: 0,
  };
  root.userData.disposeOwned = () => {
    for (const m of ownedMaterials) m.dispose();
    for (const g of ownedGeometries) g.dispose();
  };
  canonicalizeObjectSurfaceProgramKeys(root);
  coilRoots.set(entity.id, root);
  return root;
}

/** A dense fractured neutron chunk, lit from within rather than a drawn range ring. */
function buildGravityCoreVisual(entity) {
  const heat = entity.data[HAZARD_TOTEM_TAG] === 'heat';
  const root = new THREE.Group();
  root.name = heat ? 'HeatCore' : 'GravityCore';
  const radius = Number(entity.radius) || 20;
  const geometry = new THREE.IcosahedronGeometry(radius, 1);
  const material = new THREE.MeshStandardMaterial({ color: heat ? 0x583022 : 0x141c2b, roughness: 0.48,
    metalness: 0.65, emissive: heat ? 0xff5810 : 0x102a42, emissiveIntensity: heat ? 1.4 : 0.65, flatShading: true });
  const body = new THREE.Mesh(geometry, material);
  body.scale.set(1, 0.78, 0.88);
  root.add(body);
  const light = new THREE.PointLight(heat ? 0xff7a25 : 0x6ad4ff, heat ? 700 : 300, heat ? 180 : 100);
  light.position.y = radius * 0.5;
  root.add(light);
  root.userData.kind = 'prop';
  root.userData.hazardTotem = heat ? 'heat' : 'gravity';
  root.userData.generatedVisualProducer = 'visual-factory-procedural';
  const kind = heat ? 'heat' : 'gravity';
  const fx = heat ? attachHeatFx(root, entity) : attachGravityFx(root, entity);
  coreRoots.set(entity.id, { root, kind, fx });
  root.userData.disposeOwned = () => {
    geometry.dispose(); material.dispose();
    if (heat) disposeHeatFx(fx); else disposeGravityFx(fx);
    if (coreRoots.get(entity.id)?.root === root) coreRoots.delete(entity.id);
  };
  return root;
}

/**
 * Wrap the live visual factory once, outside installVisualOverrides: a hazard body builds its own
 * drum, everything else goes to the factory untouched.
 */
export function installHazardTotemVisuals(vf) {
  if (!vf || typeof vf.build !== 'function' || vf.__hazardTotemWrapped) return vf;
  const inner = vf.build.bind(vf);
  vf.build = (entity) => (isHazardTotemEntity(entity)
    ? buildHazardKindVisual(entity) || (entity.data[HAZARD_TOTEM_TAG] === 'fire' ? buildFireBrazierVisual(entity)
      : (entity.data[HAZARD_TOTEM_TAG] === 'gravity' || entity.data[HAZARD_TOTEM_TAG] === 'heat') ? buildGravityCoreVisual(entity) : buildArcCoilVisual(entity))
    : inner(entity));
  vf.__hazardTotemWrapped = true;
  return vf;
}

// ---- per-frame presentation ----------------------------------------------------------------------

const modes = new Map();      // coil id -> { mode, latched, reachWu }
const queue = [];             // discharge payloads waiting for the next frame
let fx = null;                // scene-level root for bolts and flashes
let boundBus = null;
let unsubs = [];
let simClock = 0;

function bind(bus) {
  if (!bus || boundBus === bus) return;
  for (const off of unsubs) if (typeof off === 'function') off();
  unsubs = [];
  boundBus = bus;
  unsubs.push(bus.on('hazard:arcDischarge', (p) => {
    if (p && Array.isArray(p.segments) && p.segments.length && queue.length < 16) queue.push(p);
  }));
  unsubs.push(bus.on('hazard:totemMode', (p) => {
    if (p && p.coilId != null) modes.set(p.coilId, { mode: p.mode, latched: !!p.latched, reachWu: Number(p.reachWu) || 0 });
  }));
  const reset = () => { queue.length = 0; modes.clear(); if (fx) for (const b of fx.bolts) b.until = 0; };
  unsubs.push(bus.on('game:started', reset));
  unsubs.push(bus.on('save:loaded', reset));
}

function ensureFx(scene) {
  if (fx && fx.root.parent === scene) return fx;
  const s = shared();
  if (!fx) {
    const root = new THREE.Group();
    root.name = 'hazard_arc_fx';
    const bolts = [];
    for (let i = 0; i < BOLT_POOL; i++) {
      const quads = (MAIN_POINTS - 1) + (FORK_POINTS - 1);
      const glow = new THREE.Mesh(ribbonGeometry(quads), s.boltGlow);
      const core = new THREE.Mesh(ribbonGeometry(quads), s.boltCore);
      for (const m of [glow, core]) { m.frustumCulled = false; m.renderOrder = 7; root.add(m); }
      bolts.push({ glow, core, until: 0, bornAt: 0, step: -1, seed: 0, ax: 0, az: 0, bx: 0, bz: 0, fork: false, coilId: null, first: false });
    }
    const flashes = [];
    for (let i = 0; i < FLASH_POOL; i++) {
      const m = new THREE.Mesh(s.flashDisc, s.flash);
      m.rotation.x = -Math.PI / 2;
      m.frustumCulled = false;
      m.renderOrder = 7;
      m.scale.setScalar(0.0001);
      root.add(m);
      flashes.push({ mesh: m, bornAt: 0, until: 0, size: 10 });
    }
    fx = { root, bolts, flashes, warmFrames: WARM_FRAMES };
  }
  if (fx.root.parent) fx.root.parent.remove(fx.root);
  scene.add(fx.root);
  return fx;
}

function placeInFrame(root, origin) {
  const x = origin && Number.isFinite(origin.x) ? -origin.x : 0;
  const z = origin && Number.isFinite(origin.z) ? -origin.z : 0;
  if (root.position.x !== x || root.position.z !== z) {
    root.position.set(x, 0, z);
    root.updateMatrixWorld(true);
  }
}

function inScene(obj, scene) {
  let o = obj;
  while (o) { if (o === scene) return true; o = o.parent; }
  return false;
}

/** The coil's presented position in sim coordinates (its drawn mesh), or null. */
function coilSimPos(coilId, origin, scene) {
  const root = coilRoots.get(coilId);
  if (!root || !inScene(root, scene)) return null;
  _v.setFromMatrixPosition(root.matrixWorld);
  return { x: _v.x + (origin && Number.isFinite(origin.x) ? origin.x : 0), z: _v.z + (origin && Number.isFinite(origin.z) ? origin.z : 0) };
}

function spawnBolt(f, payload, i, seg, start, now) {
  const direct = (seg.hop || 0) === 0;
  const slot = f.bolts.find((b) => b.until <= now) || f.bolts.reduce((a, b) => (a.until < b.until ? a : b));
  slot.bornAt = now;
  slot.until = now + BOLT_LIFE_S;
  slot.step = -1;
  slot.seed = ((Number(payload.coilId) | 0) * 131 + (Number(payload.serial) | 0) * 17 + i) | 0;
  slot.ax = start ? start.x : seg.ax;
  slot.az = start ? start.z : seg.az;
  slot.bx = seg.bx;
  slot.bz = seg.bz;
  // In-ring bolts leave the core and drop to hull height; a chain hop runs body to body.
  slot.ay = direct ? BOLT_TOP_Y : BOLT_Y;
  slot.by = BOLT_Y;
  slot.fork = !direct && payload.charged === true;
  slot.charged = payload.charged === true;
  slot.ground = false;
}

/** A cosmetic ground-strike arc: coil skirt to deck, ring edge or a loose body. No damage. */
function spawnGroundStrike(f, coilId, step, from, to, now) {
  const slot = f.bolts.find((b) => b.until <= now) || f.bolts.reduce((a, b) => (a.until < b.until ? a : b));
  slot.bornAt = now;
  slot.until = now + 0.1;
  slot.step = -1;
  slot.seed = ((coilId | 0) * 977 + (step | 0) * 31 + 5) | 0;
  slot.ax = from.x;
  slot.az = from.z;
  slot.bx = to.x;
  slot.bz = to.z;
  slot.ay = BOLT_Y + 2;
  slot.by = to.y;
  slot.fork = false;
  slot.charged = false;
  slot.ground = true;
  spawnFlash(f, to.x, to.z, 8, now, to.y + 0.5);
}

function spawnFlash(f, x, z, size, now, y = BOLT_Y + 0.5) {
  const slot = f.flashes.find((s) => s.until <= now) || f.flashes[0];
  slot.bornAt = now;
  slot.until = now + FLASH_LIFE_S;
  slot.size = size;
  slot.mesh.position.set(x, y, z);
}

function tickBolts(f, now, reduced) {
  for (const b of f.bolts) {
    const live = b.until > now;
    if (!live) {
      if (f.warmFrames > 0) { b.glow.visible = true; b.core.visible = true; continue; }
      b.glow.visible = false; b.core.visible = false;
      continue;
    }
    b.glow.visible = true;
    b.core.visible = true;
    const step = reduced ? 0 : Math.min(2, Math.floor((now - b.bornAt) / BOLT_REJAG_S));
    if (step === b.step) continue;
    b.step = step;
    const forkPts = jag(b.ax, b.az, b.bx, b.bz, b.seed, step, b.fork && !reduced);
    const y0 = b.ay != null ? b.ay : (b.first ? BOLT_TOP_Y : BOLT_Y);
    const y1 = b.by != null ? b.by : BOLT_Y;
    const glowW = b.ground ? 5 : (b.charged ? 12 : 7);
    const coreW = b.ground ? 1.4 : (b.charged ? 3 : 2);
    for (const [mesh, w] of [[b.glow, glowW], [b.core, coreW]]) {
      let q = writeStrip(mesh.geometry, 0, _main, MAIN_POINTS, w, y0, y1);
      if (forkPts) q = writeStrip(mesh.geometry, q, _fork, forkPts, w * 0.6, y1);
      clearFrom(mesh.geometry, q);
      mesh.geometry.attributes.position.needsUpdate = true;
    }
  }
}

function tickFlashes(f, now) {
  for (const s of f.flashes) {
    if (s.until <= now) {
      s.mesh.visible = f.warmFrames > 0;
      if (!s.mesh.visible) continue;
      s.mesh.scale.setScalar(0.0001);
      continue;
    }
    s.mesh.visible = true;
    const t = (now - s.bornAt) / FLASH_LIFE_S;
    s.mesh.scale.setScalar(Math.max(0.001, s.size * (0.6 + 0.8 * t)));
  }
}

const _crawlPts = new Float32Array(CRAWL_POINTS * 2);
const _swirlPts = new Float32Array(SWIRL_POINTS * 2);

function rootSimPos(root, origin) {
  _w.setFromMatrixPosition(root.matrixWorld);
  return { x: _w.x + (origin && Number.isFinite(origin.x) ? origin.x : 0),
    z: _w.z + (origin && Number.isFinite(origin.z) ? origin.z : 0) };
}

// Ground strikes land on the deck plane, or on a resting body's foot just above it, never in mid air.
const GROUND_STRIKE_DECK_Y = FOUNDRY_FLOOR_TOP_Y + 0.6;
const GROUND_STRIKE_BODY_Y = FOUNDRY_FLOOR_TOP_Y + 2.4;

/**
 * Where a cosmetic ground strike lands: a loose body inside the ring when one is near, else a
 * point on the deck, else the ring's edge with some height (a wall read). Deterministic by
 * (coil id, strike index) — never Math.random.
 */
function groundStrikeTarget(c, state, reach, step) {
  const coil = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(c.entityId) : null;
  if (!coil || !coil.pos) return null;
  const r2 = reach * reach;
  if (state.entityList && hash01(c.entityId, step, 3) < 0.55) {
    let pick = null;
    let pickD = Infinity;
    for (let i = 0; i < state.entityList.length; i++) {
      const e = state.entityList[i];
      if (!e || e.alive === false || !e.pos || e.id === c.entityId) continue;
      if (e.type !== 'prop' && e.type !== 'asteroid' && e.type !== 'wreck' && e.type !== 'payload') continue;
      if (e.data && e.data.hazardTotem) continue;
      const dx = e.pos.x - coil.pos.x;
      const dz = e.pos.z - coil.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 900 || d2 > r2) continue;
      if (d2 < pickD) { pickD = d2; pick = e; }
    }
    if (pick && hash01(c.entityId, step, 4) < 0.8) return { x: pick.pos.x, z: pick.pos.z, y: GROUND_STRIKE_BODY_Y, deck: true };
  }
  const a = hash01(c.entityId, step, 5) * Math.PI * 2;
  const wall = hash01(c.entityId, step, 7) < 0.22;
  const storm = (c.kind.look && c.kind.look.storm) || {};
  const minF = Number(storm.groundStrikeMinWu) || 0.3;
  const maxF = Number(storm.groundStrikeMaxWu) || 0.92;
  const r = wall ? reach * 0.97 : reach * (minF + (maxF - minF) * hash01(c.entityId, step, 6));
  return { x: coil.pos.x + Math.cos(a) * r, z: coil.pos.z + Math.sin(a) * r, y: wall ? 16 : GROUND_STRIKE_DECK_Y, deck: !wall };
}

/** Draw the revolving storm on a towed coil: helical ribbons up the drum, ground strikes. */
function tickStorm(c, root, now, reduced, f, state, origin) {
  const storm = (c.kind.look && c.kind.look.storm) || {};
  const swirls = c.swirls || [];
  const m = modes.get(c.entityId);
  const charged = !!(m && m.mode === 'charged');
  if (!charged) {
    for (const mesh of swirls) mesh.visible = false;
    if (c.groundNextAt < now) c.groundNextAt = now + 0.15;
    return;
  }
  const tick = Math.floor(now * 20);
  const count = reduced ? 1 : Math.max(1, storm.swirlCount | 0 || swirls.length);
  for (let i = 0; i < swirls.length; i++) {
    const mesh = swirls[i];
    if (i >= count) { mesh.visible = false; continue; }
    const phase = reduced ? i * 2.1 : now * (1.25 + i * 0.34);
    const a0 = phase + i * 2.15 + c.entityId * 0.7;
    const span = 1.35 + 0.4 * i;
    const rr = c.r * (0.9 + 0.05 * Math.sin(now * 3.1 + i));
    for (let p = 0; p < SWIRL_POINTS; p++) {
      const t = p / (SWIRL_POINTS - 1);
      const a = a0 + span * t;
      const wob = 1 + (hash01(c.entityId, tick * 7 + i, p) - 0.5) * (reduced ? 0.08 : 0.18);
      _swirlPts[p * 2] = Math.cos(a) * rr * wob;
      _swirlPts[p * 2 + 1] = Math.sin(a) * rr * wob;
    }
    const y0 = c.foot + c.r * 0.12;
    const y1 = c.top + 1.2 + i * 0.5;
    const q = writeStrip(mesh.geometry, 0, _swirlPts, SWIRL_POINTS, reduced ? 0.55 : 0.95, y0, y1);
    clearFrom(mesh.geometry, q);
    mesh.geometry.attributes.position.needsUpdate = true;
    mesh.visible = true;
  }
  // Ground strikes: a few per second, each a short arc to the deck/ring edge/debris.
  if (!f || now < c.groundNextAt) return;
  c.groundStep += 1;
  const perS = Math.max(0.6, Number(storm.groundStrikesPerS) || 4.2);
  c.groundNextAt = now + (1 / perS) * (0.55 + 0.9 * hash01(c.entityId, c.groundStep, 2)) * (reduced ? 2.2 : 1);
  const reach = (m && m.reachWu) || c.kind.charged.reachWu;
  const from = rootSimPos(root, origin);
  const to = groundStrikeTarget(c, state, reach, c.groundStep);
  if (from && to) {
    spawnGroundStrike(f, c.entityId, c.groundStep, from, to, now);
    // The strike that touches the plate or a body leaves its scorch there for the round.
    const marks = state && state.render && state.render.floorMarks;
    if (to.deck && marks && typeof marks.addStrikeScorch === 'function') marks.addStrikeScorch(to.x, to.z);
  }
}

function tickCoil(root, now, reduced, f, state, origin) {
  const c = root.userData.hazardCoil;
  if (!c) return;
  const m = modes.get(c.entityId);
  const charged = !!(m && m.mode === 'charged');
  // Core band: a slow breath dormant, a hot flicker charged.
  const breath = 0.5 + 0.5 * Math.sin(now * (charged ? 9 : 2.2) + c.entityId);
  const glow = charged ? 1.8 + (reduced ? 0.3 : 0.9 * breath) : 0.55 + 0.35 * breath;
  c.bandMat.emissiveIntensity = glow;
  c.eyeMat.emissiveIntensity = glow * 1.3;
  // Reach ring: the floor under the coil, flat whatever the body's tilt, while charged.
  const ring = c.ring;
  const showRing = charged || c.warmFrames > 0;
  ring.visible = showRing;
  if (showRing) {
    const reach = (m && m.reachWu) || c.kind.charged.reachWu;
    root.updateWorldMatrix(true, false);
    root.matrixWorld.decompose(_v, _q, _s);
    const k = _s.x > 1e-6 ? 1 / _s.x : 1;
    _q.invert();
    ring.quaternion.copy(_q).multiply(_flat);
    ring.position.set(0, (FOUNDRY_FLOOR_TOP_Y + 1.5 - _v.y) * k, 0).applyQuaternion(_q);
    ring.scale.setScalar(reach * k);
  }
  // Crawling arcs: about once a second dormant, four times a second charged, each ~140 ms.
  if (now >= c.crawlNextAt) {
    c.crawlStep += 1;
    const period = charged ? 0.24 : 0.95;
    c.crawlNextAt = now + period * (0.7 + 0.6 * hash01(c.entityId, c.crawlStep, 7));
    c.crawlUntil = now + (charged ? 0.12 : 0.15);
    for (let k = 0; k < c.crawls.length; k++) {
      const mesh = c.crawls[k];
      if (!charged && k > 0) { mesh.visible = false; continue; }
      const a0 = hash01(c.entityId, c.crawlStep, 11 + k) * Math.PI * 2;
      const span = 0.7 + 0.9 * hash01(c.entityId, c.crawlStep, 21 + k);
      const rr = c.r * 0.9;
      for (let i = 0; i < CRAWL_POINTS; i++) {
        const t = i / (CRAWL_POINTS - 1);
        const a = a0 + span * t;
        const wob = 1 + (hash01(c.entityId, c.crawlStep * 7 + k, i) - 0.5) * 0.28;
        _crawlPts[i * 2] = Math.cos(a) * rr * wob;
        _crawlPts[i * 2 + 1] = Math.sin(a) * rr * wob;
      }
      const q = writeStrip(mesh.geometry, 0, _crawlPts, CRAWL_POINTS, charged ? 1.0 : 0.7, c.top + 1.2);
      clearFrom(mesh.geometry, q);
      mesh.geometry.attributes.position.needsUpdate = true;
      mesh.visible = true;
    }
  }
  const crawlOn = now < c.crawlUntil || c.warmFrames > 0;
  for (const mesh of c.crawls) if (!crawlOn) mesh.visible = false;
  tickStorm(c, root, now, reduced, f, state, origin);
  if (c.warmFrames > 0) c.warmFrames -= 1;
}

/**
 * Once per drawn frame, from the renderer's world pass. `host` is the renderer system (scene, bus,
 * frame membrane). Cheap when no coil exists: one map walk over an empty map.
 */
export function updateHazardTotemVisuals(host, simNow, dt, a11y) {
  if (!host || !host.scene) return;
  updateHazardKindVisuals(host, simNow, dt, a11y);
  updateFireBrazierVisuals(host, simNow, dt, a11y);
  bind(host.bus);
  if (coreRoots.size > 0) {
    const t = Number.isFinite(simNow) ? simNow : simClock + (Number(dt) || 0);
    const calm = !!(a11y && (a11y.reducedFlash || a11y.reducedMotion || a11y.motionReduce));
    for (const [id, c] of coreRoots) {
      if (!c.root.parent) continue;
      if (c.kind === 'heat') tickHeatFx(c.root, c.fx, modes.get(id), t, calm);
      else tickGravityFx(c.root, c.fx, modes.get(id), t, calm);
    }
  }
  if (coilRoots.size === 0 && queue.length === 0) return;
  const scene = host.scene;
  const origin = host._frameMembrane ? host._frameMembrane.origin : null;
  const now = Number.isFinite(simNow) ? simNow : simClock + (Number(dt) || 0);
  simClock = now;
  const reduced = !!(a11y && (a11y.reducedFlash || a11y.reducedMotion));
  const f = ensureFx(scene);
  placeInFrame(f.root, origin);
  for (const [id, root] of coilRoots) {
    if (!root.parent || !inScene(root, scene)) {
      // A detached root (the body was retired) is forgotten once its entity is gone.
      if (!root.userData.hazardCoilSeenDetached) root.userData.hazardCoilSeenDetached = now;
      else if (now - root.userData.hazardCoilSeenDetached > 5) coilRoots.delete(id);
      continue;
    }
    root.userData.hazardCoilSeenDetached = 0;
    tickCoil(root, now, reduced, f, host.state, origin);
  }
  while (queue.length) {
    const p = queue.shift();
    // Every in-ring bolt leaves from where the coil is DRAWN this frame, not where the sim was.
    const start = coilSimPos(p.coilId, origin, scene);
    for (let i = 0; i < p.segments.length; i++) {
      const seg = p.segments[i];
      if (![seg.ax, seg.az, seg.bx, seg.bz].every(Number.isFinite)) continue;
      const direct = (seg.hop || 0) === 0;
      spawnBolt(f, p, i, seg, direct ? start : null, now);
      spawnFlash(f, seg.bx, seg.bz, p.charged ? 16 : 12, now);
    }
    const root = coilRoots.get(p.coilId);
    if (root && root.userData.hazardCoil) root.userData.hazardCoil.crawlNextAt = now; // the skin answers the strike
  }
  tickBolts(f, now, reduced);
  tickFlashes(f, now);
  if (f.warmFrames > 0) f.warmFrames -= 1;
}

/** Test/diagnostic seam. */
export function hazardTotemVisualDiagnostics() {
  return {
    coils: coilRoots.size,
    liveBolts: fx ? fx.bolts.filter((b) => b.until > simClock).length : 0,
    modes: Object.fromEntries(modes),
    warmFrames: fx ? fx.warmFrames : null,
  };
}
