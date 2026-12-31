// Induction Crucible presentation (the 'fire' hazard kind). The package owns the caged body; this
// module draws its neon and the heat wake. The hazard owner supplies every wake point, mode edge and
// status receipt; entity and combat state stay read-only here.
//
// Until the casing cracks, the induction pulse climbs the coil in
// escapement steps, a lit head ticks round the crown's dial like a chronometer, and the melt in the
// mouth flares on every step. A crack vents plasma and the dial fills toward rupture. A towed pot (and
// a rank-3 Flame hull, combat/statuses.js) leaves a chain of white-hot toothed slag rings on the
// deck that cool to orange and go out. One additive program draws all of it, so one prewarm covers it.
import * as THREE from 'three';
import { publishDynamicPrefix } from '../dynamicBufferRanges.js';
import { bindHazardOwner, sameHazardOwner } from './hazardVisualOwner.js';
import { CRUCIBLE_RUPTURE, firePotDamage } from '../../data/redBarrel.js';
import { INDUCTION_CRUCIBLE } from '../../data/hazardTotems.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';

const TAU = Math.PI * 2;
const LOOK = INDUCTION_CRUCIBLE.look;
const TURNS = LOOK.coilTurnY.length;
const TICKS = LOOK.crownTicks;
// Lit ticks trailing the escapement head round the dial.
const TICK_TRAIL = 6;
const PLUME = 12, SPARKS = 7;
const up = new THREE.Vector3(0, 1, 0), tangent = new THREE.Vector3();
const WAKE_LIMIT = INDUCTION_CRUCIBLE.charged.pointLimit;
// One char per three wake samples (a sample lands every 6 ticks): a dotted burn trail, about 3 a second.
const WAKE_CHAR_TICKS = 18;
const WAKE_LIFETIME = INDUCTION_CRUCIBLE.charged.pointLifetimeTicks;
const WAKE_TEETH = 8;
const roots = new Map();
const wakes = new Map();
const modes = new Map();      // crucible id -> true while charged (the hazard owner's mode edges)
const pose = new THREE.Object3D();
const color = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);
let resources = null;
let boundBus = null;
let unsubs = [];

// HDR colours (past 1, tone mapping off) so the neon feeds the bloom like the game's other energy.
const NEON = new THREE.Color(LOOK.neonColor).multiplyScalar(2.4);
const HOT = new THREE.Color(LOOK.hotColor).multiplyScalar(2.9);

/** A geometry builder's vertex sink: position plus an RGBA colour per corner. */
function sink() {
  const positions = [];
  const colors = [];
  const indices = [];
  return {
    positions, colors, indices,
    vertex(x, y, z, rgb, alpha) {
      positions.push(x, y, z);
      colors.push(rgb.r, rgb.g, rgb.b, alpha);
      return positions.length / 3 - 1;
    },
    build() {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
      geometry.setIndex(indices);
      geometry.computeBoundingSphere();
      return geometry;
    },
  };
}

/** A unit neon band round a vertical axis: radius 1, height 1, hot along its middle, soft at both edges. */
function bandGeometry(segments = 40) {
  const s = sink();
  const rows = [[-0.5, 0], [0, 1], [0.5, 0]];
  const core = NEON.clone().lerp(HOT, 0.22);
  for (const [y, alpha] of rows) {
    for (let i = 0; i <= segments; i++) {
      const a = i * TAU / segments;
      s.vertex(Math.cos(a), y, Math.sin(a), alpha ? core : NEON, alpha);
    }
  }
  const stride = segments + 1;
  for (let row = 0; row < rows.length - 1; row++) {
    for (let i = 0; i < segments; i++) {
      const a = row * stride + i;
      const b = a + stride;
      s.indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return s.build();
}

/** One dial tick lying flat on the crown: unit length along +x (radial), unit width. */
function tickGeometry() {
  const s = sink();
  const amber = HOT.clone().lerp(NEON, 0.35);
  const v = [
    s.vertex(-0.5, 0, -0.5, amber, 1), s.vertex(0.5, 0, -0.5, amber, 1),
    s.vertex(-0.5, 0, 0.5, amber, 1), s.vertex(0.5, 0, 0.5, amber, 1),
  ];
  s.indices.push(v[0], v[2], v[1], v[1], v[2], v[3]);
  return s.build();
}

// A soft volume, flattened for the pool and stretched along the escaping jets.
// The other neon pieces have no normals and keep their painted vertex falloff.
function meltGeometry() {
  const shape = new THREE.SphereGeometry(1, 12, 8);
  const rgba = new THREE.BufferAttribute(new Float32Array(shape.attributes.position.count * 4), 4);
  for (let i = 0; i < rgba.count; i++) rgba.setXYZW(i, HOT.r, HOT.g, HOT.b, 1);
  shape.setAttribute('color', rgba);
  return shape;
}

/**
 * One wake mark: a flat toothed slag ring on the deck. A white-hot line runs round its middle; the
 * teeth carry the neon out to a hard edge so the gear reads at chase zoom.
 */
function wakeGeometry() {
  const s = sink();
  const segments = WAKE_TEETH * 4;
  const mid = HOT.clone().lerp(NEON, 0.25);
  const rows = [];
  for (let i = 0; i < segments; i++) {
    const a = i * TAU / segments;
    const tooth = Math.floor(i / 2) % 2 === 0;
    const outer = tooth ? 1 : 0.76;
    rows.push([
      s.vertex(0.42 * Math.cos(a), 0, 0.42 * Math.sin(a), NEON, 0),
      s.vertex(0.6 * Math.cos(a), 0, 0.6 * Math.sin(a), mid, 1),
      s.vertex(outer * Math.cos(a), 0, outer * Math.sin(a), NEON, 0.6),
    ]);
  }
  for (let i = 0; i < segments; i++) {
    const p = rows[i];
    const q = rows[(i + 1) % segments];
    for (let k = 0; k < 2; k++) s.indices.push(p[k], q[k], p[k + 1], q[k], q[k + 1], p[k + 1]);
  }
  return s.build();
}

function neonMaterial() {
  // Pigment and falloff are built into each mesh's vertex colours; the instance colour is the
  // brightness the escapement (or the wake's cooling) sets. No texture, one tiny fragment.
  const material = new THREE.ShaderMaterial({
    name: 'SF_Crucible_Induction_Neon',
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      #include <common>
      #include <color_pars_vertex>
      void main() {
        #include <color_vertex>
        #include <begin_vertex>
        #include <project_vertex>
        #if defined(USE_INSTANCING) && defined(USE_COLOR_ALPHA)
          if (dot(normal, normal) > 0.5) {
            // View ray in the unscaled sphere, so a thin jet stays soft even end on.
            mat3 axes = mat3(modelViewMatrix) * mat3(instanceMatrix);
            vec3 lengths2 = vec3(dot(axes[0], axes[0]), dot(axes[1], axes[1]), dot(axes[2], axes[2]));
            vec3 ray = normalize((-mvPosition.xyz * axes) / lengths2);
            float depth = max(0.0, dot(ray, normal));
            float glow = depth * depth;
            vColor.a *= glow * glow;
            vColor.rgb *= mix(vec3(1., .08, .01), vec3(1.), glow);
          }
        #endif
      }
    `,
    fragmentShader: /* glsl */`
      #include <common>
      #include <color_pars_fragment>
      void main() {
        vec4 diffuseColor = vec4(1.0);
        #include <color_fragment>
        gl_FragColor = diffuseColor;
        #include <colorspace_fragment>
      }
    `,
  });
  material.defaultAttributeValues.normal = [0, 0, 0];
  material.userData.spacefaceSharedAsset = true;
  return material;
}

function shared() {
  if (resources) return resources;
  resources = {
    neon: neonMaterial(),
    band: bandGeometry(),
    tick: tickGeometry(),
    melt: meltGeometry(),
    wake: wakeGeometry(),
  };
  return resources;
}

function instanced(geometry, count, name, renderOrder) {
  const mesh = new THREE.InstancedMesh(geometry, shared().neon, count);
  mesh.name = name;
  mesh.renderOrder = renderOrder;
  for (let i = 0; i < count; i++) mesh.setColorAt(i, WHITE);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.userData.borrowedGeometryMaterial = true;
  return mesh;
}

// Two splits vent through the copper shoulder. Pin the roots to the metal and let the
// hot end stream back with the tow. The droplets reuse the mouth's draw and shader.
function vent(body, now, entity, pressure, reduced) {
  const { melt, radius } = body;
  if (!pressure) { melt.count = 1; return; }
  const t = reduced ? 0 : now;
  if (reduced && body.stillPressure === pressure && melt.count > 1) return;
  body.stillPressure = reduced ? pressure : 0;
  const k = radius / INDUCTION_CRUCIBLE.radius;
  const vx = reduced ? 0 : entity?.vel?.x || 0, vz = reduced ? 0 : entity?.vel?.z || 0;
  const m = melt.parent.matrixWorld.elements;
  const lag = -Math.min(0.14, 32 / Math.max(1, Math.hypot(vx, vz)));
  const dx = lag * (m[0] * vx + m[2] * vz), dz = lag * (m[8] * vx + m[10] * vz);
  const reach = 17 + 11 * pressure;
  let next = 1;
  for (let side = -1; side <= 1; side += 2) {
    // One broad wash of cooler vapour, a narrow core curling through it, then ejected flecks.
    for (let j = 0; j < 2 * PLUME + SPARKS; j++) {
      const spark = j >= 2 * PLUME, core = j >= PLUME && !spark;
      const u = spark ? (t * 1.33 + j / SPARKS + side * 0.17) % 1 : (j % PLUME) / PLUME;
      const a = 6.2 * u - 6 * t + side;
      const wave = Math.sin(a), slope = wave + u * 6.2 * Math.cos(a);
      const shear = spark ? 16 * Math.sin(j * 2.4) : 0;
      const x = side * reach * (spark ? 1.35 : 1) + dx;
      const y = spark ? 91 * (1 - u) - 7 : 19 + 5 * wave;
      const z = dz + side * (9 * wave + shear);
      const width = spark ? .68 : (core ? 2.3 : 8 + 1.4 * Math.cos(2 * a)) * (1 - .82 * u);
      tangent.set(x, spark ? y - 91 * u : 19 + 5 * slope, dz + side * (9 * slope + shear));
      const length = spark ? 2.4 : 3.5 + tangent.length() / PLUME;
      pose.position.set((side * 15 + u * x) * k, (LOOK.crownY + u * y) * k, (side * 3 + u * z) * k);
      pose.quaternion.setFromUnitVectors(up, tangent.normalize());
      pose.scale.set(width * k, length * k, width * k);
      pose.updateMatrix();
      melt.setMatrixAt(next, pose.matrix);
      const fade = (1 - u) * (spark ? 2 : core ? .78 : .28);
      melt.setColorAt(next++, color.setRGB(1, (core ? .72 : .22) * (1 - u), core ? .15 : .026).multiplyScalar(fade));
    }
  }
  melt.count = next;
  publishDynamicPrefix(melt.instanceMatrix, next);
  publishDynamicPrefix(melt.instanceColor, next);
}

function updateCrucible(body, now, charged, reduced, entity) {
  const damage = firePotDamage(entity);
  const cracked = damage >= CRUCIBLE_RUPTURE.primeDamage;
  const fill = cracked ? Math.min(TICKS, Math.floor(TICKS * damage / CRUCIBLE_RUPTURE.burstDamage)) : 0;
  vent(body, now, entity, fill / TICKS, reduced);
  const hz = charged ? LOOK.stepHz.charged : LOOK.stepHz.dormant;
  // The escapement integrates sim time at the current rate, so a latch or release changes its pace
  // without the head jumping round the dial; it stands still while the sim is paused.
  const elapsed = Number.isFinite(body.lastNow) ? Math.max(0, now - body.lastNow) : 0;
  body.lastNow = now;
  if (!reduced) body.clock += elapsed * hz;
  const clock = reduced ? 0 : body.clock;
  const step = Math.floor(clock);
  if (step !== body.step || charged !== body.charged || reduced !== body.reduced || fill !== body.fill) {
    body.fill = fill;
    body.step = step;
    body.charged = charged;
    body.reduced = reduced;
    // The induction pulse climbs the turns bottom to top, one turn a step, the last turn still warm.
    const base = charged ? 0.42 : 0.2;
    for (let i = 0; i < TURNS; i++) {
      const lag = ((step - i) % TURNS + TURNS) % TURNS;
      const k = reduced ? (charged ? 0.8 : 0.5) : lag === 0 ? 1 : lag === 1 ? 0.55 : base;
      body.coil.setColorAt(i, cracked ? color.setRGB(1.45, 0.25, 0.1) : color.setScalar(k));
    }
    body.coil.instanceColor.needsUpdate = true;
    // The dial: a lit head ticks round, a fading trail behind it; the four quarter marks never go dark.
    const head = ((step % TICKS) + TICKS) % TICKS;
    for (let j = 0; j < TICKS; j++) {
      const behind = (head - j + TICKS) % TICKS;
      const rest = j % (TICKS / 4) === 0 ? 0.3 : (charged ? 0.07 : 0.035);
      const k = reduced ? rest + 0.2 : behind < TICK_TRAIL ? Math.max(rest, 1 - behind / TICK_TRAIL) : rest;
      body.ticks.setColorAt(j, !cracked ? color.setScalar(k)
        : j < fill ? color.setRGB(1.6, 0.94, 0.55) : color.setScalar(0.035));
    }
    body.ticks.instanceColor.needsUpdate = true;
  }
  // The melt flares on each step and settles until the next.
  const flare = reduced ? 0.5 : 1 - (clock - step);
  const melt = (cracked ? 1.8 : charged ? 1.05 : 0.7) + (charged ? 0.35 : 0.22) * flare * flare;
  if (melt !== body.meltLevel) {
    body.meltLevel = melt;
    body.melt.setColorAt(0, color.setScalar(melt));
    body.melt.instanceColor.needsUpdate = true;
  }
}

/** Called by the totem facade (hazardArcVfx.js) on the package boundary for every 'fire' body. */
export function buildInductionCrucibleVisual(entity, root = new THREE.Group()) {
  const previous = roots.get(entity.id);
  const handoff = previous && sameHazardOwner(previous, entity);
  if (previous && !handoff) previous.userData.disposeOwned();
  bindHazardOwner(root, entity);
  const radius = Number(entity.radius) > 0 ? Number(entity.radius) : INDUCTION_CRUCIBLE.radius;
  const k = radius / INDUCTION_CRUCIBLE.radius;
  root.name = 'HazardInductionCrucible';

  // Neon inlay on the copper turns.
  const coil = instanced(shared().band, TURNS, 'crucible-coil-neon', 6);
  for (let i = 0; i < TURNS; i++) {
    pose.position.set(0, LOOK.coilTurnY[i] * k, 0);
    pose.rotation.set(0, 0, 0);
    pose.scale.set(LOOK.coilTurnR * k, 2.2 * k, LOOK.coilTurnR * k);
    pose.updateMatrix();
    coil.setMatrixAt(i, pose.matrix);
  }
  // The dial ticks lying on the crown, pointing out from the axis.
  const ticks = instanced(shared().tick, TICKS, 'crucible-escapement', 7);
  for (let j = 0; j < TICKS; j++) {
    const a = j * TAU / TICKS;
    const major = j % (TICKS / 4) === 0;
    pose.position.set(Math.cos(a) * LOOK.crownTickR * k, LOOK.crownY * k + 0.12, Math.sin(a) * LOOK.crownTickR * k);
    pose.rotation.set(0, -a, 0);
    pose.scale.set((major ? 5 : 3.4) * k, 1, (major ? 1.8 : 1.2) * k);
    pose.updateMatrix();
    ticks.setMatrixAt(j, pose.matrix);
  }
  // The melt, just above the pot's floor inside the mouth.
  const melt = instanced(shared().melt, 1 + 2 * (2 * PLUME + SPARKS), 'crucible-melt', 6);
  melt.count = 1;
  melt.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pose.position.set(0, LOOK.meltY * k, 0);
  pose.rotation.set(0, 0, 0);
  pose.scale.set(LOOK.meltR * k, 1, LOOK.meltR * k);
  pose.updateMatrix();
  melt.setMatrixAt(0, pose.matrix);
  for (const mesh of [coil, ticks, melt]) {
    mesh.computeBoundingSphere();
    root.add(mesh);
  }

  // Bound the fastest trailing sparks even in the first frame after a crack.
  melt.boundingSphere.set(pose.position, 110 * k);

  const body = {
    radius, coil, ticks, melt, step: NaN, charged: false, reduced: false, meltLevel: NaN,
    // Each crucible starts its escapement at its own phase; the first drawn frame starts its clock.
    clock: (Number(entity.id) || 0) * 0.37, lastNow: NaN,
  };
  updateCrucible(body, NaN, false, false);
  root.userData.kind = 'prop';
  root.userData.hazardTotem = 'fire';
  root.userData.hazardCrucible = body;
  let disposed = false;
  root.userData.disposeOwned = () => {
    if (disposed) return;
    disposed = true;
    for (const mesh of [coil, ticks, melt]) mesh.dispose();
    if (roots.get(entity.id) !== root) return;
    roots.delete(entity.id);
    modes.delete(entity.id);
    clearWake(entity.id);
  };
  canonicalizeObjectSurfaceProgramKeys(root);
  roots.set(entity.id, root);
  if (handoff && previous !== root) previous.userData.disposeOwned();
  return root;
}

/** Warm the induction program (instanced, with instance colour) before the player sees it. */
export function createFireHazardPrewarmGroup() {
  const s = shared();
  const group = new THREE.Group();
  group.name = 'SF_Precompile_InductionCrucible';
  for (const geometry of [s.band, s.wake]) {
    const mesh = new THREE.InstancedMesh(geometry, s.neon, 1);
    mesh.setColorAt(0, WHITE);
    group.add(mesh);
  }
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

function clearWake(id) {
  const wake = wakes.get(id);
  if (wake) { releaseWake(wake); wakes.delete(id); }
}

function bind(bus) {
  if (!bus || bus === boundBus) return;
  for (const off of unsubs) if (typeof off === 'function') off();
  boundBus = bus;
  unsubs = [];
  unsubs.push(bus.on('hazard:fireWake', payload => {
    if (payload?.kind !== 'fire' || payload.entityId == null || !Array.isArray(payload.points)) return;
    if (!roots.has(payload.entityId)) return;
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
  unsubs.push(bus.on('hazard:totemMode', payload => {
    if (payload?.kind !== 'fire' || payload.coilId == null) return;
    if (roots.has(payload.coilId)) modes.set(payload.coilId, payload.mode === 'charged');
  }));
  const reset = () => {
    for (const wake of wakes.values()) releaseWake(wake);
    wakes.clear();
    modes.clear();
  };
  unsubs.push(bus.on('game:started', reset), bus.on('save:loaded', reset), bus.on('sector:exit', reset));
}

function ensureWake(wake, scene) {
  if (!wake.mesh) {
    const mesh = instanced(shared().wake, WAKE_LIMIT, 'hazard-induction-wake', 5);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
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
      // Each ring keeps the turn it was cast at: a stepped offset of the tow heading, never a spin.
      const turn = Math.atan2(to.z - from.z, from.x - to.x) + (Math.abs(Math.trunc(point.tick)) % WAKE_TEETH) * (TAU / WAKE_TEETH / 3);
      const size = 6.6 + (Math.abs(Math.trunc(point.tick) * 7) % 17) * 0.09;
      pose.position.set(point.x, FOUNDRY_FLOOR_TOP_Y + 0.8, point.z);
      pose.rotation.set(0, turn, 0);
      pose.scale.set(size, 1, size);
      pose.updateMatrix();
      mesh.setMatrixAt(live, pose.matrix);
      wake.pointSlots[live] = i;
      layoutChanged = true;
    }
    // The ring cools from white-hot through orange to out: green and blue fall faster than red.
    const fresh = 1 - age / WAKE_LIFETIME;
    // A brief exposed cut leaves a longer, much duller red edge, then char.
    const fade = fresh * (reduced ? .60 : .90);
    const core = fade * fade * (.45 + .55 * fresh * fresh);
    mesh.setColorAt(live, color.setRGB(fade, core, core * fade));
    live += 1;
  }

  const membershipChanged = mesh.count !== live;
  mesh.count = live;
  mesh.visible = live > 0;
  if (live > 0) {
    // Only live points receive a colour. Any returning point gets both
    // attributes rewritten before it becomes part of the visible prefix.
    publishDynamicPrefix(mesh.instanceColor, live);
    if (layoutChanged || membershipChanged) {
      publishDynamicPrefix(mesh.instanceMatrix, live);
      mesh.computeBoundingSphere();
    }
  }
  wake.dirty = false;
  wake.lastTick = tick;
  wake.reduced = reduced;
}

export function updateInductionCrucibleVisuals(host, simNow, dt, a11y) {
  if (!host?.scene) return;
  bind(host.bus);
  const now = Number.isFinite(simNow) ? simNow : 0;
  const tick = Number.isInteger(host.state?.tick) ? host.state.tick : Math.floor(now * 60);
  const reduced = Boolean(a11y?.reducedMotion || a11y?.motionReduce || a11y?.reducedFlash || a11y?.flashReduce);
  for (const [id, root] of roots) {
    let ancestor = root.parent;
    while (ancestor && ancestor !== host.scene) ancestor = ancestor.parent;
    if (!ancestor) {
      if (!sameHazardOwner(root, host.state?.entities?.get(id))) root.userData.disposeOwned();
      else clearWake(id);
      continue;
    }
    if (root.visible) updateCrucible(root.userData.hazardCrucible, now, modes.get(id) === true, reduced,
      host.state?.entities?.get(id));
  }
  if (wakes.size === 0) return;
  const ox = Number(host._frameMembrane?.origin?.x) || 0;
  const oz = Number(host._frameMembrane?.origin?.z) || 0;
  const fm = host.state?.render?.floorMarks;
  const marks = fm && typeof fm.addWakeChar === 'function' ? fm : null;
  for (const [id, wake] of wakes) {
    updateWake(wake, tick, reduced, host.scene, ox, oz, marks);
    if (!wake.mesh?.count) { releaseWake(wake); wakes.delete(id); }
  }
}

export function inductionCrucibleVisualDiagnostics() {
  let points = 0;
  for (const wake of wakes.values()) {
    if (wake.mesh?.visible) points += wake.mesh.count;
  }
  return { crucibles: roots.size, wakePoints: points };
}
