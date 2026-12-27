// Fixed dose bands carry a slow inward brightness wave beneath the cask.
// Render-only and read-only. The mode ('hazard:totemMode') and each tick ('hazard:doseTick') arrive
// by event from the hazard owner (src/systems/hazardTotems.js); nothing here keeps a copy of its
// clocks. Registered by kind id from hazardArcVfx.js, one module per totem kind.
//
// Every program is drawn (degenerate, not culled) from the moment the source's body is built —
// inside round planning, behind the loading veil — so the first dose compiles nothing on glass.
// Cosmetic motion is a function of the sim clock only, never Math.random.

import * as THREE from 'three';
import { bindHazardOwner, sameHazardOwner } from './hazardVisualOwner.js';
import { RADIATION_SOURCE } from '../../data/hazardTotems.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from '../sharedMaterialRoles.js';
import { installIllustratedSurface, canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';

const TAU = Math.PI * 2;
const FIELD_Y = -6;        // under every hull on the play plane, so ships draw over the haze
const PULSE_Y = FIELD_Y + 0.5;
const ROD_COUNT = 6;
const NOTHING = 0.0001;

const roots = new Map();   // entity id -> { root, fx, mode, detachedAt }
let resources = null;
let boundBus = null;
let unsubs = [];
let clock = 0;
const WHITE = new THREE.Color(1, 1, 1);
const pose = new THREE.Object3D();

// One indexed mesh in the old pulse slot. Gaps are absent triangles.
const RADII = [.32, .53, .74, 1];
const DIVISIONS = 144;
function doseBands() {
  const positions = [], indices = [];
  for (const r of RADII) {
    const base = positions.length / 3;
    for (let i = 0; i < DIVISIONS; i++) {
      const a = i * TAU / DIVISIONS;
      for (const edge of [r - (r === 1 ? .016 : .009), r]) {
        positions.push(Math.cos(a) * edge, 0, Math.sin(a) * edge);
      }
      if (r < 1 && (i + Math.round(r * 31)) % 12 < 4) continue;
      const j = base + 2 * i, k = base + 2 * ((i + 1) % DIVISIONS);
      indices.push(j, j + 1, k, k, j + 1, k + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(positions.length), 3).setUsage(THREE.DynamicDrawUsage));
  g.setIndex(indices);
  return g;
}

function gradientTexture() {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot((x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1);
      const k = Math.pow(Math.max(0, 1 - r), 3.0);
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

/** The radiation trefoil, three blades round a hub, facing +Z like every circle geometry here. */
function trefoilGeometry() {
  const shape = new THREE.Shape();
  for (let k = 0; k < 3; k++) {
    const a0 = (k * TAU) / 3 + Math.PI / 2 - 0.47;
    const a1 = a0 + 0.94;
    shape.moveTo(Math.cos(a0) * 0.17, Math.sin(a0) * 0.17);
    shape.absarc(0, 0, 0.5, a0, a1, false);
    shape.absarc(0, 0, 0.17, a1, a0, true);
    shape.closePath();
  }
  const g = new THREE.ShapeGeometry(shape, 10);
  g.dispose = () => {};
  return g;
}

function shared() {
  if (resources) return resources;
  const look = RADIATION_SOURCE.look;
  const lit = (params) => {
    const material = stampSharedMaterialRole(new THREE.MeshStandardMaterial(params), SHARED_MATERIAL_ROLE.HULL);
    installIllustratedSurface(material);
    material.dispose = () => {};
    return material;
  };
  // toneMapped off, value past 1: the pool and the pulse feed the bloom like the game's other energy.
  const additive = (color, opacity, map, lift) => {
    const material = new THREE.MeshBasicMaterial({
      color, map, transparent: true, opacity, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, side: THREE.DoubleSide, fog: false,
    });
    material.color.multiplyScalar(lift);
    material.forceSinglePass = true;
    material.dispose = () => {};
    return material;
  };
  const geo = (g) => { g.dispose = () => {}; return g; };
  resources = {
    look,
    cask: lit({ color: look.caskColor, roughness: 0.52, metalness: 0.78 }),
    trim: lit({ color: look.trimColor, roughness: 0.38, metalness: 0.86 }),
    rod: lit({ color: look.rodColor, roughness: 0.3, metalness: 0.9 }),
    // The fuel's own light: the rod tips and the eye share one emissive finish (cloned per source).
    glow: lit({ color: 0x1c2410, roughness: 0.5, metalness: 0.1, emissive: look.glowColor, emissiveIntensity: 1.8 }),
    mark: lit({ color: 0x201a06, roughness: 0.6, metalness: 0.2, emissive: look.hazardColor, emissiveIntensity: 1.3 }),
    fieldMat: additive(look.glowColor, 0.16, gradientTexture(), 1.25),
    pulseMat: additive(look.glowColor, .46, null, 1.4),
    quad: geo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
    flange: geo(new THREE.CylinderGeometry(1.0, 1.06, 1, 24, 1)),
    wall: geo(new THREE.CylinderGeometry(0.9, 0.96, 1, 24, 1)),
    lip: geo(new THREE.TorusGeometry(0.86, 0.07, 8, 40)),
    well: geo(new THREE.CylinderGeometry(0.82, 0.82, 1, 24, 1)),
    rodGeo: geo(new THREE.CylinderGeometry(0.085, 0.085, 1, 8, 1)),
    tip: geo(new THREE.CylinderGeometry(0.1, 0.1, 1, 8, 1)),
    eye: geo(new THREE.CircleGeometry(0.13, 20)),
    markGeo: trefoilGeometry(),
  };
  return resources;
}

/** PURE-ish builder: the source's cask, sized to the entity's collider, with its field attached. */
export function buildRadiationSourceVisual(entity) {
  const previous = roots.get(entity.id);
  const mode = previous && sameHazardOwner(previous.root, entity) ? previous.mode : null;
  if (previous) previous.root.userData.disposeOwned();
  const s = shared();
  const r = Number(entity.radius) > 0 ? Number(entity.radius) : RADIATION_SOURCE.radius;
  const root = new THREE.Group();
  bindHazardOwner(root, entity);
  root.name = 'HazardRadiationSource';
  const foot = -0.5 * r;
  const top = 0.36 * r;
  const solid = (mesh, name) => {
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.borrowedGeometryMaterial = true;
    root.add(mesh);
    return mesh;
  };
  const add = (geometry, material, name, sx, sy, sz, y, rx = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(sx, sy, sz);
    mesh.position.y = y;
    mesh.rotation.x = rx;
    return solid(mesh, name);
  };
  add(s.flange, s.trim, 'source-foot', r, r * 0.1, r, foot + r * 0.05);
  add(s.wall, s.cask, 'source-cask', r, top - foot - r * 0.1, r, (foot + r * 0.1 + top) / 2);
  add(s.lip, s.trim, 'source-lip', r, r, r, top, Math.PI / 2);
  add(s.well, s.cask, 'source-well', r, 0.2, r, top - r * 0.02);
  // Six spent rods stand out of the well on a ring, their tips lit.
  const glowMat = s.glow.clone();
  const rods = solid(new THREE.InstancedMesh(s.rodGeo, s.rod, ROD_COUNT), 'source-rods');
  const tips = solid(new THREE.InstancedMesh(s.tip, glowMat, ROD_COUNT), 'source-rod-tips');
  const rodBase = top - r * 0.1;
  const rodTop = top + r * 0.46;
  for (let i = 0; i < ROD_COUNT; i++) {
    const a = (i / ROD_COUNT) * TAU + Math.PI / 6;
    const x = Math.cos(a) * r * 0.66;
    const z = Math.sin(a) * r * 0.66;
    pose.rotation.set(0, 0, 0);
    pose.position.set(x, (rodBase + rodTop) / 2, z);
    pose.scale.set(r, rodTop - rodBase, r);
    pose.updateMatrix();
    rods.setMatrixAt(i, pose.matrix);
    rods.setColorAt(i, WHITE);
    pose.position.set(x, rodTop + r * 0.03, z);
    pose.scale.set(r, r * 0.08, r);
    pose.updateMatrix();
    tips.setMatrixAt(i, pose.matrix);
    tips.setColorAt(i, WHITE);
  }
  // The lid mark and the eye: what the top-down camera reads as "radiation".
  // Both lie on the lid, facing up (a circle geometry faces +Z until it is turned).
  add(s.markGeo, s.mark, 'source-mark', r, r, r, top + r * 0.1, -Math.PI / 2);
  add(s.eye, glowMat, 'source-eye', r, r, r, top + r * 0.16, -Math.PI / 2);

  // The field: a pool of light under the cask, and one pulse per dose tick.
  const group = new THREE.Group();
  group.name = 'hazard-radiation-fx';
  const fieldMat = s.fieldMat.clone();
  const field = new THREE.Mesh(s.quad, fieldMat);
  field.name = 'hazard-radiation-field';
  field.position.y = FIELD_Y;
  field.renderOrder = 2;
  field.frustumCulled = false;
  const pulseMat = s.pulseMat.clone();
  pulseMat.vertexColors = true;
  const pulse = new THREE.Mesh(doseBands(), pulseMat);
  pulse.name = 'hazard-radiation-pulse';
  pulse.position.y = PULSE_Y;
  pulse.renderOrder = 4;
  pulse.frustumCulled = false;
  pulse.scale.set(NOTHING, 1, NOTHING);   // drawn degenerate until the first tick: its program is warm
  pulse.userData.borrowedGeometryMaterial = true;
  field.userData.borrowedGeometryMaterial = true;
  group.add(field, pulse);
  root.add(group);
  root.userData.kind = 'prop';
  root.userData.hazardTotem = 'radiation';
  root.userData.generatedVisualProducer = 'visual-factory-procedural';
  let disposed = false;
  root.userData.disposeOwned = () => {
    if (disposed) return;
    disposed = true;
    fieldMat.dispose();
    pulse.geometry.dispose();
    pulseMat.dispose();
    glowMat.dispose();
    if (roots.get(entity.id)?.root === root) roots.delete(entity.id);
  };
  canonicalizeObjectSurfaceProgramKeys(root);
  const fx = { group, field, fieldMat, pulse, pulseMat, glowMat, charge: 0, reach: RADIATION_SOURCE.dormant.reachWu,
    lastNow: NaN, pulseAt: NaN, pulseUntil: NaN, pulseBit: 0, pulseArmed: null };
  roots.set(entity.id, { root, fx, mode });
  return root;
}

function bind(bus) {
  if (!bus || bus === boundBus) return;
  for (const off of unsubs) if (typeof off === 'function') off();
  boundBus = bus;
  unsubs = [
    bus.on('hazard:totemMode', (p) => {
      const rec = p && roots.get(p.coilId);
      if (rec) rec.mode = p;
    }),
    // The tick is queued, not started on the spot: its pulse begins on the next drawn frame's clock.
    bus.on('hazard:doseTick', (p) => {
      const rec = p && roots.get(p.coilId);
      if (!rec || p.kind !== 'radiation') return;
      rec.fx.pulseArmed = { charged: p.charged === true, bit: Array.isArray(p.hits) && p.hits.some((hit) => hit.applied > 0) ? 1 : 0 };
    }),
    bus.on('game:started', () => resetPulses()),
    bus.on('save:loaded', resetPulses),
    bus.on('sector:exit', resetPulses),
  ];
}

function resetPulses() {
  for (const rec of roots.values()) {
    rec.fx.pulseAt = NaN;
    rec.fx.pulseArmed = null;
    rec.mode = null;
  }
}

/**
 * Once per drawn frame. `mode` is the last 'hazard:totemMode' row for this source ({ mode, reachWu }).
 * The haze snaps to the sim's reach, so the lit pool is exactly the dosed volume.
 */
export function tickRadiationFx(root, fx, mode, now, reduced) {
  const kind = RADIATION_SOURCE;
  const charged = !!mode && mode.mode === 'charged';
  const dt = Number.isFinite(fx.lastNow) ? Math.min(0.1, Math.max(0, now - fx.lastNow)) : 0;
  fx.lastNow = now;
  const ease = 1 - Math.exp(-dt * 9);
  fx.charge += ((charged ? 1 : 0) - fx.charge) * ease;
  const wantReach = Number(mode && mode.reachWu) > 0 ? Number(mode.reachWu) : kind.dormant.reachWu;
  fx.reach = wantReach;
  // The cask may tumble; the field is a pool on the play plane, so the group cancels the body's turn.
  fx.group.quaternion.copy(root.quaternion).invert();
  const calm = reduced ? 0.55 : 1;
  const span = fx.reach * 2;
  fx.field.scale.set(span, 1, span);
  // A tint on the room, not a floodlight: the charged field can span the whole frame.
  fx.fieldMat.opacity = (0.045 + 0.025 * fx.charge) * calm;
  const breath = reduced ? 1 : 1 + .08 * Math.sin(now * 2.4);
  fx.glowMat.emissiveIntensity = (1.7 + 1.2 * fx.charge) * breath;
  fx.fieldMat.color.set(kind.look.glowColor).multiplyScalar((1.0 + 0.3 * fx.charge) * breath);
  if (fx.pulseArmed) {
    fx.pulseBit = fx.pulseArmed.bit;
    fx.pulseAt = now;
    fx.pulseUntil = now + (fx.pulseArmed.charged ? kind.charged.periodS : kind.dormant.periodS) * kind.pulseShare;
    fx.pulseArmed = null;
  }
  const life = fx.pulseUntil - fx.pulseAt;
  const t = (now - fx.pulseAt) / life;
  fx.pulse.scale.set(fx.reach, 1, fx.reach);
  const step = reduced ? -1 : Math.floor(now * 30);
  const dose = t >= 0 && t < 1 ? (fx.pulseBit ? 2 : 1) : 0;
  if (step === fx.bandStep && dose === fx.lastDose) return;
  fx.bandStep = step;
  fx.lastDose = dose;
  // Preserve the dose envelope while holding the perimeter at constant energy.
  fx.pulseMat.opacity = reduced || !dose ? .46 : .26 * dose;
  const gain = .46 / fx.pulseMat.opacity;
  const colors = fx.pulse.geometry.attributes.color;
  const stride = DIVISIONS * 6;
  const lift = !dose ? 0 : reduced ? dose * .025 : dose * .09 * (1 - t);
  for (let i = 0; i < RADII.length; i++) {
    const r = RADII[i];
    const wave = reduced ? 1 - r : .5 + .5 * Math.cos(TAU * (r + step / 150));
    const value = r === 1 ? 1 : .19 + .32 * wave + lift;
    colors.array.fill(value * gain, i * stride, (i + 1) * stride);
  }
  colors.needsUpdate = true;
}

/** Once per drawn frame, from the renderer's world pass. Cheap when no source exists. */
export function updateRadiationVisuals(host, simNow, dt, a11y) {
  if (!host || !host.scene || roots.size === 0) return;
  bind(host.bus);
  const now = Number.isFinite(simNow) ? simNow : clock + (Number(dt) || 0);
  clock = now;
  const reduced = !!(a11y && (a11y.reducedFlash || a11y.flashReduce || a11y.reducedMotion || a11y.motionReduce));
  for (const [id, rec] of roots) {
    if (!rec.root.parent || !inScene(rec.root, host.scene)) {
      if (!sameHazardOwner(rec.root, host.state?.entities?.get(id))) rec.root.userData.disposeOwned();
      else rec.fx.pulseArmed = null;
      continue;
    }
    tickRadiationFx(rec.root, rec.fx, rec.mode, now, reduced);
  }
}

function inScene(obj, scene) {
  let o = obj;
  while (o) { if (o === scene) return true; o = o.parent; }
  return false;
}
