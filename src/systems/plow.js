// src/systems/plow.js — power 5, the Plow (03_COMBAT.md §4; ruling R17).
//
// The owner's sentence: "bull doze with this cone straight through it and now you're flying at the
// enemies and their station or carrier with 25 big-ass asteroids barreling towards them."
//
// While the Plow is on, a wedge at the bow CAPTURES loose bodies (rocks, wrecks, debris, payloads)
// up to the capacity. Each captured body keeps the slot it was caught in, in the ship's own frame,
// and a critically damped spring (through the physics membrane, capped acceleration) holds it
// there: the pack moves with you, turns with you, and does not pinball — every body sits in its
// own slot ahead of the hull, so none strikes the player. Bodies over the mass budget are pushed
// aside, not captured. Press 5 again with a load aboard: every captured body leaves at the ship's
// velocity plus the launch speed along the nose, stamped as the player's kick (the energised
// provenance the collision law reads), and the Plow closes. Press 5 with nothing aboard: it closes.
//
// Owned by the fields system (its runtime subtree `state.fields.plow`); pure helpers, no DOM, no
// Three.js. Deterministic: entity-list order, state.simTime, no rng.

import { playerFieldRadius } from '../core/fields/fieldReadModel.js';
import { queuePhysicsImpulse, isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { recordImpulseProvenance } from '../combat/impulseKernel.js';
import { stampThrownCarry, thrownCarrySnapshot } from './collisionConsequences.js';
import { powerContact } from './powerVerbs.js';
import { bodyMass, finite, plowBodyFree, plowLaunchVelocity, plowPlan, plowTuning } from './plowPlan.js';
export { LANDSLIDE_CAPACITY_MULT, LANDSLIDE_MASS_MULT, LANDSLIDE_LAUNCH_MULT,
  plowCapturable, plowLaunchVelocity, plowPlan, shouldAutoDozerPlow } from './plowPlan.js';

export function ensurePlow(rt) {
  const p = rt.plow;
  if (p && Array.isArray(p.held)) return p;
  rt.plow = { held: [], lastScanTick: -1, launchedAt: null, launchedCount: 0, ejectedIds: [], ejectedTick: -1 };
  return rt.plow;
}

/**
 * Bodies the scoop owns this tick: everything aboard, plus the load launched on THIS tick.
 * Field forces stay off them while held (the pocket spring is their one constraint) and for
 * the ejection tick itself, so a well across the launch lane cannot stack a second impulse
 * on the launch Δv; from the next tick they are free stock again. Runtime-only, never saved.
 */
export function plowFieldExclusionIds(rt, tick, ids) {
  ids.clear();
  const plow = rt.plow;
  if (!plow) return null;
  for (const rec of plow.held) ids.add(rec.id);
  if (plow.ejectedTick === (tick | 0)) {
    for (const id of plow.ejectedIds) ids.add(id);
  }
  return ids.size ? ids : null;
}

function heldBody(state, slot) {
  const body = state.entities?.get(slot.id);
  return body && body.alive !== false && body.pos && body.occupantGeneration === slot.generation
    && body.physicsBody !== false && !body.flags?.docked && plowBodyFree(state, body) && isDynamicPhysicsBodyEntity(body) ? body : null;
}

/**
 * One Plow tick: scan the wedge for new bodies, hold the pocket, push the over-budget. Returns the
 * number of bodies held after the tick.
 */
export function tickPlow({ state, rt, player, coneRadius, dt, helpers, bus, contacts = null }) {
  const k = plowTuning(state);
  const plow = ensurePlow(rt);
  if (!player || !player.pos) return plow.held.length;
  const step = dt > 0 ? dt : 1 / 60;
  const now = finite(state.simTime, (state.tick | 0) / 60);
  const rot = finite(player.rot);
  const fx = Math.cos(rot);
  const fz = Math.sin(rot);
  const pvx = finite(player.vel && player.vel.x);
  const pvz = finite(player.vel && player.vel.z);

  // 1. Hold what is aboard. A body that died, or was knocked far out of its slot, leaves the pack.
  for (let i = plow.held.length - 1; i >= 0; i--) {
    const rec = plow.held[i];
    const body = heldBody(state, rec);
    if (!body) { plow.held.splice(i, 1); continue; }
    const tx = player.pos.x + fx * rec.f - fz * rec.l;
    const tz = player.pos.z + fz * rec.f + fx * rec.l;
    const ex = tx - body.pos.x;
    const ez = tz - body.pos.z;
    if (ex * ex + ez * ez > k.dropDistance * k.dropDistance) {
      plow.held.splice(i, 1);
      if (bus) bus.emit('fields:plowDropped', { id: rec.id, reason: 'knocked_loose' });
      continue;
    }
    const w = k.omega;
    // Damp relative to the moving slot. On a turn the tip sweeps much faster
    // than the ship centre. Damping against the centre made the load peel off.
    const yaw = finite(player.angVel);
    const slotVx = pvx - yaw * (tz - player.pos.z);
    const slotVz = pvz + yaw * (tx - player.pos.x);
    let ax = w * w * ex + 2 * w * (slotVx - finite(body.vel && body.vel.x));
    let az = w * w * ez + 2 * w * (slotVz - finite(body.vel && body.vel.z));
    const a = Math.hypot(ax, az);
    if (a > k.maxAccel) { ax *= k.maxAccel / a; az *= k.maxAccel / a; }
    const m = bodyMass(body);
    queuePhysicsImpulse(body, { x: ax * step * m, z: az * step * m }, { tick: state.tick, provenance: 'plow_hold' });
  }

  // 2. Scan the wedge (every scanEveryTicks) for loose bodies to take or push.
  const tick = state.tick | 0;
  if (!contacts && tick - plow.lastScanTick < k.scanEveryTicks) return plow.held.length;
  plow.lastScanTick = tick;
  const radius = coneRadius ?? playerFieldRadius('cone', player, state);
  let captured = 0;
  let capturedIds;
  for (const row of plowPlan(state, player, radius, plow.held, helpers, false)) {
    const { body, mass, f, l } = row;
    if (row.push) {
      const dv = k.pushAccel * step * k.scanEveryTicks;
      if (queuePhysicsImpulse(body, { x: row.dx * dv * mass, z: row.dz * dv * mass },
        { tick, provenance: 'plow_push' })) contacts?.push(powerContact(body, row.dx * dv, row.dz * dv));
      continue;
    }
    plow.held.push({ id: body.id, generation: body.occupantGeneration, f, l, at: now, mass });
    contacts?.push(powerContact(body, 0, 0, 'capture'));
    captured += 1;
    (capturedIds ??= []).push(body.id);
  }
  if (captured > 0 && bus) bus.emit('fields:plowCaptured', { count: captured, ids: capturedIds, held: plow.held.length, capacity: k.capacity });
  return plow.held.length;
}

/** Launch everything aboard along the nose. Returns how many bodies left. */
export function launchPlow({ state, rt, player, bus, contacts = null }) {
  const k = plowTuning(state, player);
  const plow = ensurePlow(rt);
  if (!player || !player.pos || plow.held.length === 0) { plow.held.length = 0; return 0; }
  const rot = finite(player.rot);
  const fx = Math.cos(rot);
  const fz = Math.sin(rot);
  const pvx = finite(player.vel && player.vel.x);
  const pvz = finite(player.vel && player.vel.z);
  const now = finite(state.simTime, (state.tick | 0) / 60);
  let n = 0;
  const ids = [];
  let traits;
  const velocity = plowLaunchVelocity(state, player);
  for (const rec of plow.held) {
    const body = heldBody(state, rec);
    if (!body) continue;
    const m = bodyMass(body);
    const { x: vx, z: vz } = velocity;
    const impulse = { x: (vx - finite(body.vel && body.vel.x)) * m, z: (vz - finite(body.vel && body.vel.z)) * m };
    const magnitude = Math.hypot(impulse.x, impulse.z);
    if (!(magnitude > 0) || !queuePhysicsImpulse(body, impulse, { tick: state.tick, provenance: 'plow_launch' })) continue;
    if (player.id === state.playerId) stampThrownCarry(state, body, traits ??= thrownCarrySnapshot(state));
    // The player's kick: what this body hits in the next seconds is the player's doing.
    recordImpulseProvenance(body, {
      tag: 'plow_launch', actorId: player.id, appliedTick: state.tick | 0,
      magnitude, by: player.id, at: now, impulse, kickHops: 0,
    });
    body.data = body.data || {};
    body.data.energisedUntil = now + k.energisedS;
    body.data.energisedBy = player.id;
    contacts?.push(powerContact(body, impulse.x / m, impulse.z / m, 'launch'));
    ids.push(body.id);
    n += 1;
  }
  plow.held.length = 0;
  plow.launchedAt = now;
  plow.launchedCount = n;
  // The ejection tick: fields stay off the load for this one tick (see
  // plowFieldExclusionIds), then normal field influence resumes with no extra impulse.
  plow.ejectedIds = ids.slice();
  plow.ejectedTick = state.tick | 0;
  if (bus) {
    bus.emit('fields:plowLaunched', {
      count: n, ids, dir: { x: fx, z: fz }, speed: k.launchSpeed,
      shipVel: { x: pvx, z: pvz }, energisedUntil: now + k.energisedS,
    });
  }
  return n;
}
