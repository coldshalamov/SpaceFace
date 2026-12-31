// HAZARD-TOW-1 — the Arc Coil's picture: its body, the arcs crawling over its skin, the short sparks
// that jump toward whatever stands in its reach, and the discharge bolts (src/systems/hazardTotems.js owns the law).
//
// Render-only and read-only. It never writes entity.data or state; it listens to the sim's two
// events ('hazard:totemMode', 'hazard:arcDischarge') and draws.
//
//   * The package owns the body. Only charged arcs, sparks, induction neon and field
//     effects are attached here. The root follows the normal pose, tilt,
//     admission and culling path for loose bodies.
//   * Every arc program is drawn (degenerate, not culled) while loading so
//     the first discharge compiles nothing on glass.
//   * Arcs are discrete and readable: a jagged bolt, bright for ~110 ms, re-jagged twice (three
//     shapes), a fork off the middle on a charged hop, and a flash where it lands. The struck hull's
//     spark and flash come from combat's own damage receipt (HIT-FEEL-1's impact read), not here.
//   * With nothing in reach, charge stays on the drum.

import * as THREE from 'three';
import { faceRibbonEye } from '../ribbonFacing.js';
import { bindHazardOwner, sameHazardOwner } from './hazardVisualOwner.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { buildHazardKindVisual, updateHazardKindVisuals } from './hazardKindVisuals.js';
import { HAZARD_TOTEM_TAG, hazardTotemKind } from '../../data/hazardTotems.js';
import { buildInductionCrucibleVisual, updateInductionCrucibleVisuals } from './hazardFireVfx.js';
import { attachGravityFx, tickGravityFx, disposeGravityFx } from './hazardGravityVfx.js';
import { releaseGravityBend } from '../forceLanguage/flowEnvironment.js';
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

/** A spark at each end of the gap: off the drum, and off the hull it is reaching for. */
const FEELER_WU = 38;
const _targets = [];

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
    boltCore: additive(0xf4fbff, 1.0, across, 3.2),
    boltGlow: additive(look.arcGlow, 0.85, across, 1.6),
    crawl: additive(look.arcColor, 1.0, across, 2.2),
    flash: additive(0xbfe6ff, 1.0, radial, 2.4),
    flashDisc: geo(new THREE.CircleGeometry(1, 20)),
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
const _sideY = new Float32Array(32);
const across = { nx: 0, ny: 0, nz: 0 };

/**
 * Write a polyline as one continuous ribbon (mitred joints, no gaps), flat unless given an eye, starting
 * at quad `q0`; the height runs from y0 at the first point to y1 at the last. Returns the next quad.
 */
function writeStrip(geometry, q0, pts, count, halfWidth, y0, y1 = y0, eye = null) {
  const pos = geometry.attributes.position.array;
  const rise = (y1 - y0) / (count - 1);
  for (let i = 0; i < count; i++) {
    let nx = 0;
    let nz = 0;
    let slope = 0;
    for (let j = i - 1; j <= i; j++) {
      if (j < 0 || j >= count - 1) continue;
      const dx = pts[j * 2 + 2] - pts[j * 2];
      const dz = pts[j * 2 + 3] - pts[j * 2 + 1];
      const d = Math.hypot(dx, dz) || 1;
      nx += -dz / d;
      nz += dx / d;
      if (eye) slope += rise / d;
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
    let w = (halfWidth * taper) / cosHalf;
    let sx = nx / n, sy = 0, sz = nz / n;
    if (eye) {
      faceRibbonEye(across, sz, slope / n, -sx,
        eye.x - pts[i * 2], eye.y - (y0 + rise * i), eye.z - pts[i * 2 + 1], eye.mix);
      sx = across.nx; sy = across.ny; sz = across.nz;
      // Keep the same edge through a jag that doubles back across the sightline.
      if (i && sx * _side[i * 2 - 2] + sy * _sideY[i - 1] + sz * _side[i * 2 - 1] < 0) w = -w;
    }
    _side[i * 2] = sx * w;
    _sideY[i] = sy * w;
    _side[i * 2 + 1] = sz * w;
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
    pos[o] = ax + _side[i * 2]; pos[o + 1] = ya + _sideY[i]; pos[o + 2] = az + _side[i * 2 + 1];
    pos[o + 3] = ax - _side[i * 2]; pos[o + 4] = ya - _sideY[i]; pos[o + 5] = az - _side[i * 2 + 1];
    pos[o + 6] = bx + _side[i * 2 + 2]; pos[o + 7] = yb + _sideY[i + 1]; pos[o + 8] = bz + _side[i * 2 + 3];
    pos[o + 9] = bx - _side[i * 2 + 2]; pos[o + 10] = yb - _sideY[i + 1]; pos[o + 11] = bz - _side[i * 2 + 3];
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

export function buildArcCoilVisual(entity, root) {
  coreRoots.get(entity.id)?.root.userData.disposeOwned();
  const previous = coilRoots.get(entity.id);
  const handoff = previous && sameHazardOwner(previous, entity);
  if (previous && !handoff) previous.userData.disposeOwned();
  bindHazardOwner(root, entity);
  const s = shared();
  const kind = hazardTotemKind(entity.data[HAZARD_TOTEM_TAG]) || hazardTotemKind('arc');
  const r = Number(entity.radius) > 0 ? Number(entity.radius) : kind.radius;
  root.name = 'HazardArcCoil';
  // The drum stands on the Foundry deck: its foot sits 0.92 r under the body centre, so with the
  // floor law off (centre on the play plane) it hovers a hair over the deck, and with the law on
  // (centre at deck + 0.8 r) its foot is just inside it.
  const foot = -0.92 * r;
  const top = 0.5 * r;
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
  const ownedGeometries = [...crawls.map((m) => m.geometry), ...swirls.map((m) => m.geometry)];
  root.userData.kind = 'prop';
  root.userData.hazardTotem = kind.id;
  root.userData.hazardCoil = {
    entityId: entity.id, kind, r, top, foot, hull: null, bandMat: null, crawls, swirls, feelAt: 0, feelStep: 0,
    crawlNextAt: 0, crawlUntil: 0, crawlStep: 0, warmFrames: WARM_FRAMES,
    stormGateNow: NaN, stormGateReduced: false, suspended: false,
  };
  let disposed = false;
  root.userData.disposeOwned = () => {
    if (disposed) return;
    disposed = true;
    root.userData.hazardCoil.bandMat?.dispose();
    if (coilRoots.get(entity.id) === root) retireCoil(entity.id);
    for (const g of ownedGeometries) g.dispose();
  };
  canonicalizeObjectSurfaceProgramKeys(root);
  coilRoots.set(entity.id, root);
  // Dispose the outgoing geometry after registry transfer so live strikes survive.
  if (handoff && previous !== root) previous.userData.disposeOwned();
  return root;
}

function buildCoreVisual(entity, root) {
  coilRoots.get(entity.id)?.userData.disposeOwned();
  const previous = coreRoots.get(entity.id);
  const mode = previous && previous.kind === entity.data[HAZARD_TOTEM_TAG] && sameHazardOwner(previous.root, entity)
    ? modes.get(entity.id) : null;
  previous?.root.userData.disposeOwned();
  if (mode) modes.set(entity.id, mode);
  bindHazardOwner(root, entity);
  const heat = entity.data[HAZARD_TOTEM_TAG] === 'heat';
  root.name = heat ? 'HeatCore' : 'GravityCore';
  root.userData.kind = 'prop';
  root.userData.hazardTotem = heat ? 'heat' : 'gravity';
  const kind = heat ? 'heat' : 'gravity';
  const fx = heat ? attachHeatFx(root, entity) : attachGravityFx(root, entity);
  coreRoots.set(entity.id, { root, kind, fx });
  let disposed = false;
  root.userData.disposeOwned = () => {
    if (disposed) return;
    disposed = true;
    if (heat) disposeHeatFx(fx); else disposeGravityFx(fx);
    if (coreRoots.get(entity.id)?.root === root) { coreRoots.delete(entity.id); modes.delete(entity.id); }
  };
  return root;
}

/** Wrap the authored package boundary with the effects driven by this body. */
export function installHazardTotemVisuals(vf) {
  if (!vf || typeof vf.build !== 'function' || vf.__hazardTotemWrapped) return vf;
  const inner = vf.build.bind(vf);
  vf.build = (entity) => {
    if (!isHazardTotemEntity(entity)) return inner(entity);
    const special = buildHazardKindVisual(entity);
    if (special) return special;
    const root = inner(entity);
    if (!root) return root;
    switch (entity.data[HAZARD_TOTEM_TAG]) {
      case 'arc': return buildArcCoilVisual(entity, root);
      case 'fire': return buildInductionCrucibleVisual(entity, root);
      case 'gravity':
      case 'heat': return buildCoreVisual(entity, root);
      default: return root;
    }
  };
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

function disconnect(id) {
  for (let i = queue.length - 1; i >= 0; i--) {
    if (id == null || queue[i].coilId === id) queue.splice(i, 1);
  }
  if (!fx) return;
  for (const b of fx.bolts) if (id == null || b.coilId === id) {
    b.until = 0;
    b.core.visible = b.glow.visible = false;
  }
  for (const f of fx.flashes) if (id == null || f.coilId === id) {
    f.until = 0;
    f.mesh.visible = false;
  }
}

function retireCoil(id) {
  coilRoots.delete(id);
  modes.delete(id);
  disconnect(id);
  if (!coilRoots.size && fx) fx.root.removeFromParent();
}

function bind(bus) {
  if (!bus || boundBus === bus) return;
  for (const off of unsubs) if (typeof off === 'function') off();
  unsubs = [];
  if (boundBus) { disconnect(); modes.clear(); }
  boundBus = bus;
  unsubs.push(bus.on('hazard:arcDischarge', (p) => {
    if (p && coilRoots.has(p.coilId) && Array.isArray(p.segments) && p.segments.length && queue.length < 16) queue.push(p);
  }));
  unsubs.push(bus.on('hazard:totemMode', (p) => {
    if (!p || (!coilRoots.has(p.coilId) && !coreRoots.has(p.coilId))) return;
    const old = modes.get(p.coilId);
    if (coilRoots.has(p.coilId) && (p.mode !== 'charged' || (old?.latched && !p.latched))) disconnect(p.coilId);
    if (p.mode !== 'charged' && p.mode !== 'dormant') { modes.delete(p.coilId); return; }
    const mode = { mode: p.mode, latched: !!p.latched, reachWu: Number(p.reachWu) || 0 };
    if (coreRoots.get(p.coilId)?.kind === 'gravity') {
      mode.load = Math.min(1, Math.max(0, Number(p.load) || 0));
      mode.inFlight = p.inFlight === true;
    }
    modes.set(p.coilId, mode);
  }));
  const reset = () => { disconnect(); modes.clear(); };
  unsubs.push(bus.on('game:started', reset));
  unsubs.push(bus.on('save:loaded', reset));
  unsubs.push(bus.on('sector:exit', reset));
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
      const core = new THREE.Mesh(ribbonGeometry(quads + 1), s.boltCore);
      for (const m of [glow, core]) { m.frustumCulled = false; m.renderOrder = 7; root.add(m); }
      bolts.push({ glow, core, until: 0, bornAt: 0, step: -1, seed: 0, ax: 0, az: 0, bx: 0, bz: 0, fork: false, coilId: null, path: new Float32Array(_main.length), head: -1 });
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
    fx = { root, bolts, flashes, warmFrames: WARM_FRAMES, eye: { x: 0, y: 0, z: 0, mix: 0 } };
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

function spawnBolt(f, payload, i, seg, now, thin = false) {
  const direct = (seg.hop || 0) === 0;
  const slot = f.bolts.find((b) => b.until <= now) || f.bolts.reduce((a, b) => (a.until < b.until ? a : b));
  slot.bornAt = now;
  slot.until = now + BOLT_LIFE_S;
  slot.step = -1;
  slot.seed = ((Number(payload.coilId) | 0) * 131 + (Number(payload.serial) | 0) * 17 + i) | 0;
  slot.ax = seg.ax;
  slot.az = seg.az;
  slot.bx = seg.bx;
  slot.bz = seg.bz;
  // In-ring bolts leave the core and drop to hull height; a chain hop runs body to body.
  slot.ay = direct ? BOLT_TOP_Y : BOLT_Y;
  slot.by = BOLT_Y;
  slot.fork = !direct && payload.charged === true;
  slot.charged = payload.charged === true;
  slot.thin = thin;
  slot.coilId = payload.coilId;
  slot.head = -1;
}

function spawnFlash(f, coilId, x, z, size, now) {
  const slot = f.flashes.find((s) => s.until <= now) || f.flashes[0];
  slot.bornAt = now;
  slot.until = now + FLASH_LIFE_S;
  slot.size = size;
  slot.coilId = coilId;
  slot.mesh.position.set(x, BOLT_Y + 0.5, z);
}

// Reserve the last core quad for the travelling double-exposure. Interpolate
// within one actual jag span so the hot section cannot bridge a corner.
const hot = new Float32Array(4);
function race(b, now, still, calm, eye) {
  const n = MAIN_POINTS - 1;
  const seed = hash01(b.seed, 0, 41);
  const head = still ? .65 + .1 * seed : Math.min(.999, (now - b.bornAt) / BOLT_LIFE_S * .94 + .05 * seed);
  if (head === b.head) return;
  b.head = head;
  const i = Math.floor(head * n);
  const t = head * n - i;
  const lo = Math.max(0, t - .48), hi = Math.min(1, t + .48);
  for (let k = 0; k < 2; k++) {
    const j = i * 2 + k, d = b.path[j + 2] - b.path[j];
    hot[k] = b.path[j] + d * lo;
    hot[k + 2] = b.path[j] + d * hi;
  }
  const dy = (b.by - b.ay) / n;
  writeStrip(b.core.geometry, n + FORK_POINTS - 1, hot, 2, b.thin ? 3 : calm ? 8 : 12,
    b.ay + dy * (i + lo), b.ay + dy * (i + hi), eye);
  b.core.geometry.attributes.position.needsUpdate = true;
}

function tickBolts(f, now, reduced, still, state) {
  const camera = state?.render?.camera?.position;
  const mix = camera && state.camera?.viewMix > 0 ? Math.min(1, state.camera.viewMix) : 0;
  const eye = mix ? f.eye : null;
  let changed = mix !== f.eye.mix;
  f.eye.mix = mix;
  if (eye) {
    // Bolt vertices are global, the render camera is relative to the floating origin.
    const x = camera.x - f.root.position.x, z = camera.z - f.root.position.z;
    changed ||= eye.x !== x || eye.y !== camera.y || eye.z !== z;
    eye.x = x; eye.y = camera.y; eye.z = z;
  }
  for (const b of f.bolts) {
    const live = b.until > now;
    if (!live) {
      if (f.warmFrames > 0 && b.step < 0) { b.glow.visible = true; b.core.visible = true; continue; }
      b.glow.visible = false; b.core.visible = false;
      continue;
    }
    b.glow.visible = true;
    b.core.visible = true;
    const step = reduced ? 0 : Math.min(2, Math.floor((now - b.bornAt) / BOLT_REJAG_S));
    if (step === b.step && !changed) { race(b, now, still, reduced, eye); continue; }
    b.step = step;
    const forkPts = jag(b.ax, b.az, b.bx, b.bz, b.seed, step, b.fork && !reduced);
    b.path.set(_main);
    b.head = -1;
    const y0 = b.ay, y1 = b.by;
    const glowW = b.thin ? 4 : b.charged ? 12 : 7;
    const coreW = b.thin ? 1.1 : b.charged ? 3 : 2;
    for (let layer = 0; layer < 2; layer++) {
      const mesh = layer ? b.core : b.glow, w = layer ? coreW : glowW;
      let q = writeStrip(mesh.geometry, 0, _main, MAIN_POINTS, w, y0, y1, eye);
      if (forkPts) q = writeStrip(mesh.geometry, q, _fork, forkPts, w * 0.6, y1, y1, eye);
      clearFrom(mesh.geometry, q);
      mesh.geometry.attributes.position.needsUpdate = true;
    }
    race(b, now, still, reduced, eye);
  }
}

function tickFlashes(f, now, reduced) {
  for (const s of f.flashes) {
    if (s.until <= now) {
      s.mesh.visible = f.warmFrames > 0;
      if (!s.mesh.visible) continue;
      s.mesh.scale.setScalar(0.0001);
      continue;
    }
    s.mesh.visible = true;
    const t = (now - s.bornAt) / FLASH_LIFE_S;
    s.mesh.scale.setScalar(Math.max(0.001, s.size * (reduced ? 0.46 : 0.6 + 0.8 * t)));
  }
}

/**
 * How far the coil reaches: it feels for each body in range in turn, a short spark off the drum and one off
 * the body toward it. What is out of range gets none.
 */
function feel(f, root, state, now, reduced) {
  const c = root.userData.hazardCoil;
  if (now < c.feelAt && c.feelAt - now < 2) return;
  const coil = state?.entities?.get?.(c.entityId), m = modes.get(c.entityId), charged = m?.mode === 'charged';
  c.feelStep += 1;
  c.feelAt = now + (reduced ? 0.9 : charged ? 0.13 : 0.42) * (0.7 + 0.6 * hash01(c.entityId, c.feelStep, 3));
  if (!coil?.pos || !state.entityList) return;
  const reach = m?.reachWu || c.kind[charged ? 'charged' : 'dormant'].reachWu;
  // It never strikes the pilot or his own, so it does not feel for them.
  const side = state.entities.get(state.playerId)?.team;
  _targets.length = 0;
  for (const body of state.entityList) {
    if ((body.type === 'ship' || body.type === 'drone') && body.alive !== false && body.team !== side
      && Math.hypot(body.pos.x - coil.pos.x, body.pos.z - coil.pos.z) <= reach) _targets.push(body);
  }
  if (!_targets.length) return;
  const body = _targets[c.feelStep % _targets.length];
  const dx = body.pos.x - coil.pos.x, dz = body.pos.z - coil.pos.z, d = Math.hypot(dx, dz) || 1;
  const nx = dx / d, nz = dz / d, from = c.r * 0.9, to = d - (body.radius || 8) * 0.6;
  _targets.length = 0;
  if (to <= from) return;
  const strike = { coilId: c.entityId, serial: c.feelStep, charged: false };
  const spark = (a, b, i) => spawnBolt(f, strike, i, { ax: coil.pos.x + nx * a, az: coil.pos.z + nz * a,
    bx: coil.pos.x + nx * b, bz: coil.pos.z + nz * b, hop: 1 }, now, true);
  if (to - from < FEELER_WU * 2) { spark(from, to, 0); return; }
  spark(from, from + FEELER_WU, 0);
  spark(to - FEELER_WU, to, 1);
}

const _crawlPts = new Float32Array(CRAWL_POINTS * 2);
const _swirlPts = new Float32Array(SWIRL_POINTS * 2);

function tickStorm(c, now, reduced) {
  const storm = (c.kind.look && c.kind.look.storm) || {};
  const swirls = c.swirls || [];
  const m = modes.get(c.entityId);
  const charged = !!(m && m.mode === 'charged');
  if (!charged) {
    for (const mesh of swirls) mesh.visible = false;
    return;
  }
  const tick = Math.floor(now * 20);
  const count = reduced ? 1 : Math.max(1, storm.swirlCount | 0 || swirls.length);
  // R030: every swirl write below is a pure function of (now, reduced) plus build constants
  // (entityId, r, foot, top, swirl count) that never change for this coil object, so a repeat
  // present at the same simNow with the same reduced flag would rewrite bit-identical floats
  // and bump position.version for nothing. Object.is keeps +0/-0 distinct (their float32 bits
  // differ); Number.isFinite keeps a NaN clock on the always-write path. Visibility is still
  // assigned on a gated frame.
  const gateHit = Number.isFinite(now) && Object.is(now, c.stormGateNow) && reduced === c.stormGateReduced;
  for (let i = 0; i < swirls.length; i++) {
    const mesh = swirls[i];
    if (i >= count) { mesh.visible = false; continue; }
    mesh.visible = true;
    if (gateHit) continue;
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
  }
  if (!gateHit) { c.stormGateNow = now; c.stormGateReduced = reduced; }
}

function tickCoil(root, now, reduced) {
  const c = root.userData.hazardCoil;
  if (!c) return;
  const m = modes.get(c.entityId);
  const charged = !!(m && m.mode === 'charged');
  // Core band: a slow breath dormant, a hot flicker charged.
  const breath = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now * (charged ? 9 : 2.2) + c.entityId);
  const glow = charged ? 1.8 + (reduced ? 0.3 : 0.9 * breath) : 0.55 + 0.35 * breath;
  // Clone only the luminous strip on admission. Charging this coil must not
  // light the other two coils that share its decoded material.
  const hull = root.userData.hull;
  if (hull && c.hull !== hull) {
    c.hull = hull;
    c.bandMat?.dispose();
    c.bandMat = null;
    hull.traverse(mesh => {
      if (c.bandMat || !mesh.material?.name?.includes('Cyan_core_band')) return;
      mesh.material = c.bandMat = cloneMaterialPreservingShaderHooks(mesh.material);
    });
  }
  if (c.bandMat) c.bandMat.emissiveIntensity = glow;
  // Crawling arcs: about once a second dormant, four times a second charged, each ~140 ms.
  if (reduced) {
    for (const mesh of c.crawls) mesh.visible = false;
  } else if (now >= c.crawlNextAt) {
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
  for (let k = 0; k < c.crawls.length; k++) {
    const mesh = c.crawls[k];
    if (!crawlOn || reduced) { mesh.visible = false; continue; }
    if (!mesh.visible) continue;
    // A leader strikes from one pole, briefly bridges, then burns off
    // from its source. Cut the existing index range without uploading it.
    const left = c.crawlUntil - now, age = (charged ? .12 : .15) - left - k * .019;
    const segments = CRAWL_POINTS - 1;
    const head = Math.ceil(segments * Math.min(1, Math.max(0, age / .042)));
    const tail = Math.floor(segments * Math.min(1, Math.max(0, 1 - left / .046)));
    mesh.geometry.setDrawRange(tail * 6, Math.max(0, head - tail) * 6);
  }
  tickStorm(c, reduced ? 0 : now, reduced);
  if (c.warmFrames > 0) c.warmFrames -= 1;
}

/**
 * Once per drawn frame, from the renderer's world pass. `host` is the renderer system (scene, bus,
 * frame membrane). Cheap when no coil exists: one map walk over an empty map.
 */
export function updateHazardTotemVisuals(host, simNow, dt, a11y) {
  if (!host || !host.scene) return;
  updateHazardKindVisuals(host, simNow, dt, a11y);
  updateInductionCrucibleVisuals(host, simNow, dt, a11y);
  bind(host.bus);
  if (coreRoots.size > 0) {
    const t = Number.isFinite(simNow) ? simNow : simClock + (Number(dt) || 0);
    const calm = !!(a11y && (a11y.reducedFlash || a11y.flashReduce || a11y.reducedMotion || a11y.motionReduce));
    for (const [id, c] of coreRoots) {
      if (!inScene(c.root, host.scene)) {
        if (!sameHazardOwner(c.root, host.state?.entities?.get(id))) c.root.userData.disposeOwned();
        else if (c.kind === 'gravity') releaseGravityBend(c.fx.bend);
        continue;
      }
      if (c.kind === 'heat') tickHeatFx(c.root, c.fx, modes.get(id), t, calm);
      else {
        c.fx.flowState = host.state;
        tickGravityFx(c.root, c.fx, modes.get(id), t, calm);
      }
    }
  }
  if (coilRoots.size === 0 && queue.length === 0) return;
  const scene = host.scene;
  const origin = host._frameMembrane ? host._frameMembrane.origin : null;
  const now = Number.isFinite(simNow) ? simNow : simClock + (Number(dt) || 0);
  simClock = now;
  const still = !!(a11y?.reducedMotion || a11y?.motionReduce);
  const reduced = still || !!(a11y?.reducedFlash || a11y?.flashReduce);
  let f = null;
  for (const [id, root] of coilRoots) {
    if (!inScene(root, scene)) {
      if (!sameHazardOwner(root, host.state?.entities?.get(id))) root.userData.disposeOwned();
      else {
        const coil = root.userData.hazardCoil;
        if (!coil.suspended || queue.length) disconnect(id);
        coil.suspended = true;
      }
      continue;
    }
    root.userData.hazardCoil.suspended = false;
    if (!f) {
      f = ensureFx(scene);
      placeInFrame(f.root, origin);
    }
    tickCoil(root, now, reduced);
    feel(f, root, host.state, now, reduced);
  }
  if (!f) { fx?.root.removeFromParent(); return; }
  while (queue.length) {
    const p = queue.shift();
    if (!coilRoots.has(p.coilId)) continue;
    for (let i = 0; i < p.segments.length; i++) {
      const seg = p.segments[i];
      if (![seg.ax, seg.az, seg.bx, seg.bz].every(Number.isFinite)) continue;
      spawnBolt(f, p, i, seg, now);
      spawnFlash(f, p.coilId, seg.bx, seg.bz, p.charged ? 16 : 12, now);
    }
    const root = coilRoots.get(p.coilId);
    if (root && root.userData.hazardCoil) root.userData.hazardCoil.crawlNextAt = now; // the skin answers the strike
  }
  tickBolts(f, now, reduced, still, host.state);
  tickFlashes(f, now, reduced);
  if (f.warmFrames > 0) f.warmFrames -= 1;
}

/** Test/diagnostic seam. */
export function hazardTotemVisualDiagnostics() {
  return {
    coils: coilRoots.size,
    liveBolts: fx ? fx.bolts.filter((b) => b.until > simClock).length : 0,
    bolts: fx ? fx.bolts.filter(b => b.until > simClock).map(({ ax, az, bx, bz, step, head }) =>
      ({ ax, az, bx, bz, step, head })) : [],
    junctions: fx ? fx.flashes.filter(s => s.until > simClock).map(({ mesh }) =>
      ({ x: mesh.position.x, z: mesh.position.z, width: mesh.scale.x })) : [],
    modes: Object.fromEntries(modes),
    warmFrames: fx ? fx.warmFrames : null,
  };
}
