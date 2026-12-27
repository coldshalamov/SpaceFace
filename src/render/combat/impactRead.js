import { impactMaterialForTarget } from '../../presentation/causalVfxGrammar.js';
import { createImpactRecord, makeImpactRecord } from './impactEventRecord.js';

// The committed cue already transported pos. Rotate only the two directions still
// in the simulation frame. Surface velocity includes angular motion at the seat.
export function readWeaponContact(p, target, out = createImpactRecord()) {
  const receipt = p.receipt;
  const n = p.normal ?? receipt?.normal;
  const turn = Number.isFinite(p.presentedTargetRot) && Number.isFinite(p.cueTargetRot)
    ? p.presentedTargetRot - p.cueTargetRot : 0;
  const c = Math.cos(turn), s = Math.sin(turn);
  const v = receipt?.relativeVelocity;
  const vx = v?.x ?? (p.projectileVelocity?.x - p.targetVelocity?.x);
  const vz = v?.z ?? (p.projectileVelocity?.z - p.targetVelocity?.z);
  const vy = v?.y ?? (p.projectileVelocity && p.targetVelocity
    ? (p.projectileVelocity.y || 0) - (p.targetVelocity.y || 0) : 0);
  const pos = p.pos ?? receipt?.point;
  const surface = p.impactTarget ?? target;
  const layer = p.hullDamage > 0 ? 'hull' : p.armorDamage > 0 ? 'armor'
    : p.shieldDamage > 0 || surface?.shield > 0 ? 'shield'
    : surface?.armorHp > 0 ? 'armor' : 'hull';
  makeImpactRecord(out, {
    x: pos?.x, y: pos?.y ?? receipt?.point?.y ?? p.presentedTargetY ?? target?.pos?.y ?? p.cueTargetY, z: pos?.z, targetId: p.targetId,
    nx: c * n?.x - s * n?.z, ny: n?.y, nz: s * n?.x + c * n?.z, axisSigned: true,
    vx: c * vx - s * vz, vy, vz: s * vx + c * vz,
    materialId: impactMaterialForTarget(surface, layer), eventClass: 'pinprick',
  });
  out.result = p.bounced ? 'bounce' : p.pierceThrough ? 'pierce' : p.attackContinued === false ? 'stop' : null;
  out.targetGeneration = p.targetGeneration ?? p.cueTargetGeneration ?? target?.occupantGeneration;
  out.hasPoint = Number.isFinite(pos?.x) && Number.isFinite(pos?.z);
  if (out.vy || out.ny) {
    const normal = out.vx * out.nx + out.vy * out.ny + out.vz * out.nz;
    out.graze = out.vx ** 2 + out.vy ** 2 + out.vz ** 2 > 5 * normal * normal;
  } else out.graze = Math.abs(out.tangentVelocity) > 2 * Math.abs(out.normalVelocity);
  out.eventClass = out.graze ? 'graze' : 'pinprick';
  return readLayers(p, out);
}

function readLayers(p, out) {
  out.shieldDamage = Math.max(0, p?.shieldDamage ?? 0);
  out.armorDamage = Math.max(0, p?.armorDamage ?? 0);
  out.hullDamage = Math.max(0, p?.hullDamage ?? 0);
  out.solidDamage = out.armorDamage + out.hullDamage;
  out.hasSplit = Number.isFinite(p?.shieldDamage) && Number.isFinite(p?.armorDamage)
    && Number.isFinite(p?.hullDamage);
  out.lethal = p?.before?.hull > 0 && p?.after?.hull <= 0 && out.hullDamage > 0;
  return out;
}

// §22 G6 — an impulse hit names its axis and a shape. Shield and hull do not share one.

function axisFrom(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const len = Math.hypot(x, z);
  if (len < 1e-6) return null;
  return { x: x / len, z: z / len };
}

export function impactRead(payload) {
  const approach = payload && (payload.approach || payload.impulse);
  let axis = approach ? axisFrom(Number(approach.x), Number(approach.z)) : null;
  if (!axis && payload && payload.normal) {
    axis = axisFrom(-Number(payload.normal.x), -Number(payload.normal.z));
  }
  // SFQ-B183 — an unsigned axis stays unsigned. The old fallback invented +X here, aiming a real
  // effect down a direction nobody measured (standard rule E2: never fabricate a force from an
  // unsigned scalar). axisX/axisZ read 0,0 and callers present their honest unaimed read instead.
  if (axis && Number.isFinite(payload.presentedTargetRot) && Number.isFinite(payload.cueTargetRot)) {
    const turn = payload.presentedTargetRot - payload.cueTargetRot;
    const c = Math.cos(turn), s = Math.sin(turn);
    axis = { x: axis.x * c - axis.z * s, z: axis.x * s + axis.z * c };
  }
  const signed = !!axis;
  const read = readLayers(payload, { axisX: axis?.x ?? 0, axisZ: axis?.z ?? 0, signed });
  const hull = read.hasSplit ? read.hullDamage > 0 : payload?.hullHit;
  const armor = read.hasSplit ? read.armorDamage > 0 : payload?.armorHit;
  const shield = read.hasSplit ? read.shieldDamage > 0
    : payload?.shieldAbsorbed || payload?.shieldHit || payload?.brokeShield;
  read.shapeId = hull ? 'hull-cone' : armor ? 'armor-cone' : shield ? 'shield-scar' : 'tick';
  return read;
}

export function impactAxisAngle(read) {
  return Math.atan2(read.axisZ, read.axisX);
}

/**
 * SFQ-B183 — the throw read for a collision-consequence receipt. The receipt's optional
 * `throwDir` is the sim owner's signed answer to "which way did this contact throw the
 * victim" (+normal for a bId victim, −normal for an aId victim — the physics receipt's
 * aId→bId orientation carries that sign). Signed only when the field exists; an absent
 * field is the honest unsigned axis, never a direction rebuilt from the raw normal.
 */
export function collisionThrowRead(payload) {
  const dir = payload && payload.throwDir;
  const x = Number(dir && dir.x);
  const z = Number(dir && dir.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return { signed: false, x: 0, z: 0, angle: 0 };
  const length = Math.hypot(x, z);
  if (!(length > 1e-6)) return { signed: false, x: 0, z: 0, angle: 0 };
  const ux = x / length;
  const uz = z / length;
  return { signed: true, x: ux, z: uz, angle: Math.atan2(uz, ux) };
}
