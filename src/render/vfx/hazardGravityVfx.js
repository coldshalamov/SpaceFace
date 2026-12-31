// Gravity Core presentation: dust falling to the core along the pull, and a faint lens smear of
// starlight close to it. Lighting on the room, not a decal: there is no drawn ring, the reach reads
// through the bodies and motes that move inside it. One module per totem kind, registered by
// hazardArcVfx.js; the hazard owner (src/systems/hazardTotems.js) supplies the mode by event only.
//
// Cost: one instanced draw (up to 150 streaks, 30 Hz matrix writes) and one soft quad per core. Both
// materials are prewarmed (createGravityHazardPrewarmGroup) so no compile lands in flight (R27).
import * as THREE from 'three';
import { publishDynamicPrefix } from '../dynamicBufferRanges.js';
import { retainGravityBend, releaseGravityBend } from '../forceLanguage/flowEnvironment.js';
import { GRAVITY_CORE } from '../../data/hazardTotems.js';

export const GRAVITY_DUST_MAX = 150;
const DUST_DORMANT = 80;
/** The interior smear tightens while the outer field follows the pull. */
export const GRAVITY_LENS_WU = 260;
const GRAVITY_LENS_CHARGED_WU = 205;
const TAU = Math.PI * 2;
const DUST_Y = 4;
const GLOW_Y = 1.6;

let shared = null;

function sharedResources() {
  if (shared) return shared;
  shared = {
    box: new THREE.BoxGeometry(1, 1, 1),
    quad: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  };
  shared.box.userData.sharedHazard = true;
  shared.quad.userData.sharedHazard = true;
  return shared;
}

export function gravityDustMaterial() {
  return new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false, fog: false,
  });
}

/** Faint cold light with curved starlight smears that wind in toward the core; fades to nothing at the edge. */
export function gravityLensMaterial() {
  return new THREE.ShaderMaterial({
    name: 'SF_Hazard_Gravity_Lens',
    vertexShader: `uniform float uFieldRatio; varying vec2 vP;
      void main() {
        vP = position.xz * 2.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position * uFieldRatio, 1.0);
      }`,
    fragmentShader: `uniform float uFieldRatio; uniform float uClock; uniform float uCharge; uniform float uStrength; uniform float uLoad; varying vec2 vP;
      void main() {
        float r = length(vP);
        if (r <= 0.10 || r >= 1.0) discard;
        float ang = atan(vP.y, vP.x);
        float falloff = pow(max(0.0, 1.0 - r * uFieldRatio), 3.1) * (1.0 - smoothstep(.8, 1.0, r));
        float spiral = log(r);
        float smear = 0.5 + 0.5 * sin(ang * 7.0 + spiral * 8.0 - uClock * (0.6 + uCharge * 0.9));
        float fine = 0.5 + 0.5 * sin(ang * 19.0 - spiral * 15.0 - uClock * 1.7);
        float streak = mix(0.62, 1.0, mix(smear, fine, 0.3));
        float core = smoothstep(0.10, 0.22, r);
        vec3 cold = vec3(0.30, 0.66, 1.0);
        vec3 white = vec3(0.82, 0.92, 1.0);
        vec3 col = mix(cold, white, uCharge * 0.45 + (1.0 - r) * 0.2);
        // Hot metal in the inner streaks. The cold outer edge still marks the field's reach.
        float metal = uLoad * (1.0 - smoothstep(.18, .66, r)) * smear;
        col = mix(col, vec3(1.0, .63, .19), metal);
        float a = (falloff * streak * core + smoothstep(.982, .996, r) * 1.6) * uStrength;
        a += metal * core * .34;
        // AdditiveBlending already weights RGB by source alpha. Keep the faint
        // outer spiral visible without blowing out the charged centre.
        gl_FragColor = vec4(col * 0.28, a);
        #include <colorspace_fragment>
      }`,
    uniforms: { uFieldRatio: { value: 1 }, uClock: { value: 0 }, uCharge: { value: 0 }, uStrength: { value: 0.3 }, uLoad: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
}

function unit(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Inward speed (WU/s) at distance r: the pull is felt harder near the core, and a charged core hauls three times as hard. */
export function gravityDustSpeed(r, reach, charge) {
  const near = Math.max(0, 1 - r / Math.max(1, reach));
  const accel = GRAVITY_CORE.dormant.acceleration + (GRAVITY_CORE.charged.acceleration - GRAVITY_CORE.dormant.acceleration) * charge;
  return 14 + accel * (0.55 + near * 1.3);
}

const pose = new THREE.Object3D();
const tint = new THREE.Color();

/** Build the effect as a child group of the core's visual root. */
export function attachGravityFx(root, entity) {
  const s = sharedResources();
  const group = new THREE.Group();
  group.name = 'hazard-gravity-fx';
  const lensMat = gravityLensMaterial();
  const lens = new THREE.Mesh(s.quad, lensMat);
  lens.name = 'hazard-gravity-lens';
  lens.position.y = GLOW_Y;
  lens.renderOrder = 2;
  // The fragment shader discards outside the unit disc. Its vertex scale
  // varies per core, so put the bound on the object, never the shared quad.
  lens.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.5);
  group.add(lens);
  const dustMat = gravityDustMaterial();
  const dust = new THREE.InstancedMesh(s.box, dustMat, GRAVITY_DUST_MAX);
  dust.name = 'hazard-gravity-dust';
  dust.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, DUST_Y, 0), 0);
  dust.renderOrder = 3;
  dust.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const rand = unit(0x6a9e + (Number(entity.id) || 0) * 7919);
  const throat = (Number(entity.radius) || GRAVITY_CORE.radius) * 1.3;
  const reach = GRAVITY_CORE.dormant.reachWu;
  const motes = [];
  for (let i = 0; i < GRAVITY_DUST_MAX; i++) {
    motes.push({ r: throat + rand() * (reach - throat), a: rand() * TAU, len: 3.5 + rand() * 5, swirl: 0.4 + rand() * 0.6, y: (rand() - 0.5) * 6 });
    dust.setColorAt(i, tint.setRGB(0, 0, 0));
  }
  dust.instanceColor.setUsage(THREE.DynamicDrawUsage);
  group.add(dust);
  root.add(group);
  const fx = { bend: {}, group, lens, lensMat, dust, dustMat, motes, rand, throat, reach, load: 0, charge: 0, lastNow: NaN, acc: 0, clock: 0 };
  stepDust(fx, 0, false);
  return fx;
}

export function disposeGravityFx(fx) {
  if (!fx) return;
  releaseGravityBend(fx.bend);
  fx.dust.dispose();
  fx.lensMat.dispose();
  fx.dustMat.dispose();
  fx.group.removeFromParent();
}

function stepDust(fx, dt, reduced) {
  const { motes, dust, rand, throat } = fx;
  const reach = fx.reach;
  let dustRadius = reach;
  const pace = reduced ? 0 : 1;
  const count = fx.charge > 0.5 ? GRAVITY_DUST_MAX : Math.round(DUST_DORMANT + (GRAVITY_DUST_MAX - DUST_DORMANT) * fx.charge * 2);
  // The flying field is much smaller. Leave enough space to see which
  // wrecks are going to hit, even at full charge.
  const live = Math.min(count, Math.ceil(GRAVITY_DUST_MAX * reach / GRAVITY_CORE.charged.reachWu));
  const glowGain = 0.16 + 0.5 * fx.charge;
  fx.dustCharge = fx.charge;
  fx.dustLoad = fx.load;
  const pull = 1 + fx.load * GRAVITY_CORE.gather.pullBonus;
  for (let i = 0; i < GRAVITY_DUST_MAX; i++) {
    const m = motes[i];
    if (m.r > reach) m.r = throat + (reach - throat) * (0.6 + rand() * 0.4);
    const v = gravityDustSpeed(m.r, reach, fx.charge) * pull;
    m.r -= v * dt * pace;
    m.a += (m.swirl * 70 / Math.max(m.r, throat)) * dt * pace;
    if (m.r < throat) { m.r = reach * (0.8 + rand() * 0.2); m.a = rand() * TAU; }
    // Even the dark tail falls and respawns in seed order. Only the front
    // of the stream needs a pose, and every returning row gets a fresh one.
    if (i >= live) continue;
    // Orient along the actual inward velocity plus tangential drift.
    const speed = v;
    const tangent = m.swirl * 70;

    pose.rotation.set(0, -m.a + Math.atan2(tangent, speed), 0);
    pose.scale.set(Math.max(0.001, m.len * (0.45 + speed / 220)), 0.501, 0.501);
    // Keep the whole streak, including the box corners, inside the pull.
    const center = Math.min(m.r, reach - .5 * (pose.scale.x + pose.scale.z));
    // Only a reach shorter than a half-streak can push its centre past zero.
    if (center < 0) dustRadius = Math.max(dustRadius, reach - 2 * center);
    pose.position.set(Math.cos(m.a) * center, DUST_Y + m.y, Math.sin(m.a) * center);
    pose.updateMatrix();
    dust.setMatrixAt(i, pose.matrix);
    const near = Math.max(0, 1 - m.r / (reach * 0.7));
    const edge = Math.min(1, (reach - m.r) / (reach * 0.35));
    const capture = Math.min(1, Math.max(0, (m.r - throat) / (throat * .46)));
    const k = capture * edge * (.049 + near * near * .52) * glowGain * (.7 + .5 * fx.charge);
    dust.setColorAt(i, tint.setRGB(k * (0.25 + near * 0.45), k * (0.6 + near * 0.2), k));
  }
  dust.count = live;
  // ±3 of vertical scatter plus half the box height. Allow for Float32 poses.
  dust.boundingSphere.radius = Math.hypot(dustRadius, 3.251) + 0.001;
  if (live === GRAVITY_DUST_MAX) {
    // Overwrite any pending partial upload, even if the last draw was culled.
    dust.instanceMatrix.clearUpdateRanges();
    dust.instanceColor.clearUpdateRanges();
    dust.instanceMatrix.needsUpdate = true;
    dust.instanceColor.needsUpdate = true;
  } else {
    publishDynamicPrefix(dust.instanceMatrix, live);
    publishDynamicPrefix(dust.instanceColor, live);
  }
}

/**
 * The visible reach snaps to the sim's reach. A flying haul bends light only inside its tighter reach.
 */
export function tickGravityFx(root, fx, mode, now, reduced) {
  const charged = !!mode && mode.mode === 'charged';
  const dt = Number.isFinite(fx.lastNow) ? Math.min(0.1, Math.max(0, now - fx.lastNow)) : 0;
  fx.lastNow = now;
  const ease = 1 - Math.exp(-dt * 6);
  fx.charge += ((charged ? 1 : 0) - fx.charge) * ease;
  const wantReach = Number(mode && mode.reachWu) > 0 ? Number(mode.reachWu) : GRAVITY_CORE.dormant.reachWu;
  const resized = fx.reach !== wantReach;
  fx.reach = wantReach;
  fx.load = mode?.load || 0;
  root.updateWorldMatrix(true, false);
  const matrix = root.matrixWorld.elements;
  const tune = charged ? GRAVITY_CORE.charged : GRAVITY_CORE.dormant;
  retainGravityBend(fx.flowState, fx.bend, matrix[12], matrix[14], fx.reach,
    tune.acceleration * .08 * (1 + fx.load * GRAVITY_CORE.gather.pullBonus));
  // The body may tumble; the streaks fall in world directions, so the group cancels the body's turn.
  fx.group.quaternion.copy(root.quaternion).invert();
  const smear = GRAVITY_LENS_WU + (GRAVITY_LENS_CHARGED_WU - GRAVITY_LENS_WU) * fx.charge;
  fx.lens.scale.set(smear * 2, 1, smear * 2);
  fx.lensMat.uniforms.uFieldRatio.value = fx.reach / smear;
  fx.lens.boundingSphere.radius = fx.lensMat.uniforms.uFieldRatio.value * 0.5;
  fx.clock = reduced ? 0 : now;
  fx.lensMat.uniforms.uClock.value = fx.clock;
  fx.lensMat.uniforms.uCharge.value = fx.charge;
  fx.lensMat.uniforms.uLoad.value = fx.load;
  fx.lensMat.uniforms.uStrength.value = 0.13 + 0.26 * fx.charge;
  fx.acc += dt;
  if (resized || fx.acc >= 1 / 30) {
    // Consume elapsed time even while motion is held. An unusually short
    // reach can still put a respawn inside the throat, requiring another step.
    if (!reduced || resized || fx.dustCharge !== fx.charge || fx.dustLoad !== fx.load || fx.throat > fx.reach * 0.8) {
      stepDust(fx, fx.acc, reduced);
    }
    fx.acc = 0;
  }
}

/** Warm both gravity programs before the player meets a core. */
export function createGravityHazardPrewarmGroup() {
  const s = sharedResources();
  const group = new THREE.Group();
  group.name = 'SF_Precompile_GravityHazard';
  const dust = new THREE.InstancedMesh(s.box, gravityDustMaterial(), 1);
  dust.setMatrixAt(0, new THREE.Matrix4());
  dust.setColorAt(0, new THREE.Color(1, 1, 1));
  group.add(dust);
  group.add(new THREE.Mesh(s.quad, gravityLensMaterial()));
  for (const mesh of group.children) {
    mesh.frustumCulled = false;
    mesh.userData.precompileBorrowedResources = true;
  }
  return group;
}
