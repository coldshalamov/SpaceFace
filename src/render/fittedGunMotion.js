import * as THREE from 'three';
import { activePilotRecord } from '../data/pilotRecord.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';

// The longest rack (Leviathan) occupies slots 0..6. A sparse fit keeps its
// physical index through the fire event, the two buffers and the shader.
const SLOTS = 7;
export const GUN_JOINT = Object.freeze({
  FIXED: 0, PISTON: 1, ROTOR: 2, VENT: 3, COIL: 4, DOOR: 5, FIELD: 6, OPTIC: 7,
});

// Cache just the joint and its two local coordinates on each vertex. The
// rotation axis runs down the sloping barrel, including a Saucer's offset
// breech. Static paint, the deck bearing and the other wing never recoil.
export function tagGunJoints(geometry, parts, channel) {
  const pos = geometry.attributes.position;
  const tags = new THREE.BufferAttribute(new Float32Array(pos.count * 4), 4);
  for (let n = 0; n < parts.length; n++) {
    const { mount, joint, side, stage } = parts[n];
    const { slotIndex, forward: [dx, dz], tip, length, lift, inset } = mount;
    const end = parts[n + 1]?.[channel] ?? pos.count;
    for (let i = parts[n][channel]; i < end; i++) {
      if (joint === GUN_JOINT.OPTIC) {
        tags.setXYZW(i, slotIndex, joint, tip[0], tip[2]);
        continue;
      }
      if (joint !== GUN_JOINT.ROTOR && joint !== GUN_JOINT.FIELD) {
        tags.setXYZW(i, slotIndex, joint, side, stage);
        continue;
      }
      const x = pos.getX(i) - tip[0], z = pos.getZ(i) - tip[2];
      const back = -(x * dx + z * dz) / length;
      tags.setXYZW(i, slotIndex, joint, pos.getY(i) - tip[1] - back * lift, z * dx - x * dz - back * inset);
    }
  }
  geometry.setAttribute('sfGunJoint', tags);
  return geometry;
}

// The baked vertex shader switches the colour, normal and position inserts
// independently. Keep their joint state in one scope per vertex.
const HEADER = /* glsl */`
  attribute vec4 sfGunJoint;
  uniform vec4 uGunSeat[${SLOTS}];
  uniform vec4 uGunCycle[${SLOTS}];
  uniform vec3 uGunKick[${SLOTS}];
  int sfSlot;
  int sfPart;
  vec4 sfSeat;
  vec4 sfCycle;
  vec2 sfSide;
  float sfGap;
`;
const READ = /* glsl */`
  sfSlot = int(sfGunJoint.x);
  sfPart = int(sfGunJoint.y);
  sfSeat = uGunSeat[sfSlot];
  sfCycle = uGunCycle[sfSlot];
  sfSide = vec2(-sfSeat.y, sfSeat.x);
  sfGap = 1.0;
  if (sfPart == ${GUN_JOINT.COIL}) {
    float start = sfGunJoint.w * 0.22;
    sfGap = 1.0 - smoothstep(start, start + 0.34, sfCycle.z);
  }
`;
const NORMAL = /* glsl */`
  if (sfPart == ${GUN_JOINT.OPTIC}) {
    objectNormal.xz += sfCycle.x * objectNormal.xz + sfCycle.y * vec2(-objectNormal.z, objectNormal.x);
  }
  if (sfPart == ${GUN_JOINT.ROTOR}) {
    vec2 n = vec2(objectNormal.y, dot(objectNormal.xz, sfSide));
    objectNormal.y += dot(sfCycle.xy, vec2(n.x, -n.y));
    objectNormal.xz += sfSide * dot(sfCycle.yx, n);
  }
`;
const POSE = /* glsl */`
  if (sfPart == ${GUN_JOINT.OPTIC}) {
    vec2 arm = transformed.xz - sfGunJoint.zw;
    transformed.xz += sfCycle.x * arm + sfCycle.y * vec2(-arm.y, arm.x);
  } else if (sfPart == ${GUN_JOINT.PISTON} || sfPart == ${GUN_JOINT.ROTOR}) {
    transformed += uGunKick[sfSlot];
    if (sfPart == ${GUN_JOINT.ROTOR}) {
      transformed.y += dot(sfCycle.xy, vec2(sfGunJoint.z, -sfGunJoint.w));
      transformed.xz += sfSide * dot(sfCycle.yx, sfGunJoint.zw);
    }
  } else if (sfPart == ${GUN_JOINT.COIL}) {
    float lift = sfGap * sfSeat.z * sfCycle.w;
    transformed.y += 0.079 * lift;
    transformed.xz += sfSide * (sfGunJoint.z * 0.025 * lift);
  } else if (sfPart == ${GUN_JOINT.VENT} || sfPart == ${GUN_JOINT.DOOR}) {
    float stroke = sfPart == ${GUN_JOINT.DOOR} ? 0.105 : 0.059;
    transformed.xz += sfSide * (sfGunJoint.z * sfSeat.z * stroke * sfCycle.z);
  } else if (sfPart == ${GUN_JOINT.FIELD}) {
    transformed.y += sfGunJoint.z * sfCycle.z;
    transformed.xz += sfSide * (sfGunJoint.w * sfCycle.z);
  }
`;

function bindGunMaterial(mesh, uniforms, owned, lenses) {
  const material = cloneMaterialPreservingShaderHooks(mesh.material);
  material.userData.spacefaceSharedAsset = false;
  material.userData.spacefaceBatchKey = material.uuid;
  const prior = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = function articulatedGun(shader, renderer) {
    prior.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const lens = lenses ? `
      #ifdef USE_COLOR
        vColor.rgb *= sfSeat.w;
        if (sfPart == ${GUN_JOINT.COIL}) vColor.rgb *= 1.65 - 1.56 * sfGap;
      #endif
    ` : '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + HEADER)
      .replace('#include <color_vertex>', '#include <color_vertex>\n' + READ + lens)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + NORMAL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + POSE);
  };
  material.customProgramCacheKey = () => key + '|sf-gun-action-2';
  mesh.material = material;
  owned.push(material);
}

const saturate = x => Math.max(0, Math.min(1, x));
function cycleFor(mount) {
  const def = WEAPON_BY_ID.get(mount.defId);
  const f = mount.family;
  return {
    mount, pending: false, elapsed: Infinity, speed: 0, spin: 0,
    optic: f === 'pulse' || f === 'beam', burst: null, emitting: false, bearing: null,
    interval: def?.rof > 0 ? 1 / def.rof : 0.12,
    stroke: f === 'concussion' ? 0.101 : f === 'flak' ? 0.077 : f === 'rotary' ? 0.043 : 0.034,
  };
}

// The optic pivots at the exit pupil. Leave the gun socket, outer fork and
// simulation untouched. Slew the small mirror only within its mechanical stops.
function trackOptic(gun, live, input, online, dt, motion) {
  const { tip, forward, length, width } = gun.mount;
  const yaw = live?.rot || 0;
  let angle = gun.pending || gun.emitting ? gun.bearing : null;
  if (angle == null && input?.aimIntentActive) {
    const p = input.aimWorld;
    if (!input.aimFromStick && !input.autoFire && Number.isFinite(p?.x) && Number.isFinite(p.z)) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const x = p.x - live.pos.x - live.radius * (tip[0] * c - tip[2] * s);
      const z = p.z - live.pos.z - live.radius * (tip[0] * s + tip[2] * c);
      if (x || z) angle = Math.atan2(z, x);
    } else angle = input.aimAngle;
  }
  const delta = angle - yaw - Math.atan2(forward[1], forward[0]);
  const limit = Math.min(0.22, width * 0.14 / length);
  const target = online && Number.isFinite(angle) && Math.cos(delta) > 0
    ? Math.max(-limit, Math.min(limit, Math.atan2(Math.sin(delta), Math.cos(delta)))) * motion : 0;
  gun.spin += (target - gun.spin) * (gun.pending ? 1 : 1 - Math.exp(-28 * dt));
}

// No trigger inference. A spent shot opens the bypass, drives the piston
// or discharges the four rail contacts. Only the presented beam holds a
// continuous weapon open. No simulation fields or cached vertices change.
function advance(gun, now, dt, motion, flash, online, uniforms) {
  const { mount, pending, interval } = gun;
  const { slotIndex: i, family, forward: [dx, dz], width, length, lift, inset } = mount;
  const age = gun.elapsed = pending ? 0 : gun.elapsed + dt;
  gun.pending = false;
  const power = saturate(1 - age / 0.16);
  const charged = saturate(age / interval);
  let gap = 0, gain = 1 + power * 1.75 * flash;
  if (family === 'rotary' || family === 'flak') {
    const run = age < 0.17 && online;
    gun.speed += ((run ? 1 : 0) - gun.speed) * (1 - Math.exp(-dt * (run ? 13 : 5)));
    if (gun.speed < 0.001) gun.speed = 0;
    if (family === 'rotary' && motion === 1) {
      gun.spin = (gun.spin + dt * gun.speed * 11.7 * (mount.tip[2] > 0 ? -1 : 1)) % (Math.PI * 2);
    }
    gap = gun.speed * motion;
    gain = 0.87 + (gun.speed + power * 0.36) * flash;
  } else if (family === 'rail') {
    gap = charged;
    gain = 0.35 + charged * 0.65 + power * flash;
  } else if (family === 'launcher' || family === 'torpedo') {
    gap = saturate((1 - charged) * 2.6) * motion;
    gain = 0.27 + 0.73 * charged + power * flash;
  } else if (family === 'plasma' || family === 'projector') {
    const wave = motion === 1 ? Math.sin(now * 6.1 + i) * 0.15 + Math.sin(now * 9.7) * 0.07 : 0;
    gap = wave - 0.79 * power * motion;
    gain = 1.28 + wave * flash - 0.83 * power * flash;
  }
  const recoil = gun.stroke * motion * power * power;
  if (gun.emitting) gain = Math.max(gain, 1 + 1.3 * flash);
  uniforms.uGunSeat.value[i].set(dx, dz, width, online ? gain : 0.03);
  uniforms.uGunCycle.value[i].set(Math.cos(gun.spin) - 1, Math.sin(gun.spin), gap, motion);
  uniforms.uGunKick.value[i].set((-dx * length - dz * inset) * recoil, lift * recoil,
    (-dz * length + dx * inset) * recoil);
}

// Bind after template restoration and hull dress. The racer's enamel and
// winch share the original steel. Only these two existing draws articulate.
export function installFittedGunMotion(root, ownedMaterials, updateKit) {
  const { hull, fittedGuns } = root.userData;
  if (!fittedGuns?.length || !hull) return;
  const group = hull.getObjectByName('FittedGuns');
  if (!group || hull.userData.fireFittedGun) return;
  const uniforms = {
    uGunSeat: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(1, 0, 0, 1)) },
    uGunCycle: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(0, 0, 0, 1)) },
    uGunKick: { value: Array.from({ length: SLOTS }, () => new THREE.Vector3()) },
  };
  bindGunMaterial(group.getObjectByName('FittedGun_Hardware'), uniforms, ownedMaterials, false);
  bindGunMaterial(group.getObjectByName('FittedGun_Lenses'), uniforms, ownedMaterials, true);
  const guns = fittedGuns.map(cycleFor);
  const bySlot = [];
  for (const gun of guns) {
    bySlot[gun.mount.slotIndex] = gun;
    advance(gun, 0, 0, 1, 1, true, uniforms);
  }
  const fire = hull.userData.fireFittedGun = event => {
    const gun = bySlot[event.hardpointIdx];
    if (!gun || gun.mount.defId !== event.weaponId || event.twinThermal || event.deploy) return;
    gun.bearing = Number.isFinite(event.dir) ? event.dir : null;
    if (event.beamBurst > 0) {
      gun.emitting = true;
      if (gun.burst === event.beamBurst) return;
      gun.burst = event.beamBurst;
    }
    gun.pending = true;
  };
  const prior = root.userData.updateAuthoredMotion;
  let last, lastNodes, lastFittings, lastRanks, lastModifiers;
  root.userData.updateAuthoredMotion = (live, now, a11y, state) => {
    prior?.(live, now, a11y, state);
    if (!Number.isFinite(now)) return;
    const pilot = activePilotRecord(state);
    const nodes = pilot?.nodes;
    const ranks = pilot?.fitted;
    const modifiers = state?.run?.modifiers;
    const fittings = live?.data?.fittings;
    if (updateKit && live && (nodes !== lastNodes || fittings !== lastFittings
        || ranks !== lastRanks || modifiers !== lastModifiers)) {
      updateKit(group, fittedGuns, live, nodes, state);
      lastNodes = nodes;
      lastFittings = fittings;
      lastRanks = ranks;
      lastModifiers = modifiers;
    }
    const dt = last == null ? 0 : Math.max(0, now - last);
    last = now;
    const online = live?.alive !== false && !live?.flags?.docked && !live?.data?.disabled;
    const beams = state?.render?.combatBeams?.beams;
    for (let i = 0; i < guns.length; i++) guns[i].emitting = false;
    for (let i = 0; i < (beams?.length ?? 0); i++) {
      const b = beams[i];
      if (b.ownerId === live?.id && b.ownerGeneration === live?.occupantGeneration) fire(b);
    }
    const motion = a11y?.reducedMotion ? 0.35 : 1;
    const flash = a11y?.reducedFlash || state?.settings?.video?.flashReduce ? 0.19 : 1;
    for (let i = 0; i < guns.length; i++) {
      const gun = guns[i];
      if (!gun.emitting) gun.burst = null;
      if (gun.optic) trackOptic(gun, live, state?.input, online, dt, motion);
      if (gun.pending && gun.mount.family === 'rail') {
        const weapons = live?.data?.weapons;
        for (let j = 0; j < (weapons?.length ?? 0); j++) {
          const w = weapons[j];
          if (w?.slotIndex === gun.mount.slotIndex && w._shotInterval > 0) gun.interval = w._shotInterval;
        }
      }
      advance(gun, now, dt, motion, flash, online, uniforms);
    }
  };
}
