// Induction Crucible presentation (the 'fire' hazard kind). The package owns the caged body; this
// module draws its neon and the heat wake. The hazard owner supplies every wake point, mode edge and
// status receipt; entity and combat state stay read-only here.
//
// Until the casing cracks, the induction pulse climbs the coil in
// escapement steps, a lit head ticks round the crown's dial like a chronometer, and the melt in the
// mouth flares on every step. A crack vents plasma and the dial fills toward rupture. A swung or
// thrown Crucible leaves a molten wake along its path. One program draws it all.
import * as THREE from 'three';
import { publishDynamicPrefix } from '../dynamicBufferRanges.js';
import { bindHazardOwner, sameHazardOwner } from './hazardVisualOwner.js';
import { CRUCIBLE_RUPTURE, firePotDamage } from '../../data/redBarrel.js';
import { INDUCTION_CRUCIBLE } from '../../data/hazardTotems.js';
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

// One sample of liquid slag, cast along the actual flight path. Cross the
// hot stream with tilted sheets so it still has depth from the low camera.
// The hull-height flare and its cooling flecks share the same instanced draw.
function wakeGeometry() {
  const s = sink(), stream = [];
  const orange = new THREE.Color(1.4, .102, .004);
  const coal = new THREE.Color(.78, .027, .004);
  function vertex(x, y, z, rgb, opacity, u, band) {
    stream.push(u, band);
    return s.vertex(x, y, z, rgb, opacity);
  }
  function ribbon(band, width, height, side, tilt, opacity, length, crest) {
    const steps = band === 1 ? 7 : 11;
    const profile = band > 3 ? [-1, 0, 1] : [-1, -.38, 0, .38, 1];
    let last;
    for (let j = 0; j <= steps; j++) {
      const u = j / steps;
      const wave = Math.sin(Math.PI * u);
      const a = u * 7.5 + band * 1.71;
      const x = (1 - 2 * u) * 20 * length;
      const y = height + wave * Math.sin(a * .75) * 3;
      const z = side + Math.cos(a) * wave * 3;
      const r = width * Math.sqrt(wave) * (1 + .24 * Math.sin(a * 1.3));
      const across = r * Math.cos(tilt), rise = r * Math.sin(tilt);
      const row = [];
      for (const t of profile) {
        const d = Math.abs(t);
        row.push(vertex(x, y + rise * t, z + across * t, d === 0 ? crest : d < 1 ? orange : coal,
          opacity * (1 - d) ** 2 * wave, u, band));
      }
      if (last) for (let k = 0; k + 1 < row.length; k++) {
        s.indices.push(last[k], row[k], last[k + 1], row[k], row[k + 1], last[k + 1]);
      }
      last = row;
    }
  }
  ribbon(1, INDUCTION_CRUCIBLE.charged.reachWu, -8, 0, .04, .27, 1.70, orange);
  ribbon(2, 14, -4, 1, .22, .56, 1.51, HOT);
  ribbon(3, 10, -1, -2, 1.24, .42, 1.3, NEON);
  ribbon(4, 4.5, 1, -8, -.49, .36, 1.26, HOT);
  ribbon(5, 4.5, -3, 9, .74, .43, 1.16, NEON);
  // Fragments shed from opposite lips arc out and fall onto the floor.
  for (let i = 0; i < 8; i++) {
    const x = Math.sin(i * 4.1) * 13.2, y = 4 * Math.cos(i * 2.4), z = (i % 2 ? -1 : 1) * (6 + i);
    const head = vertex(x + 2.8, y, z, HOT, 1, 0, 6 + i);
    vertex(x - 3.2, y - .8, z - .7, NEON, 0, 1, 6 + i);
    vertex(x - 1.2, y + .8, z + .7, NEON, 0, .75, 6 + i);
    vertex(x, y - .6, z + .85, NEON, 0, .45, 6 + i);
    s.indices.push(head, head + 1, head + 2, head, head + 2, head + 3);
  }
  const geometry = s.build();
  geometry.setAttribute('slag', new THREE.Float32BufferAttribute(stream, 2));
  geometry.boundingSphere.radius += 22;
  return geometry;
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
    uniforms: { uRoll: { value: 1 }, uPour: { value: 0 } },
    vertexShader: /* glsl */`
      #include <common>
      #include <color_pars_vertex>
      attribute vec2 slag;
      uniform float uRoll;
      varying vec4 vPool;
      void main() {
        vPool = vec4(0.);
        #include <color_vertex>
        #include <begin_vertex>
        #if defined(USE_INSTANCING) && defined(USE_COLOR_ALPHA)
          if (slag.y > 0.) {
            // The instance cools on the simulation tick. No wall clock:
            // an unpaused trail rolls and spits, a paused one holds still.
            float age = uRoll * clamp(1. - instanceColor.r / .90, 0., 1.);
            float seed = dot(instanceMatrix[3].xz, vec2(.147, .212));
            float lengthScale = length(instanceMatrix[0].xyz);
            float density = min(1., .10 + (lengthScale - .5) * 1.55);
            float a = seed + slag.y * 2.42 + .83 * sin(seed * 1.8);
            if (slag.y < 6.) {
              float bend = a + slag.x * 5.4 - age * 8.;
              float swell = slag.y == 1. ? .35 : 1. + .7 * age;
              transformed.z += swell * (4.8 * sin(bend) + 1.35 * cos(1.7 * bend));
              transformed.y += swell * (4. * cos(bend * .82) + 6. * age);
            } else {
              float toss = sin(a);
              transformed.z += age * (toss * 14. + sign(position.z) * 11.);
              transformed.y += age * (36. + 18. * cos(a) - 63. * age);
              transformed.x -= 20. * age * (.6 + toss);
            }
            vColor.a *= density * smoothstep(0., .23, instanceColor.r);
          }
        #endif
        #include <project_vertex>
        #if defined(USE_INSTANCING) && defined(USE_COLOR_ALPHA)
          if (dot(normal, normal) > 0.5) {
            // Only the melt uses spheres. Its first instance is the bath,
            // all later instances are the pressure jets and falling drops.
            if (gl_InstanceID == 0) vPool = vec4(position, instanceColor.r);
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
      varying vec4 vPool;
      uniform float uPour;

      // Convect the cooler skin around the mouth. Thin hot seams show
      // through first, then open wider when pressure breaks the casing.
      vec3 moltenBath(vec2 p, float heat) {
        float r = length(p);
        float t = uPour;
        float curl = 2.9 * r - .47 * t + .18 * sin(5. * p.y + t);
        float c = cos(curl), s = sin(curl);
        vec2 q = mat2(c, s, -s, c) * p;
        q += .12 * sin(6. * q.yx + vec2(t, -t * .75));
        float seam = abs(sin(7. * q.x + .8 * sin(14. * q.y + t))
          + .68 * cos(9. * q.y + .65 * cos(13. * q.x - t)));
        float hot = 1. - smoothstep(.04, .16 + .23 * heat, seam);
        float vein = 1. - smoothstep(.0, .09, seam);
        vec3 lava = mix(vec3(.38, .012, .001), vec3(1.45, .29, .009), .25 + .70 * hot);
        lava += vec3(.65, .55, .21) * vein;
        float lip = 1. - smoothstep(.76, .98, r);
        return lava * lip * (heat * .82 + .18);
      }
      void main() {
        vec4 diffuseColor = vec4(1.0);
        #include <color_fragment>
        if (vPool.w > 0.) {
          if (vPool.y < 0.) discard;
          diffuseColor = vec4(moltenBath(vPool.xz, vPool.w), 1.);
        }
        gl_FragColor = diffuseColor;
        #include <colorspace_fragment>
      }
    `,
  });
  material.defaultAttributeValues.normal = [0, 0, 0];
  material.defaultAttributeValues.slag = [0, 0];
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
  mesh.material.uniforms.uRoll.value = reduced ? 0 : 1;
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
      // Align the wash down the local tangent. Give fast throws a longer
      // stream. A resting pot doesn't stack fifteen white holes in one spot.
      const dx = to.x - from.x, dz = to.z - from.z;
      const span = Math.hypot(dx, dz) / (from === point || to === point ? 1 : 2);
      const turn = Math.atan2(-dz, dx);
      pose.position.set(point.x, 0, point.z);
      pose.rotation.set(0, turn, 0);
      pose.scale.set(.5 + Math.min(1.2, span * .0335), 1, .96 + .11 * Math.sin(point.tick * 1.8));
      pose.updateMatrix();
      mesh.setMatrixAt(live, pose.matrix);
      wake.pointSlots[live] = i;
      layoutChanged = true;
    }
    // The white stream cools through orange as green and blue fall away.
    const fresh = 1 - age / WAKE_LIFETIME;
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
  if (resources) resources.neon.uniforms.uPour.value = reduced ? 0 : now;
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
