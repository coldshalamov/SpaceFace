// Fire Brazier presentation. The hazard owner supplies every wake point and status receipt.
// This module retains drawing resources only; entity and combat state remain read-only.
import * as THREE from 'three';
import { FIRE_BRAZIER } from '../../data/hazardTotems.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from '../sharedMaterialRoles.js';
import { installIllustratedSurface, canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';

const TAU = Math.PI * 2;
const WAKE_LIMIT = FIRE_BRAZIER.charged.pointLimit;
// One char per three wake samples (a sample lands every 6 ticks): a dotted burn trail, about 3 a second.
const WAKE_CHAR_TICKS = 18;
const WAKE_LIFETIME = FIRE_BRAZIER.charged.pointLifetimeTicks;
const roots = new Map();
const wakes = new Map();
const pose = new THREE.Object3D();
const color = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);
let resources = null;
let boundBus = null;
let unsubs = [];

// A curved chamber flame and its short, wind-swept wake use closed six-sided profiles.
// Sections give height, centre offset, and the width and depth of each cross section.
const CHAMBER_SECTIONS = [
  [0.08, -0.12, 0.04, 0.68, 0.58],
  [0.29, -0.28, 0.03, 0.82, 0.64],
  [0.61, 0.18, -0.08, 0.42, 0.33],
];
const WAKE_SECTIONS = [[0.42, 0.05, 0, 0.84, 0.61]];

function tongueGeometry(sections, tipX, tipZ) {
  const sides = 6;
  const positions = [];
  const colors = [];
  const indices = [];
  const hot = new THREE.Color(FIRE_BRAZIER.look.flameBaseColor).multiplyScalar(2.65);
  const cool = new THREE.Color(FIRE_BRAZIER.look.flameTipColor).multiplyScalar(0.72);
  const tint = new THREE.Color();
  const corner = (x, y, z, alpha) => {
    positions.push(x, y, z);
    tint.copy(hot).lerp(cool, Math.min(1, y * 1.3));
    colors.push(tint.r, tint.g, tint.b, alpha);
  };
  corner(-0.10, 0, 0, 0.64);
  for (const [height, x, z, width, depth] of sections) {
    for (let i = 0; i < sides; i++) {
      const angle = i * TAU / sides;
      corner(x + width * Math.cos(angle), height, z + depth * Math.sin(angle), 0.97 - height * 0.39);
    }
  }
  const tip = positions.length / 3;
  corner(tipX, 1, tipZ, 0);

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    indices.push(0, 1 + i, 1 + next);
    for (let section = 1; section < sections.length; section++) {
      const lower = 1 + (section - 1) * sides;
      const upper = lower + sides;
      indices.push(lower + i, upper + i, lower + next, lower + next, upper + i, upper + next);
    }
    const last = tip - sides;
    indices.push(last + i, tip, last + next);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function flameMaterial() {
  // Smooth the volume's edges using the interpolated view-facing normal. The pigment and
  // temperature are built into the mesh, with one inexpensive fragment ramp and no texture.
  const material = new THREE.ShaderMaterial({
    name: 'SF_Brazier_Flame_Volume',
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    vertexShader: /* glsl */`
      #include <common>
      #include <color_pars_vertex>
      varying float vFlameFacing;
      void main() {
        #include <color_vertex>
        #include <begin_vertex>
        #include <project_vertex>
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        vFlameFacing = dot(normalize(transformedNormal), normalize(-mvPosition.xyz));
      }
    `,
    fragmentShader: /* glsl */`
      #include <common>
      #include <color_pars_fragment>
      varying float vFlameFacing;
      void main() {
        vec4 diffuseColor = vec4(1.0);
        #include <color_fragment>
        float edge = smoothstep(-0.04, 0.75, vFlameFacing);
        gl_FragColor = vec4(diffuseColor.rgb, diffuseColor.a * edge);
        #include <colorspace_fragment>
      }
    `,
  });
  material.userData.spacefaceSharedAsset = true;
  return material;
}

function shared() {
  if (resources) return resources;
  const steel = new THREE.MeshStandardMaterial({
    color: FIRE_BRAZIER.look.bodyColor, roughness: 0.72, metalness: 0.65,
  });
  const rim = new THREE.MeshStandardMaterial({
    color: FIRE_BRAZIER.look.bodyColor, roughness: 0.45, metalness: 0.55,
    emissive: FIRE_BRAZIER.look.rimColor, emissiveIntensity: 1.8,
  });
  for (const material of [steel, rim]) {
    stampSharedMaterialRole(material, SHARED_MATERIAL_ROLE.HULL);
    installIllustratedSurface(material);
  }
  resources = {
    steel, rim, flame: flameMaterial(),
    drum: new THREE.CylinderGeometry(1, 1, 1, 32),
    lip: new THREE.TorusGeometry(0.94, 0.06, 8, 40),
    chamberTongue: tongueGeometry(CHAMBER_SECTIONS, 0.51, -0.10),
    wakeTongue: tongueGeometry(WAKE_SECTIONS, 1.08, -0.15),
  };
  return resources;
}

function updateFlames(body, time, reduced) {
  const now = reduced ? 0 : time;
  if (now === body.flameTime && reduced === body.reduced) return;
  body.flameTime = now;
  body.reduced = reduced;
  for (let i = 0; i < body.flames.length; i++) {
    const flame = body.flames[i];
    const flicker = reduced ? 0 : Math.sin(now * TAU * flame.hz + flame.phase);
    const width = flame.radius * (1 - 0.07 * flicker);
    pose.position.set(flame.x, body.top, flame.z);
    pose.rotation.set(0, flame.yaw + flicker * 0.24, 0);
    pose.scale.set(width, flame.height * (1 + 0.15 * flicker), width);
    pose.updateMatrix();
    body.fan.setMatrixAt(i, pose.matrix);
  }
  body.fan.instanceMatrix.needsUpdate = true;
}

/** Called by both the factory facade and the standalone effects lab. */
export function buildFireBrazierVisual(entity) {
  const s = shared();
  const radius = FIRE_BRAZIER.radius;
  const root = new THREE.Group();
  root.name = 'HazardFireBrazier';
  const foot = -0.92 * radius;
  const top = 0.5 * radius;
  const drum = new THREE.Mesh(s.drum, s.steel);
  drum.name = 'brazier-drum';
  drum.scale.set(radius, top - foot, radius);
  drum.position.y = (foot + top) / 2;
  drum.castShadow = true;
  drum.receiveShadow = true;
  drum.userData.borrowedGeometryMaterial = true;
  root.add(drum);
  const rim = new THREE.Mesh(s.lip, s.rim);
  rim.name = 'brazier-emissive-rim';
  rim.scale.setScalar(radius);
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = top;
  rim.userData.borrowedGeometryMaterial = true;
  root.add(rim);

  const count = FIRE_BRAZIER.look.flameCount;
  const fan = new THREE.InstancedMesh(s.chamberTongue, s.flame, count);
  fan.name = 'brazier-flame-fan';
  fan.renderOrder = 6;
  fan.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fan.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, top + 15, 0), radius * 1.3);
  fan.userData.borrowedGeometryMaterial = true;
  root.add(fan);
  const flames = [];
  for (let i = 0; i < count; i++) {
    const angle = i * TAU / count;
    // A shared instance color layout lets the fan and wake use the same warmed program.
    fan.setColorAt(i, WHITE);
    flames.push({
      x: Math.cos(angle) * 6.2, z: Math.sin(angle) * 6.2, yaw: angle + 0.65,
      radius: [10, 7.4, 8.3][i], height: [31, 20, 25][i],
      phase: i * 2.1 + Number(entity.id || 0) * 0.37,
      hz: FIRE_BRAZIER.look.flickerMinHz + i * (FIRE_BRAZIER.look.flickerMaxHz - FIRE_BRAZIER.look.flickerMinHz) / 2,
    });
  }
  const body = { radius, top, fan, flames, flameTime: NaN, reduced: false };
  updateFlames(body, 0, false);
  root.userData.kind = 'prop';
  root.userData.hazardTotem = 'fire';
  root.userData.generatedVisualProducer = 'visual-factory-procedural';
  root.userData.hazardFire = body;
  root.userData.disposeOwned = () => {
    fan.dispose();
    if (roots.get(entity.id) !== root) return;
    roots.delete(entity.id);
    const wake = wakes.get(entity.id);
    if (wake) {
      releaseWake(wake);
      wakes.delete(entity.id);
    }
  };
  canonicalizeObjectSurfaceProgramKeys(root);
  roots.set(entity.id, root);
  return root;
}

/** Warm the metal finishes and the shared flame program before the player sees them. */
export function createFireHazardPrewarmGroup() {
  const s = shared();
  const group = new THREE.Group();
  group.name = 'SF_Precompile_FireBrazier';
  for (const [geometry, material] of [[s.drum, s.steel], [s.lip, s.rim]]) {
    const mesh = new THREE.Mesh(geometry, material);
    if (material === s.steel) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    group.add(mesh);
  }
  const chamber = new THREE.InstancedMesh(s.chamberTongue, s.flame, 1);
  chamber.setColorAt(0, WHITE);
  group.add(chamber);
  const wake = new THREE.InstancedMesh(s.wakeTongue, s.flame, 1);
  wake.setColorAt(0, WHITE);
  group.add(wake);
  for (const mesh of group.children) {
    mesh.frustumCulled = false;
    mesh.userData.precompileBorrowedResources = true;
    mesh.userData.borrowedGeometryMaterial = true;
  }
  canonicalizeObjectSurfaceProgramKeys(group);
  return group;
}

function releaseWake(wake) {
  wake.mesh?.removeFromParent();
  wake.mesh?.dispose();
}

function bind(bus) {
  if (!bus || bus === boundBus) return;
  for (const off of unsubs) if (typeof off === 'function') off();
  boundBus = bus;
  unsubs = [];
  unsubs.push(bus.on('hazard:fireWake', payload => {
    if (payload?.kind !== 'fire' || payload.entityId == null || !Array.isArray(payload.points)) return;
    let wake = wakes.get(payload.entityId);
    if (!wake) {
      wake = {
        points: [], mesh: null, pointSlots: new Int8Array(WAKE_LIMIT).fill(-1),
        lastTick: NaN, reduced: false, dirty: false, charTick: -Infinity, charAt: null,
      };
      wakes.set(payload.entityId, wake);
    }
    // A wake that went quiet for over a second and a half is a finished tow: its next char starts fresh.
    if (wake.charAt && payload.points.length && (payload.tick ?? payload.points[payload.points.length - 1].tick) - wake.charAt.tick > WAKE_CHAR_TICKS * 5) wake.charAt = null;
    wake.points = payload.points.slice(-WAKE_LIMIT)
      .filter(point => Number.isFinite(point.x) && Number.isFinite(point.z) && Number.isFinite(point.tick))
      .map(({ x, z, tick }) => ({ x, z, tick }));
    wake.dirty = true;
  }));
  const reset = () => {
    for (const wake of wakes.values()) releaseWake(wake);
    wakes.clear();
  };
  unsubs.push(bus.on('game:started', reset), bus.on('save:loaded', reset));
}

function ensureWake(wake, scene) {
  if (!wake.mesh) {
    const s = shared();
    const mesh = new THREE.InstancedMesh(s.wakeTongue, s.flame, WAKE_LIMIT);
    mesh.name = 'hazard-fire-wake';
    mesh.renderOrder = 5;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, color.setRGB(0, 0, 0));
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    wake.mesh = mesh;
  }
  if (wake.mesh.parent !== scene) scene.add(wake.mesh);
  return wake.mesh;
}

function updateWake(wake, tick, reduced, scene, ox, oz, marks) {
  if (wake.points.length === 0 && !wake.mesh) return;
  const mesh = ensureWake(wake, scene);
  mesh.position.set(-ox, 0, -oz);
  if (!wake.dirty && wake.lastTick === tick && wake.reduced === reduced) return;

  const points = wake.points;
  let live = 0;
  let layoutChanged = false;
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const age = Math.max(0, tick - point.tick);
    if (age >= WAKE_LIFETIME) continue;
    if (wake.dirty || wake.pointSlots[live] !== i) {
      const from = points[i - 1] || point;
      const to = points[i + 1] || point;
      const heading = Math.atan2(to.z - from.z, from.x - to.x);
      // A new wake sample chars the plate under it once, along the tow heading.
      if (marks && point.tick >= wake.charTick + WAKE_CHAR_TICKS) {
        wake.charTick = point.tick;
        // Stretch the char over the ground towed since the last one, so the trail reads as one burn.
        // Only within one unbroken tow: a char that starts a new tow (no live predecessor, or the last char long
        // ago) stays a short one, never a streak back to where the last tow ended.
        const chained = wake.charAt && i > 0 && point.tick - wake.charAt.tick <= WAKE_CHAR_TICKS * 2;
        const reach = chained ? Math.hypot(point.x - wake.charAt.x, point.z - wake.charAt.z) : 0;
        // A skipped char (a full floor, -1) leaves the anchor where it was, so the next one spans the gap.
        if (marks.addWakeChar(point.x, point.z, Math.atan2(to.z - from.z, to.x - from.x), reach) >= 0 || !wake.charAt) {
          wake.charAt = { x: point.x, z: point.z, tick: point.tick };
        }
      }
      const size = 0.86 + (Math.abs(Math.trunc(point.tick) * 7) % 17) * 0.024;
      pose.position.set(point.x, FOUNDRY_FLOOR_TOP_Y + 0.8, point.z);
      pose.rotation.set(0, heading, 0);
      pose.scale.set(6.2 * size, 8.2 * size, 5.3 * size);
      pose.updateMatrix();
      mesh.setMatrixAt(live, pose.matrix);
      wake.pointSlots[live] = i;
      layoutChanged = true;
    }
    const fade = (1 - age / WAKE_LIFETIME) * (reduced ? 0.60 : 0.90);
    mesh.setColorAt(live, color.setRGB(fade, fade, fade));
    live += 1;
  }

  const membershipChanged = mesh.count !== live;
  mesh.count = live;
  mesh.visible = live > 0;
  if (live > 0) {
    mesh.instanceColor.needsUpdate = true;
    if (layoutChanged || membershipChanged) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }
  wake.dirty = false;
  wake.lastTick = tick;
  wake.reduced = reduced;
}

export function updateFireBrazierVisuals(host, simNow, dt, a11y) {
  if (!host?.scene) return;
  bind(host.bus);
  const now = Number.isFinite(simNow) ? simNow : 0;
  const tick = Number.isInteger(host.state?.tick) ? host.state.tick : Math.floor(now * 60);
  const reduced = Boolean(a11y?.reducedMotion || a11y?.motionReduce || a11y?.reducedFlash || a11y?.flashReduce);
  for (const root of roots.values()) {
    if (root.parent && root.visible) updateFlames(root.userData.hazardFire, now, reduced);
  }
  if (wakes.size === 0) return;
  const ox = Number(host._frameMembrane?.origin?.x) || 0;
  const oz = Number(host._frameMembrane?.origin?.z) || 0;
  const fm = host.state?.render?.floorMarks;
  const marks = fm && typeof fm.addWakeChar === 'function' ? fm : null;
  for (const wake of wakes.values()) updateWake(wake, tick, reduced, host.scene, ox, oz, marks);
}

export function fireBrazierVisualDiagnostics() {
  let points = 0;
  for (const wake of wakes.values()) {
    if (wake.mesh?.visible) points += wake.mesh.count;
  }
  return { braziers: roots.size, wakePoints: points };
}
