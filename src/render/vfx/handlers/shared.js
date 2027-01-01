import { DEFAULT_VFX_ADMISSION_PRIORITY } from '../../../presentation/vfxAdmissionPriority.js';
import { createWeaponImpactVfxMethods } from '../weaponImpactVfx.js';
import { hash32 } from '../../../core/rng.js';
import { representativeActorForId, structuralActorIsSuperseded } from '../../representativeCombatActors.js';
import { resolveVfxAccessibilityProfile } from '../../vfxAccessibility.js';
// Shared scratch and helpers for the vfx event handlers, moved out of vfx.js
// (STRUCT-SPLIT-VFX-HANDLERS-COMBAT). Verbatim; vfx.js imports back what it uses.

import { KESTREL_MAIN_PLUME_RECIPE, KESTREL_RCS_RECIPE } from '../../thruster/recipes/kestrelRecipes.js';
import * as THREE from 'three';
import { collectThrusterTextureIds } from '../../thruster/recipes/registry.js';
import { assertDynamicBufferOwnerWritable, commitDynamicBufferOwner, markDynamicBufferItems } from '../../dynamicBufferRanges.js';
import { LEGACY_RCS_SOCKET_KEY } from '../../thruster/bodySockets.js';
import { readPresentedLinePose } from '../../presentedFrameRecord.js';
import { tetherVisualRadius, visualLineMount } from '../../../runtime/combatLineFrames.js';
import { globalShipMicroMotion } from '../../shipMicroMotion.js';
import { projectHullSocket, unprojectHullSocket } from '../../instanceLayer/poseOffsets.js';
export const PLAYER_FACING_CONTACT_PRIORITY_FLOOR = 0.78;

export const SPR_COMBUSTION = 4; // asymmetric flame body: irregular edge, directional aspect, fast core-to-sheath fade

export const SPR_FLASH = 0;   // punch-out flash (muzzle, impact, explosion core): scale grows, opacity fades

export const SPR_PUFF = 2;    // soft drifting puff (dust, smoke): gentle grow + drift, opacity fades

export const _arcadeStructuralBurstReq = {
  x: 0,
  z: 0,
  y: NaN,
  classId: 'ordinary',
  radius: 6,
  dirX: 0,
  dirZ: 0,
  hasDir: 0,
  velX: 0,
  velY: 0,
  velZ: 0,
  priority: DEFAULT_VFX_ADMISSION_PRIORITY,
  cause: 'kill',
  victimId: null,
  axisAngle: 0,
  magnitude: 1,
  dv: 0,
  terrain: 0,
  hero: 0,
};

export const _impactOpts = {
  angVel: 0, rot: NaN, splitRadius: 0,
  vx: 0, vy: 0, vz: 0, serial: 0, targetId: null, eventClass: undefined, priority: 0.5, hero: false,
};

export const _tableLookAtScratch = { x: 0, z: 0 };

export function collisionVisualEntity(owner, id, generation) {
  if (generation == null) return owner._ent(id);
  const actor = representativeActorForId(owner.state, id);
  if (actor) return actor.occupantGeneration === generation ? actor : null;
  const entity = owner._ent(id);
  return entity?.occupantGeneration === generation && entity.alive !== false
    && !structuralActorIsSuperseded(owner.state, entity) ? entity : null;
}

export function hashVfxId(id) {
  return hash32(String(id || ''));
}

export function resolveMasslineAccessibilityPolicy(settings) {
  const profile = resolveVfxAccessibilityProfile(settings);
  if (profile.id === 'reduced-motion-and-flash') return MASSLINE_A11Y_BOTH;
  if (profile.id === 'reduced-motion') return MASSLINE_A11Y_MOTION;
  if (profile.id === 'reduced-flash') return MASSLINE_A11Y_FLASH;
  return MASSLINE_A11Y_FULL;
}


export const MASSLINE_A11Y_FULL = Object.freeze({
  animateMotion: true,
  animatePulse: true,
  motionAmplitudeScale: 1,
  pulseScale: 1,
  radianceScale: 1,
  opacityScale: 1,
});

export const MASSLINE_A11Y_MOTION = Object.freeze({
  ...MASSLINE_A11Y_FULL,
  animateMotion: false,
  animatePulse: false,
  motionAmplitudeScale: 0,
  pulseScale: 0,
});

export const MASSLINE_A11Y_FLASH = Object.freeze({
  ...MASSLINE_A11Y_FULL,
  animatePulse: false,
  pulseScale: 0,
  radianceScale: 0.62,
  opacityScale: 0.72,
});

export const MASSLINE_A11Y_BOTH = Object.freeze({
  ...MASSLINE_A11Y_FLASH,
  animateMotion: false,
  motionAmplitudeScale: 0,
});

export function isCollisionEntityId(value) {
  return (typeof value === 'number' && Number.isFinite(value))
    || (typeof value === 'string' && value.length > 0);
}

export const SPR_RING = 1;    // expanding shockwave / shield ripple ring: radius eases out, opacity fades

export const BOOST_BURST_NOZZLE_CLEARANCE = 0.9;

export const EMPTY_TRAIL_SOCKETS = Object.freeze([]);

export const SHIP_MANEUVER_VFX_HELPERS = Object.freeze({
  sprites: Object.freeze({ flash: SPR_FLASH, ring: SPR_RING, puff: SPR_PUFF }),
  resolveEntity: (owner, id) => owner._ent(id),
  usesProductionThruster: (owner, entity) => owner._usesProductionThruster(entity),
  engineColor: (owner, entity) => owner._engineColor(entity),
  spawnSprite: (owner, ...args) => owner._spawnSprite(...args),
  spawnParticle: (owner, ...args) => owner._spawnParticle(...args),
  isReduced: (owner) => owner._isReduced(),
});

export function oreColor(id) {
  if (!id) return '#d8a050';
  // The beam and the shatter pass asteroid ids. "icy" is not "ice", and a grey rock is not amber.
  if (id === 'ast_common_rock') return '#c8c0a8';
  if (id === 'ast_icy') return '#9fd8e8';
  if (id.indexOf('ice') >= 0 || id.indexOf('water') >= 0) return '#9fd8e8';
  if (id.indexOf('volatile') >= 0 || id.indexOf('gas') >= 0) return '#40d090';
  if (id.indexOf('crystal') >= 0 || id.indexOf('lumin') >= 0) return '#b060ff';
  if (id.indexOf('silica') >= 0 || id.indexOf('silicate') >= 0) return '#c8c0a8';
  if (id.indexOf('titanium') >= 0 || id.indexOf('platin') >= 0 || id.indexOf('alloy') >= 0) return '#c0c8d0';
  if (id.indexOf('copper') >= 0) return '#d08050';
  if (id.indexOf('exotic') >= 0 || id.indexOf('xenium') >= 0) return '#ff60c0';
  if (id.indexOf('iron') >= 0 || id.indexOf('ore') >= 0 || id.indexOf('metal') >= 0) return '#c08040';
  return '#d8a050';
}

const IMPULSE_SHOVE_RENDER_CAP = 8;

const KINETIC_SPALL_VARIANTS = new Set(['autocannon', 'railgun', 'siege-lance', 'concussion-slug', 'flak']);

export const RICOCHET_COS_LIMIT = 0.38;

export function resolveRicochet(ax, az, nx, nz, out = null) {
  const alen = Math.hypot(ax, az);
  const nlen = Math.hypot(nx, nz);
  if (!(alen > 1e-6) || !(nlen > 1e-6)) return null;
  const ux = ax / alen;
  const uz = az / alen;
  const vx = nx / nlen;
  const vz = nz / nlen;
  const dot = ux * vx + uz * vz;
  const into = -dot;
  if (!(into > 0) || into > RICOCHET_COS_LIMIT) return null;
  let rx = ux - 2 * dot * vx;
  let rz = uz - 2 * dot * vz;
  const rlen = Math.hypot(rx, rz) || 1;
  rx /= rlen;
  rz /= rlen;
  if (out) {
    out.rx = rx;
    out.rz = rz;
    out.graze = into;
    return out;
  }
  return { rx, rz, graze: into };
}

export const weaponImpacts = createWeaponImpactVfxMethods({
  IMPULSE_SHOVE_RENDER_CAP,
  KINETIC_SPALL_VARIANTS,
  PLAYER_FACING_CONTACT_PRIORITY_FLOOR,
  SPR_COMBUSTION,
  SPR_FLASH,
  SPR_PUFF,
  _impactOpts,
  hashVfxId,
  resolveRicochet,
});

export function richEngineTrailsEnabled(video) {
  if (!video || video.engineTrails === false) return false;
  if (video.particleQuality === 'low' || video.motionReduce) return false;
  return true;
}

export const DYING_STAGED_CAP = 6;

export const RIBBON_NPC_OWNER_CAP = 24;

export function thrusterSocketFor(ctx, e, role) {
  if (typeof ctx._queryBodySockets === 'function') {
    const list = ctx._queryBodySockets(e, role);
    if (list) return list.length ? list[0] : null;
  }
  const key = LEGACY_RCS_SOCKET_KEY[role];
  if (!key || typeof ctx._rcsSocketObjects !== 'function') return null;
  const cache = ctx._rcsSocketObjects(e);
  return (cache && cache[key]) || null;
}

export function socketViewFor(socket, e) {
  if (!socket || socket.isBodySocketPose === true) return null;
  return e && e.view;
}

export function releaseKillHold(rec, free) {
  while (rec.first) {
    const part = rec.first;
    rec.first = part.nextHeld;
    part.removeFromParent();
    part.geometry = part.material = part.nextHeld = null;
    free.push(part);
  }
  rec.showShot = false;
  rec.p = null;
}

export const LOOT_MAGNET_MAX_TRAILED = 24;

export function writeTetherVisualEndpoints(source, target, remote, out, alpha = 1, state = null, cable = null) {
  if (!source || !target || !out || !source.pos || !target.pos) return false;
  if (!cable) TETHER_SOURCE_ANCHOR.misses = TETHER_TARGET_ANCHOR.misses = 3;
  const a = readPresentedLinePose(source, alpha, state, cable?.sourcePose || TETHER_SOURCE_ANCHOR);
  const b = readPresentedLinePose(target, alpha, state, cable?.targetPose || TETHER_TARGET_ANCHOR);
  const sourceX = a.x, sourceZ = a.z;
  const targetX = b.x, targetZ = b.z;
  if (!Number.isFinite(sourceX) || !Number.isFinite(sourceZ)
    || !Number.isFinite(targetX) || !Number.isFinite(targetZ)) return false;

  let ax;
  let az;
  const socketA = presentedLineSocket(state, source, remote, true, a, cable);
  out.ay = a.y + (socketA?.y || 0);
  if (socketA) {
    ax = sourceX + socketA.x;
    az = sourceZ + socketA.z;
  } else if (remote) {
    const sourceDx = targetX - sourceX;
    const sourceDz = targetZ - sourceZ;
    const sourceDistance = Math.hypot(sourceDx, sourceDz);
    if (!cable && !(sourceDistance > 1e-6)) return false;
    const reach = tetherVisualRadius(source) * 0.88;
    const scale = cable ? Math.min(0.5, reach / sourceDistance) : reach / sourceDistance;
    ax = sourceX + sourceDx * scale;
    az = sourceZ + sourceDz * scale;
  } else {
    const mouth = visualLineMount(source, null, true), c = Math.cos(a.rot), s = Math.sin(a.rot);
    ax = sourceX + c * mouth.x - s * mouth.z;
    az = sourceZ + s * mouth.x + c * mouth.z;
    out.ay = a.y + mouth.y;
  }

  const targetDx = targetX - ax;
  const targetDz = targetZ - az;
  const targetDistance = Math.hypot(targetDx, targetDz);
  if (!cable && !(targetDistance > 1e-6)) return false;
  const dirX = targetDistance > 0 ? targetDx / targetDistance : 1;
  const dirZ = targetDistance > 0 ? targetDz / targetDistance : 0;
  const targetRadius = tetherVisualRadius(target);
  const socketB = presentedLineSocket(state, target, remote, false, b, cable);
  out.by = b.y + (socketB?.y || 0);
  out.socket = !!socketB;
  const inset = cable ? Math.min(targetRadius * 0.88, targetDistance * 0.95) : targetRadius * 0.88;
  const bx = targetX + (socketB ? socketB.x : -dirX * inset);
  const bz = targetZ + (socketB ? socketB.z : -dirZ * inset);
  const chordX = bx - ax;
  const chordZ = bz - az;
  const chord = Math.max(1e-6, Math.hypot(chordX, chordZ));
  // Overlapping visual radii can reverse the surface chord even though its magnitude is non-zero.
  // Treat that as degenerate so the break cannot emit two stacked or inverted endpoint bursts.
  if (!cable && chordX * dirX + chordZ * dirZ <= 1e-6) return false;

  out.ax = ax;
  out.az = az;
  out.bx = bx;
  out.bz = bz;
  out.dirX = chordX / chord;
  out.dirZ = chordZ / chord;
  out.chord = chord;
  out.targetRadius = targetRadius;
  return true;
}

/** The winch end alone, for a pilot's line whose far end has already let go. */
export function writeTetherMouth(source, out, alpha, state, cable) {
  const pose = readPresentedLinePose(source, alpha, state, cable.sourcePose);
  const socket = presentedLineSocket(state, source, false, true, pose, cable);
  if (!socket || !Number.isFinite(pose.x) || !Number.isFinite(pose.z)) return false;
  out.ax = pose.x + socket.x;
  out.ay = pose.y + (socket.y || 0);
  out.az = pose.z + socket.z;
  return true;
}

/** The winch on the drawn hull, with no line out at all. `out.pose` is the caller's own scratch. */
export function writeWinchMouth(ship, out, alpha, state) {
  const mount = visualLineMount(ship, null, true);
  if (!mount || !Number.isFinite(mount.x) || !Number.isFinite(mount.z)) return false;
  const pose = readPresentedLinePose(ship, alpha, state, out.pose);
  const rec = globalShipMicroMotion.peekRecord(ship.id);
  const local = rec && rec.generation === ship.occupantGeneration && (rec.mountHull || rec.fragmentPose) ? rec.localPose : null;
  const socket = projectHullSocket(TETHER_SOCKET, mount.x, mount.z, pose.rot, ship.presentation?.tumble || ship, local, mount.y || 0);
  if (!socket || !Number.isFinite(pose.x) || !Number.isFinite(pose.z)) return false;
  out.ax = pose.x + socket.x; out.ay = pose.y + (socket.y || 0); out.az = pose.z + socket.z;
  return true;
}

export function masslineReleaseFlashReduced(settings) {
  const video = settings && settings.video;
  const accessibility = settings && settings.accessibility;
  return !!((video && video.flashReduce)
    || (accessibility && (accessibility.flashReduce || accessibility.reducedFlash)));
}

export const _trailDrawnBody = { pos: { x: 0, z: 0 } };

export const VFX_POWER_PREVIEW_HZ = 15;

export function hideCue(record) {
  if (!record) return;
  clearCueParts(record);
  record.key = record.tint = record.plans = record.zonePlans = null;
  record.scratch.indexCount = 0;
  record.mesh.visible = false;
  record.mesh.material.opacity = 0;
  record.mesh.geometry.setDrawRange(0, 0);
}

export function cueChanged(host, record, fields, x, z, frameLocal = false) {
  const world = host.state.world;
  fields.push(world?.currentSectorId, world?.enterSerial,
    record.dynamicBufferOwner?.coordinator?.diagnostics.contextRestores);
  const prev = record.key;
  if (prev && prev.length === fields.length && fields.every((value, i) => value === prev[i])) return false;
  clearCueParts(record);
  record.key = fields;
  const local = frameLocal ? { x, z } : host._toLocalXZ(x, z, {});
  record.mesh.position.set(local.x, 0, local.z);
  return true;
}

export const WANTED_RING_LINE_HALF_WU = 2.2;

function presentedLineSocket(state, entity, remote, source, pose, cable) {
  if (!state || entity.id == null) return null;
  const committed = state.render?.combatLine;
  const packet = committed?.managed && committed.tether;
  const line = packet || (remote ? state.player?.remoteMassline : state.player?.tether);
  let x, y, z;
  if (cable && !cable.wasActive) {
    // A tail on its way home still belongs to the winch it was cut from.
    x = pose.mountX; y = pose.mountY; z = pose.mountZ;
  } else if (committed?.cut || !line?.active || line.targetId == null) {
    return null;
  } else if (packet) {
    const end = source ? line.source : line.target;
    const world = source ? line.sourceAnchor : line.targetAnchor;
    if (!world || end?.id !== entity.id || end.occupantGeneration !== entity.occupantGeneration) return null;
    const dx = world.x - end.pos.x, dz = world.z - end.pos.z;
    const yaw = end.rot ?? 0;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    x = c * dx + s * dz;
    y = (world.y || 0) - (end.pos.y || 0);
    z = c * dz - s * dx;
  } else {
    const a = state.combat?.attachments?.byId?.[line.attachmentId];
    const id = source ? (remote ? line.sourceId : state.playerId) : line.targetId;
    if (id != null && entity.id !== id) return null;
    if (a) {
      if (a.state !== 'active' || (source ? a.ownerId : a.targetId) !== entity.id) return null;
      const generation = source ? a.ownerGeneration : a.targetGeneration;
      if (generation != null && generation !== entity.occupantGeneration) return null;
    }
    const local = visualLineMount(entity, source ? a?.sourceAnchorLocal : a?.targetAnchorLocal, source && !remote);
    x = local?.x; y = local?.y; z = local?.z;
  }
  if (cable?.wasActive) {
    pose.mountX = x; pose.mountY = y; pose.mountZ = z;
  }
  if (!Number.isFinite(x) || !Number.isFinite(z) || x * x + z * z + (y || 0) ** 2 < 1e-6) return null;
  const rec = globalShipMicroMotion.peekRecord(entity.id);
  const local = rec && rec.generation === entity.occupantGeneration && (rec.mountHull || rec.fragmentPose)
    ? rec.localPose : null;
  return projectHullSocket(TETHER_SOCKET, x, z, pose.rot, entity.presentation?.tumble || entity, local, y || 0);
}

/** A world offset from the drawn hull's centre, in the banked and pitched hull's own space (lx, ly, lz). */
export function offsetInHullSpace(out, entity, pose, x, y, z) {
  const rec = globalShipMicroMotion.peekRecord(entity.id);
  const local = rec && rec.generation === entity.occupantGeneration && (rec.mountHull || rec.fragmentPose)
    ? rec.localPose : null;
  return unprojectHullSocket(out, x, y, z, pose.rot, entity.presentation?.tumble || entity, local);
}

function clearCueParts(record) {
  const root = record.mesh;
  for (let i = root.children.length - 1; i >= 0; i--) {
    const part = root.children[i];
    root.remove(part);
    // The root owns the shared buffers. Release only the child binding state.
    part.geometry.setIndex(null);
    part.geometry.deleteAttribute('position');
    part.geometry.deleteAttribute('color');
    part.geometry.dispose();
  }
}

const TETHER_SOURCE_ANCHOR = { x: 0, z: 0 };

const TETHER_TARGET_ANCHOR = { x: 0, z: 0 };

export const RIBBON_DISCONTINUITY_MAX_WU = 640;

export function lootTrailColorFor(e) {
  const data = (e && e.data) || {};
  if (e && e.type === 'payload') return '#4fbf8f';
  if (data.kind === 'swarm_repair' || data.swarmRepair === true) return LOOT_TRAIL_SWARM_REPAIR;
  if (data.kind === 'swarm_drop' || data.swarmDrop === true) return '#ffd24a';
  if (data.kind === 'credits' || data.kind === 'credit_chip') return '#ffcc44';
  return oreColor(data.commodityId);
}

export const MINING_BEAM_RELEASE_S = 0.98;

export function wantedRingRimHalfWidth(radiusWu) {
  const r = Number.isFinite(radiusWu) && radiusWu > 0 ? radiusWu : 1;
  return WANTED_RING_LINE_HALF_WU / r;
}

const LOOT_TRAIL_SWARM_REPAIR = '#84ffd2';

const TETHER_SOCKET = {};

export const DYING_FIRE_AT = 0.65;

export const DYING_SPARK_AT = 0.35;

export function commitLineStrip(record, indexCount) {
  const owner = record.dynamicBufferOwner;
  if (owner?.disposed) return;
  assertDynamicBufferOwnerWritable(owner);
  const geo = record.mesh.geometry;
  const vertices = indexCount / 6 * 4;
  if (vertices) {
    const source = record.scratch || record;
    stageLineAttribute(owner, 0, geo.attributes.position, source.positions, vertices);
    if (source.colors) stageLineAttribute(owner, 1, geo.attributes.color, source.colors, vertices);
  }
  geo.setDrawRange(0, indexCount);
  commitDynamicBufferOwner(owner, vertices);
}

export function publishCue(record, vertices, dirty, opacity, recolor = true) {
  const { mesh, dynamicBufferOwner: owner } = record;
  mesh.material.opacity = opacity;
  mesh.visible = true;
  if (!dirty && !recolor) return;
  if (owner && !owner.invalid) {
    if (dirty) markDynamicBufferItems(owner, 0, 0, vertices);
    markDynamicBufferItems(owner, 1, 0, vertices);
    commitDynamicBufferOwner(owner, vertices);
  } else {
    if (dirty) mesh.geometry.attributes.position.needsUpdate = true;
    mesh.geometry.attributes.color.needsUpdate = true;
  }
}

export function scaleTint(record, start, end, level) {
  const colors = record.scratch.colors;
  for (let i = start; i < end; i++) colors[i] = record.tint[i] * level;
}

function stageLineAttribute(owner, binding, attribute, source, vertices) {
  const dst = attribute.array;
  let first = -1;
  let dirty = false;
  for (let v = 0; v < vertices; v++) {
    const i = v * 3;
    if (dst[i] === source[i] && dst[i + 1] === source[i + 1] && dst[i + 2] === source[i + 2]) {
      if (first >= 0) markDynamicBufferItems(owner, binding, first, v - first);
      first = -1;
      continue;
    }
    if (first < 0) first = v;
    dirty = true;
    dst[i] = source[i];
    dst[i + 1] = source[i + 1];
    dst[i + 2] = source[i + 2];
  }
  if (first >= 0) markDynamicBufferItems(owner, binding, first, vertices - first);
  if (!owner && dirty) attribute.needsUpdate = true;
}

export function loadKestrelThrusterTextures() {
  const textures = Object.create(null);
  for (const id of kestrelThrusterTextureIds()) textures[id] = getThrusterTexture(id);
  return textures;
}

function getThrusterTexture(id) {
  if (_thrusterTexVfx.has(id)) return _thrusterTexVfx.get(id);
  if (typeof document === 'undefined' && typeof Image === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    tex.name = `sf-thruster-test:${id}`;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    tex.userData.spacefaceThrusterTexture = true;
    tex.userData.headlessPlaceholder = true;
    _thrusterTexVfx.set(id, tex);
    return tex;
  }
  const tex = new THREE.TextureLoader().load(
    `assets/fx/thruster/${id}.png`,
    () => { tex.needsUpdate = true; },
    undefined,
    () => { tex.userData.spacefaceLoadFailed = true; },
  );
  tex.name = `sf-thruster:${id}`;
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.userData.spacefaceThrusterTexture = true;
  _thrusterTexVfx.set(id, tex);
  return tex;
}

function kestrelThrusterTextureIds() {
  // Loads the full live propulsion-family texture set (shared deterministic pack).
  const ids = new Set(collectThrusterTextureIds());
  // Ensure accepted Kestrel substrate textures remain present even if registry drifts.
  for (const recipe of [KESTREL_MAIN_PLUME_RECIPE, KESTREL_RCS_RECIPE]) {
    for (const layer of recipe.layers) {
      const id = layer.texture && layer.texture.id;
      if (id) ids.add(id);
    }
  }
  return ids;
}

const _thrusterTexVfx = new Map();

export const PROJECTILE_TRAIL_DIAG_CLASSES = Object.freeze([
  'kinetic', 'rail', 'missile', 'plasma', 'pulse', 'emp', 'other',
]);
