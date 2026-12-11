// The pool and the hull stop every relation-selective shield surface shares.
//
// A shield surface is a footprint that stops what the pylon policy table says it stops
// (pylonShieldPolicy.js: one relation matrix, blocksContact) and pays for every stop out of ONE
// pool of shield points. Two things own such a footprint: a linked pylon pair
// (src/systems/shieldPylons.js — a capsule between two endpoints) and a towable Shield Bell
// (src/systems/hazardTotems.js — the same capsule with its axis closed to zero, which is a bubble).
// Neither keeps its own arithmetic. Both call this module, so a stopped shot, a strained surface,
// an overload and a recovery cost and read the same wherever a player meets them.
//
// Pure of the bus: a caller debits through debitShieldPool and emits its own contact receipt. The
// geometry (pylonShieldGeometry.js) and who-is-blocked (pylonShieldPolicy.js, read through the one
// query, pylonShieldQuery.js) are not restated here.

import { queuePhysicsImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { sweepDiscVsPanel, sweepDiscVsMovingPanel, distanceToAxis } from './pylonShieldGeometry.js';
import { PYLON_CONTACT, blocksContact, contactEnergy } from './pylonShieldPolicy.js';
import { relationOfBody } from './pylonShieldQuery.js';
import { SHIELD_PYLON_DEF as DEF, PYLON_STATES as S } from '../data/shieldPylons.js';

const SURFACE_IMPULSE = Object.freeze({ tag: 'shield_pylon', externalEffect: false });
const BODY_HIT = { t: 0, cx: 0, cz: 0, x: 0, z: 0, nx: 0, nz: 1, side: 0, startInside: false, part: '' };

/** Capacity (SP) at a given span: a long wall is a thin wall. A bubble's span is its diameter. */
export function shieldCapacityForSpan(span) {
  const f = Math.max(0, Math.min(1, (span - DEF.minSpan) / Math.max(1, DEF.maxSpan - DEF.minSpan)));
  return DEF.capacity * (1 + (DEF.capacitySpanFloor - 1) * f);
}

/** Take `amount` from the pool and stamp the hit. Returns what the pool could actually pay. */
export function debitShieldPool(pool, amount, now) {
  const before = pool.energy;
  pool.energy = Math.max(0, pool.energy - amount);
  pool.lastHitAt = now;
  return before - pool.energy;
}

/** Quiet time restores the pool; sustained pressure does not. */
export function regenShieldPool(pool, dt, now) {
  if (now - pool.lastHitAt >= DEF.regenDelayS && pool.energy < pool.capacity) {
    pool.energy = Math.min(pool.capacity, pool.energy + DEF.regenPerS * (pool.capacity / DEF.capacity) * dt);
  }
}

/** The state a standing surface's pool has just crossed into ('strained' or 'active'), or null. */
export function shieldStrainEdge(pool) {
  const frac = pool.capacity > 0 ? pool.energy / pool.capacity : 0;
  if (pool.state === S.ACTIVE && frac <= DEF.strainedFrac) return S.STRAINED;
  if (pool.state === S.STRAINED && frac > DEF.strainedFrac + 0.1) return S.ACTIVE;
  return null;
}

export function overloadShieldPool(pool, now) {
  pool.state = S.OVERLOADED;
  pool.energy = 0;
  pool.overloadUntil = now + DEF.overloadS;
}

export function recoverShieldPool(pool, now) {
  pool.state = S.ACTIVE;
  pool.energy = pool.capacity * DEF.recoverEnergyFrac;
  pool.lastHitAt = now;
}

/**
 * Stop a hull or a loose body that is about to cross a standing surface this tick, before physics:
 * a swept disc test predicts the crossing and an impulse through the physics-command membrane
 * cancels the inbound normal speed. The pool pays the kinetic energy it absorbs; a ram it cannot
 * afford overloads it (the caller sees `amount` reach the pool's last point on its next drain) and
 * the body keeps the leftover. A body already overlapping the footprint (an overload let it in, or
 * something shoved it in) is pushed out toward the nearest face at a bounded speed — not a
 * teleport and not an attack, so it returns null. Nothing teleports.
 *
 * `surface` carries the pose (`panel`, `prevPanel`, `moving`), the pool (`energy`, `pending`) and
 * this tick's endpoints (`a`, `b`). Returns { amount, x, z, nx, nz } to debit, or null.
 */
function stopBodyAtSurface(state, surface, e, kind, radius, dt) {
  const x0 = e.pos.x; const z0 = e.pos.z;
  const x1 = x0 + e.vel.x * dt; const z1 = z0 + e.vel.z * dt;
  const hit = surface.moving
    ? sweepDiscVsMovingPanel(BODY_HIT, surface.prevPanel, surface.panel, x0, z0, x1, z1, radius)
    : sweepDiscVsPanel(BODY_HIT, surface.panel, x0, z0, x1, z1, radius);
  if (!hit) return null;
  const nx = BODY_HIT.nx; const nz = BODY_HIT.nz;
  const vn = e.vel.x * nx + e.vel.z * nz;
  const spec = resolvePhysicsBodySpec(e);
  const mass = spec && spec.mass > 0 ? spec.mass : 1;
  if (BODY_HIT.startInside) {
    const want = DEF.pushOutSpeed;
    if (vn < want) {
      const dv = want - vn;
      queuePhysicsImpulse(e, { x: nx * mass * dv, z: nz * mass * dv }, SURFACE_IMPULSE);
    }
    return null;
  }
  if (!(vn < 0)) return null; // not closing on the wall
  const available = surface.energy - surface.pending;
  const cost = contactEnergy(kind, { mass, dv: -vn }, DEF);
  let newVn = 0;
  let charged = cost;
  if (cost > available) {
    // A ram the pool cannot afford: it absorbs what it has, the surface overloads, and the body
    // keeps the kinetic energy that was left over. Energy-conserving, bounded, no teleport.
    const keKept = Math.max(0, 0.5 * mass * vn * vn - available * DEF.shipEnergyDiv);
    newVn = -Math.sqrt(2 * keKept / mass);
    charged = available;
  }
  const dv = newVn - vn; // positive: along the outward normal
  if (dv > 0) queuePhysicsImpulse(e, { x: nx * mass * dv, z: nz * mass * dv }, SURFACE_IMPULSE);
  if (!(charged > 0)) return null;
  return { amount: charged, x: BODY_HIT.x, z: BODY_HIT.z, nx, nz };
}

/**
 * A hull's or a loose body's crossing of a standing surface this tick, priced — the per-surface
 * half of a hull pass, so a pylon pair's loop and a Shield Bell's loop ask the same question.
 * `cls` is the body's class under the policy (classifyBody: 'craft' | 'debris'). Returns
 * { kind, amount, x, z, nx, nz } to debit, or null when this surface stops nothing of it.
 */
export function surfaceBodyContact(state, surface, e, cls, radius, dt) {
  if (surface.state !== S.ACTIVE && surface.state !== S.STRAINED) return null;
  if (!(surface.energy - surface.pending > 0)) return null;
  const speed = Math.hypot(e.vel.x, e.vel.z);
  const reach = surface.panel.h + radius + 2 * speed * dt + DEF.interceptBandPad;
  if (distanceToAxis(surface.panel, e.pos.x, e.pos.z) > reach) return null;
  const kind = cls === 'craft' ? PYLON_CONTACT.SHIP : PYLON_CONTACT.DEBRIS;
  if (!blocksContact(kind, relationOfBody(state, surface, e))) return null;
  const contact = stopBodyAtSurface(state, surface, e, kind, radius, dt);
  return contact ? { kind, ...contact } : null;
}
