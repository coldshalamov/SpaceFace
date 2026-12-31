// Authoritative surface-contact receipt (PQ-133.04 / CRU-025).
// Physics owns this shape. Combat may consume a receipt; it must never invent one.
// Pure: no Rapier, bus, DOM, or renderer. Same numbers always yield the same receipt
// and the same reflected velocity.

import { bossPlateMaterialAt } from '../combat/bossSurface.js';
import { finite } from './math.js';

export const SURFACE_CONTACT_SCHEMA_VERSION = 1;
export const SURFACE_CONTACT_QUANTUM = 1e-6;

export const SURFACE_RESPONSE = Object.freeze({
  reflect: "reflect",
  absorb: "absorb",
  none: "none",
});

// Surface identity for bounce law — not the Rapier friction table. Unknown ids do neither.
const MATERIAL_RESPONSE = Object.freeze({
  reflective: SURFACE_RESPONSE.reflect,
  mirror: SURFACE_RESPONSE.reflect,
  plate: SURFACE_RESPONSE.reflect,
  iron_plate: SURFACE_RESPONSE.reflect,
  absorbent: SURFACE_RESPONSE.absorb,
  furnace: SURFACE_RESPONSE.absorb,
  slag: SURFACE_RESPONSE.absorb,
  rock: SURFACE_RESPONSE.absorb,
  // Survival-arena monoliths. Reflects only for a shot that already carries ricochet;
  // every other shot is consumed. Campaign rock stays absorb.
  bank_stone: SURFACE_RESPONSE.reflect,
  ship: SURFACE_RESPONSE.none,
  projectile: SURFACE_RESPONSE.none,
  station: SURFACE_RESPONSE.none,
  debris: SURFACE_RESPONSE.none,
  payload: SURFACE_RESPONSE.none,
  sensor: SURFACE_RESPONSE.none,
  massline_sensor: SURFACE_RESPONSE.none,
  default: SURFACE_RESPONSE.none,
});

const ISSUED = new WeakSet();

export function quantizeSurface(value) {
  const n = finite(value);
  const rounded = Math.round(n / SURFACE_CONTACT_QUANTUM) * SURFACE_CONTACT_QUANTUM;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function vec2(value) {
  return {
    x: quantizeSurface(value && value.x),
    z: quantizeSurface(value && (value.z != null ? value.z : value.y)),
  };
}

function contactVector(value, spatial) {
  const v = vec2(value);
  if (spatial) v.y = quantizeSurface(value?.y);
  return v;
}

export function unitSurfaceNormal(normal) {
  if (Number.isFinite(normal?.y) && Number.isFinite(normal.z)) {
    const magnitude = Math.hypot(normal.x, normal.y, normal.z);
    if (magnitude > SURFACE_CONTACT_QUANTUM) return {
      x: quantizeSurface(normal.x / magnitude), y: quantizeSurface(normal.y / magnitude),
      z: quantizeSurface(normal.z / magnitude),
    };
  }
  const raw = vec2(normal);
  const length = Math.hypot(raw.x, raw.z);
  if (!(length > SURFACE_CONTACT_QUANTUM)) return { x: 0, z: 1 };
  return {
    x: quantizeSurface(raw.x / length),
    z: quantizeSurface(raw.z / length),
  };
}

export function surfaceResponseFor(material) {
  const id = typeof material === "string" && material ? material : "default";
  return MATERIAL_RESPONSE[id] || SURFACE_RESPONSE.none;
}

/** Survival cover and swarm debris. Not the campaign asteroid material. */
export const BANK_STONE_MATERIAL = "bank_stone";

export function withBankStone(data) {
  const bag = data && typeof data === "object" ? data : {};
  bag.surfaceMaterial = BANK_STONE_MATERIAL;
  return bag;
}

export function isSurfaceContactReceipt(value) {
  return !!(value && ISSUED.has(value));
}

function surfaceKindOf(entity) {
  if (!entity || typeof entity !== "object") return "default";
  const body = entity.physicsBody;
  return entity.surfaceMaterial
    || entity.surfaceKind
    || (entity.data && (entity.data.surfaceMaterial || entity.data.surfaceKind))
    || (body && (body.surfaceMaterial || body.surfaceKind || body.material))
    || "default";
}

function distinctExit(value, point) {
  if (!Number.isFinite(value?.x) || !Number.isFinite(value?.z)) return null;
  const exit = contactVector(value, point.y != null);
  return Number.isFinite(exit.x) && Number.isFinite(exit.z)
    && Math.hypot(exit.x - point.x, exit.z - point.z, (exit.y || 0) - (point.y || 0)) > SURFACE_CONTACT_QUANTUM ? exit : null;
}

/**
 * Build the only legal surface-contact receipt. Callers must be physics (sweep or solver).
 * A renderer-shaped object with the same fields is not a receipt.
 */
export function createSurfaceContactReceipt(input = {}) {
  const spatial = Number.isFinite(input.normal?.y) && Number.isFinite(input.normal.z);
  const point = contactVector(input.point, spatial);
  const velocity = contactVector(input.velocity, spatial);
  // Measured surface motion at the contact, and the projectile velocity in that moving
  // surface's frame. Default {x:0,z:0} so every pre-existing receipt reflects identically.
  const surfaceVelocity = contactVector(input.surfaceVelocity, spatial);
  const relativeVelocity = contactVector(input.relativeVelocity, spatial);
  const normal = unitSurfaceNormal(input.normal);
  const incoming = velocity.x * normal.x + velocity.z * normal.z + (spatial ? velocity.y * (normal.y || 0) : 0);
  const facing = incoming > 0
    ? { x: quantizeSurface(-normal.x), z: quantizeSurface(-normal.z) }
    : normal;
  if (spatial && incoming > 0) facing.y = quantizeSurface(-normal.y);
  const material = typeof input.material === "string" && input.material
    ? input.material
    : "default";
  const exit = distinctExit(input.exitPoint, point);
  const entryPoseExit = exit && distinctExit(input.entryPoseExit, point);
  // Direct damage forwards only this vector by reference. Keep the extra
  // point off the live wire and lift it explicitly at committed capture.
  if (entryPoseExit) Object.defineProperty(exit, "entryPoseExit", { value: Object.freeze(entryPoseExit) });
  const receipt = Object.freeze({
    schemaVersion: SURFACE_CONTACT_SCHEMA_VERSION,
    source: "physics",
    tick: Number.isInteger(input.tick) && input.tick >= 0 ? input.tick : 0,
    point: Object.freeze(point),
    ...(exit ? { exitPoint: Object.freeze(exit) } : {}),
    normal: Object.freeze(facing),
    material,
    response: surfaceResponseFor(material),
    velocity: Object.freeze(velocity),
    surfaceVelocity: Object.freeze(surfaceVelocity),
    relativeVelocity: Object.freeze(relativeVelocity),
    projectileId: input.projectileId != null ? input.projectileId : null,
    surfaceId: input.surfaceId != null ? input.surfaceId : null,
  });
  ISSUED.add(receipt);
  return receipt;
}

/**
 * Surface-point velocity for Y-axis spin: v + omega x r, with r = point - surface.pos on the
 * XZ plane (sv.x = vel.x - angVel*rz, sv.z = vel.z + angVel*rx).
 */
function surfaceVelocityOf(surface, point) {
  if (!surface || typeof surface !== "object") return { x: 0, z: 0 };
  const pos = surface.pos;
  const rx = finite(point && point.x) - finite(pos && pos.x);
  const rz = finite(point && point.z) - finite(pos && pos.z);
  const angVel = finite(surface.angVel);
  return {
    x: finite(surface.vel && surface.vel.x) - angVel * rz,
    z: finite(surface.vel && surface.vel.z) + angVel * rx,
  };
}

export function surfaceContactFromBodies(projectile, surface, hit = {}, tick = 0) {
  const vel = hit.velocity || (projectile && projectile.vel);
  const point = hit.point || (projectile && projectile.pos);
  const surfaceVelocity = surfaceVelocityOf(surface, point);
  const vz = vel && (vel.z != null ? vel.z : vel.y);
  const relativeVelocity = {
    x: finite(vel && vel.x) - surfaceVelocity.x,
    z: finite(vz) - surfaceVelocity.z,
  };
  if (Number.isFinite(hit.normal?.y)) {
    surfaceVelocity.y = finite(surface?.vel?.y);
    relativeVelocity.y = finite(vel?.y) - surfaceVelocity.y;
  }
  let material = hit.material || surfaceKindOf(surface);
  if (!hit.material && surface?.type === 'ship' && surfaceResponseFor(material) === SURFACE_RESPONSE.none) {
    material = bossPlateMaterialAt(surface, point) || material;
  }
  return createSurfaceContactReceipt({
    point,
    normal: hit.normal,
    material,
    velocity: vel,
    surfaceVelocity,
    relativeVelocity,
    tick,
    projectileId: projectile && projectile.id,
    surfaceId: surface && surface.id,
  });
}

/**
 * Elastic planar reflection. Same incident velocity + same normal -> same outgoing.
 * Does not spawn a body; the caller writes this onto the existing projectile.
 */
export function reflectVelocity(velocity, normal) {
  const v = vec2(velocity);
  let n = unitSurfaceNormal(normal);
  const incoming = v.x * n.x + v.z * n.z;
  if (incoming > 0) n = { x: quantizeSurface(-n.x), z: quantizeSurface(-n.z) };
  const dot = v.x * n.x + v.z * n.z;
  return {
    x: quantizeSurface(v.x - 2 * n.x * dot),
    z: quantizeSurface(v.z - 2 * n.z * dot),
  };
}

/** Continue the same body. Never allocates a replacement projectile. */
export function applyReflectedVelocity(body, velocity) {
  if (!body || typeof body !== "object") return null;
  const outgoing = vec2(velocity);
  if (body.vel && typeof body.vel === "object") {
    body.vel.x = outgoing.x;
    body.vel.z = outgoing.z;
  } else {
    body.vel = { x: outgoing.x, z: outgoing.z };
  }
  if (Number.isFinite(velocity?.y) && Number.isFinite(velocity.z)) body.vel.y = quantizeSurface(velocity.y);
  body.rot = Math.atan2(outgoing.z, outgoing.x);
  return body;
}
