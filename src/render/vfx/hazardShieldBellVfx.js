// Shield Bell presentation: the bell itself, and the bubble drawn the way the brief calls it — as a
// sheet of surface where a shot is stopped, never as a ring or a shell around anything. A pilot
// reads the bubble by what dies on it: each stopped contact lights one curved patch of the surface
// at the contact, facing back along the shot, and it fades. The bell's core is lit while its pool
// stands and dark while it is overloaded, so "is it up?" is answered by the body alone.
//
// Render-only and read-only. It is told by the shield's own receipts, nothing else:
// 'shieldPylon:contact' (the pylon's contact receipt, which a bell's bubble emits too, carrying
// `bellId`, the contact point and the surface normal) and 'shieldPylon:overloaded' /
// 'shieldPylon:recovered' (the pool's edges, keyed by the bell's surface id). Registered by kind id
// from hazardArcVfx.js through hazardKindVisuals.js. No clock of its own beyond the frame's.

import * as THREE from 'three';
import { SHIELD_BELL } from '../../data/hazardTotems.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from '../sharedMaterialRoles.js';
import { installIllustratedSurface, canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';

const TAU = Math.PI * 2;
const SHEET_POOL = 24;      // contacts remembered per bell
const SHEET_LIFE_S = 0.42;
const SHEET_ARC = 0.25;      // a patch spans this angle of the bubble (radians)
const NOTHING = 0.0001;
const SHEET_Y = 5;        // hull height on the play plane

const roots = new Map();    // entity id -> { root, fx, mode, detachedAt }
let resources = null;
let boundBus = null;
let unsubs = [];
let clock = 0;
const WHITE = new THREE.Color(1, 1, 1);
const pose = new THREE.Object3D();
const tint = new THREE.Color();

function softDiscTexture() {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n * 2 - 1;
      const v = (y + 0.5) / n * 2 - 1;
      const k = Math.pow(Math.max(0, 1 - Math.hypot(u, v)), 1.4);
      const o = (y * n + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.round(255 * k);
      data[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  t.dispose = () => {};
  return t;
}

/**
 * One patch of a unit sphere's surface, centred on +Z: a curved quad spanning SHEET_ARC in both
 * directions, lying ON the sphere of radius 1. Scaled by the bubble's reach and turned toward the
 * contact, it sits flush on the surface at the point a shot died.
 */
function sheetGeometry() {
  const n = 4;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const a = (i / n - 0.5) * SHEET_ARC;
      const b = (j / n - 0.5) * SHEET_ARC * 0.35;
      positions.push(Math.sin(a) * Math.cos(b), Math.sin(b) * Math.cos(a), Math.cos(a) * Math.cos(b) - 1);
      uvs.push(i / n, j / n);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const v = j * (n + 1) + i;
      indices.push(v, v + 1, v + n + 1, v + 1, v + n + 2, v + n + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.5);
  g.dispose = () => {};
  return g;
}

function shared() {
  if (resources) return resources;
  const look = SHIELD_BELL.look;
  const lit = (params) => {
    const material = stampSharedMaterialRole(new THREE.MeshStandardMaterial(params), SHARED_MATERIAL_ROLE.HULL);
    installIllustratedSurface(material);
    material.dispose = () => {};
    return material;
  };
  const geo = (g) => { g.dispose = () => {}; return g; };
  resources = {
    look,
    trim: lit({ color: look.trimColor, roughness: 0.34, metalness: 0.9 }),
    bell: lit({ color: look.bellColor, roughness: 0.42, metalness: 0.84 }),
    clapper: lit({ color: look.clapperColor, roughness: 0.5, metalness: 0.7 }),
    // The core: lit while the pool stands (cloned per bell so each breathes alone).
    core: lit({ color: 0x0d1a20, roughness: 0.5, metalness: 0.1, emissive: look.sheetColor, emissiveIntensity: 1.6 }),
    sheetTex: softDiscTexture(),
    // toneMapped off, value past 1: a stopped shot feeds the bloom like the game's other energy.
    sheetFor: () => {
      const material = new THREE.MeshBasicMaterial({ color: look.sheetColor, map: resources.sheetTex,
        transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
        side: THREE.DoubleSide, fog: false });
      material.color.set(look.sheetColor).lerp(new THREE.Color(look.sheetCoreColor), 0.18).multiplyScalar(1.3);
      material.forceSinglePass = true;
      material.dispose = () => {};
      return material;
    },
    crown: geo(new THREE.CylinderGeometry(0.55, 0.86, 1, 20, 1)),   // a bell's mouth, narrowed to the shoulder
    mouth: geo(new THREE.CylinderGeometry(1.0, 1.06, 1, 20, 1)),
    lip: geo(new THREE.TorusGeometry(0.9, 0.07, 8, 36)),
    stem: geo(new THREE.CylinderGeometry(0.3, 0.34, 1, 12, 1)),
    band: geo(new THREE.TorusGeometry(0.66, 0.045, 6, 28)),
    eye: geo(new THREE.CircleGeometry(0.16, 20)),
    sheet: sheetGeometry(),
  };
  return resources;
}

/**
 * The combo name's floor geometry. Laid flat `rotateX(-PI/2)` alone, the canvas reads rotated
 * 180° under the chase camera (eye at -z, world +x screen-left, +z screen-up): texture-right
 * lands on +x and texture-up on -z, both inverted. The half-turn (rotateY(PI) on the flat quad)
 * puts it on the arena-signage law (spaceArenaKit): the text's top toward +z and its reading
 * direction toward -x, so it reads upright and left-to-right on screen.
 */
export function bellComboStencilGeometry() {
  return new THREE.PlaneGeometry(150, 28).rotateX(-Math.PI / 2).rotateY(Math.PI);
}

/** PURE-ish builder: the bell, sized to the entity's collider, with its sheet pool attached. */
export function buildShieldBellVisual(entity) {
  const s = shared();
  const r = Number(entity.radius) > 0 ? Number(entity.radius) : SHIELD_BELL.radius;
  const root = new THREE.Group();
  root.name = 'HazardShieldBell';
  const foot = -0.5 * r;
  const top = 0.5 * r;
  const add = (geometry, material, name, sx, sy, sz, y, rx = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.scale.set(sx, sy, sz);
    mesh.position.y = y;
    mesh.rotation.x = rx;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.borrowedGeometryMaterial = true;
    root.add(mesh);
    return mesh;
  };
  add(s.mouth, s.trim, 'bell-mouth', r, r * 0.08, r, foot + r * 0.04);
  add(s.crown, s.bell, 'bell-shell', r, top - foot - r * 0.08 - r * 0.16, r, (foot + r * 0.08 + top - r * 0.16) / 2 + r * 0.02);
  add(s.band, s.trim, 'bell-band', r, r, r, foot + r * 0.3, Math.PI / 2);
  add(s.stem, s.trim, 'bell-stem', r, r * 0.22, r, top - r * 0.08);
  const coreMat = s.core.clone();
  add(s.eye, coreMat, 'bell-core', r, r, r, top + r * 0.04, -Math.PI / 2);

  // The surface sheets: one instanced draw, every slot dark until a contact lights it.
  const group = new THREE.Group();
  group.name = 'hazard-bell-fx';
  // Only instance colours and matrices vary between bells.
  const sheetMat = s.sheetMat ??= s.sheetFor();
  const sheets = new THREE.InstancedMesh(s.sheet, sheetMat, SHEET_POOL);
  sheets.name = 'bell-sheets';
  sheets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sheets.frustumCulled = false;
  sheets.renderOrder = 6;
  sheets.userData.borrowedGeometryMaterial = true;
  sheets.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const ages = new Float32Array(SHEET_POOL).fill(Infinity);
  for (let i = 0; i < SHEET_POOL; i++) {
    pose.position.set(0, 0, 0);
    pose.rotation.set(0, 0, 0);
    pose.scale.setScalar(NOTHING);
    pose.updateMatrix();
    sheets.setMatrixAt(i, pose.matrix);
    sheets.setColorAt(i, tint.setRGB(0, 0, 0));
  }
  group.add(sheets);
  // Names are drawn on the play plane and follow the same pulse that lights the bubble.
  let stencil = null;
  let stencilTexture = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 96;
    const context = canvas.getContext('2d');
    if (context) {
      stencilTexture = new THREE.CanvasTexture(canvas);
      stencil = new THREE.Mesh(bellComboStencilGeometry(),
        new THREE.MeshBasicMaterial({ map: stencilTexture, transparent: true, depthWrite: false,
          side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false }));
      stencil.name = 'bell-combo-stencil';
      stencil.position.set(0, -5, 50);
      stencil.visible = false;
      stencil.renderOrder = 7;
      stencil.userData.canvas = canvas;
      group.add(stencil);
    }
  }
  root.add(group);
  root.userData.kind = 'prop';
  root.userData.hazardTotem = 'shield_bell';
  root.userData.generatedVisualProducer = 'visual-factory-procedural';
  root.userData.disposeOwned = () => {
    coreMat.dispose();
    sheets.dispose();
    if (stencil) { stencil.geometry.dispose(); stencil.material.dispose(); stencilTexture.dispose(); }
    if (roots.get(entity.id)?.root === root) roots.delete(entity.id);
  };
  canonicalizeObjectSurfaceProgramKeys(root);
  roots.set(entity.id, { root, coreMat, surfaceId: `bell_${entity.id}`, detachedAt: 0,
    fx: { group, sheets, ages, stencil, stencilTexture, comboUntil: -Infinity,
      next: 0, pending: 0, reach: SHIELD_BELL.dormant.reachWu, up: 1 } });
  return root;
}

function bind(bus) {
  if (!bus || bus === boundBus) return;
  for (const off of unsubs) if (typeof off === 'function') off();
  boundBus = bus;
  unsubs = [
    bus.on('hazard:totemMode', (p) => {
      const rec = p && roots.get(p.coilId);
      if (rec && Number(p.reachWu) > 0) rec.fx.reach = Number(p.reachWu);
    }),
    bus.on('hazard:doseTick', (p) => {
      const rec = p?.combo && roots.get(p.bellId);
      if (!rec) return;
      const fx = rec.fx;
      fx.comboUntil = clock + 1.65;
      fx.pending = SHEET_POOL;
      if (fx.stencil) {
        const canvas = fx.stencil.userData.canvas;
        const context = canvas.getContext('2d');
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.font = 'bold 48px sans-serif';
        context.textAlign = 'center'; context.textBaseline = 'middle';
        context.fillStyle = '#d8ffff';
        context.fillText(p.combo.toUpperCase(), canvas.width / 2, canvas.height / 2);
        fx.stencilTexture.needsUpdate = true;
      }
      for (let i = 0; i < SHEET_POOL; i++) {
        const angle = i * TAU / SHEET_POOL;
        const nx = Math.cos(angle), nz = Math.sin(angle);
        fx.ages[i] = clock;
        pose.position.set(nx * fx.reach, SHEET_Y, nz * fx.reach);
        pose.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(nx, 0.35, nz).normalize());
        pose.scale.setScalar(fx.reach); pose.updateMatrix();
        fx.sheets.setMatrixAt(i, pose.matrix);
      }
      fx.sheets.instanceMatrix.needsUpdate = true;
    }),
    // The shield's own contact receipt. A bell's carries `bellId`; a pylon wall's does not.
    bus.on('shieldPylon:contact', (p) => {
      const rec = p && p.bellId != null ? roots.get(p.bellId) : null;
      if (!rec || !(p.nx * p.nx + p.nz * p.nz > 0.5)) return;
      const fx = rec.fx;
      const i = fx.next;
      fx.pending = Math.max(fx.pending, i + 1);
      fx.next = (i + 1) % SHEET_POOL;
      fx.ages[i] = clock;   // born on the frame's clock; it eases away from the next frame on
      // On the surface at the contact, at hull height; its face is turned back along the shot and
      // tipped toward the camera so a top-down pilot reads it as a patch of the bubble, not an edge.
      pose.position.set(p.nx * fx.reach, SHEET_Y, p.nz * fx.reach);
      pose.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(p.nx, 0.35, p.nz).normalize());
      pose.scale.setScalar(fx.reach);
      pose.updateMatrix();
      fx.sheets.setMatrixAt(i, pose.matrix);
      fx.sheets.instanceMatrix.needsUpdate = true;
    }),
    bus.on('shieldPylon:overloaded', (p) => {
      for (const rec of roots.values()) if (rec.surfaceId === (p && p.pairId)) rec.fx.up = 0;
    }),
    bus.on('shieldPylon:recovered', (p) => {
      for (const rec of roots.values()) if (rec.surfaceId === (p && p.pairId)) rec.fx.up = 1;
    }),
    bus.on('game:started', () => reset()),
    bus.on('save:loaded', () => reset()),
  ];
}

function reset() {
  for (const rec of roots.values()) {
    rec.fx.ages.fill(Infinity);
    rec.fx.pending = rec.fx.next = rec.fx.sheets.count = 0;
    rec.fx.reach = SHIELD_BELL.dormant.reachWu;
    rec.fx.up = 1;
    rec.fx.comboUntil = -Infinity;
  }
}

function writeSlots(fx, now, reduced) {
  // Keep the draw range empty between contacts. Start each burst at
  // slot zero so a lone hit doesn't submit the other 23 patches.
  let count = 0;
  for (let i = 0; i < fx.pending; i++) {
    const age = now - fx.ages[i];
    if (fx.ages[i] === Infinity) continue;
    const t = age / SHEET_LIFE_S;
    if (t >= 1) fx.ages[i] = Infinity;
    else count = i + 1;
    // White-hot at the stop, easing away: the instance colour is only the fade (the material holds the hue).
    const k = t < 0 || t >= 1 ? 0 : (1 - t) * (1 - t) * (reduced ? 0.45 : 1);
    tint.setScalar(k);
    fx.sheets.setColorAt(i, tint);
  }
  fx.sheets.count = fx.pending = count;
  if (count) fx.sheets.instanceColor.needsUpdate = true;
  else fx.next = 0;
}

/** Once per drawn frame. Cheap when no bell exists. */
export function updateShieldBellVisuals(host, simNow, dt, a11y) {
  if (!host || !host.scene || roots.size === 0) return;
  bind(host.bus);
  const now = Number.isFinite(simNow) ? simNow : clock + (Number(dt) || 0);
  clock = now;
  const reduced = !!(a11y && (a11y.reducedFlash || a11y.reducedMotion || a11y.motionReduce));
  for (const [id, rec] of roots) {
    if (!rec.root.parent || !inScene(rec.root, host.scene)) {
      if (!rec.detachedAt) rec.detachedAt = now;
      else if (now - rec.detachedAt > 5) roots.delete(id);
      continue;
    }
    rec.detachedAt = 0;
    const fx = rec.fx;
    if (fx.stencil) fx.stencil.visible = now < fx.comboUntil;
    // The group cancels the body's turn, so a sheet stays where the shot died in the room.
    fx.group.quaternion.copy(rec.root.quaternion).invert();
    // The core: lit and breathing while the pool stands, a dead ember while it is overloaded.
    const glow = fx.up * (1.5 + (reduced ? 0.1 : 0.5) * Math.sin(now * 3.1 + id));
    rec.coreMat.emissiveIntensity = 0.25 + glow;
    writeSlots(fx, now, reduced);
  }
}

function inScene(obj, scene) {
  let o = obj;
  while (o) { if (o === scene) return true; o = o.parent; }
  return false;
}

/** Test/diagnostic seam. */
export function shieldBellVisualDiagnostics() {
  return { bells: roots.size };
}
