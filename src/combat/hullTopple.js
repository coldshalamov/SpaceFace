// The two ways the pilot's own flying puts a ship over: a Shove with a run-up, and a rope yank.
import { finite } from '../core/math.js';
import { resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { hullStabilityDv } from '../data/hullStability.js';
import { publishHitstunImpulse, signedHitSide } from './impulseKernel.js';
import { isTumbling } from './tumbleStatus.js';

// How much of the pilot's own closing speed a Shove's front carries, and the most it can.
const SHOVE_RUN_UP = Object.freeze({ share: 0.5, max: 400 });

// The fading field and the travelling punch are distinct. The punch reaches
// a body's centre once, with one step of slack at the rim, in either solver.
export function shovePunchAt(phases, elapsed, dt, r, radius) {
  if (!(phases?.punchPressure > 0 && phases.punchS > 0 && Number.isFinite(phases.punchS))
    || !(elapsed >= 0 && elapsed <= phases.punchS && r > 1e-4 && r < radius)) return 0;
  const share = r / radius;
  if (elapsed + dt < share * phases.punchS) return 0;
  const gate = Math.pow(share, Number.isFinite(phases.pressurePower) ? phases.pressurePower : 1);
  return phases.punchPressure * phases.punchS * gate;
}

// One ledger per live field. A light row keeps the same slot and generation
// when the Rope or telekinesis takes it out of the crowd as a full body.
export function shoveHitsFor(hits, fieldId) {
  let seen = hits.get(fieldId);
  if (!seen) {
    seen = { full: new Map(), light: new Map() };
    hits.set(fieldId, seen);
  }
  return seen;
}

/** The jolt a Shove's front gives one body: the punch plus the caster's run-up along (ux, uz). */
export function shoveFrontDv(owner, entity, mass, ux, uz, punchDv, coupling, anchored) {
  // The front leaves a moving ship already moving. Boost into a pack and the shove hits harder.
  const runUp = owner?.vel && owner !== entity
    ? Math.min(SHOVE_RUN_UP.max, Math.max(0, finite(owner.vel.x) * ux + finite(owner.vel.z) * uz)) * SHOVE_RUN_UP.share : 0;
  // A solid front grips a hull's whole side. Middleweights take more of it than a soft pull gives.
  const craft = !anchored && (entity.type === 'ship' || entity.type === 'drone');
  return (punchDv + runUp) * (craft ? Math.min(1, coupling * Math.min(2, Math.max(1, mass / 12))) : coupling);
}

// The rope's pull, WU/s^2 per point of stability, a hull's jets hold all day; how long an overload is
// remembered; and how far past the rating it has to build before the jets give out.
const YANK_HOLD_PER_STABILITY = 4;
const YANK_MEMORY_S = 0.4;
const YANK_TOPPLE_RATIO = 1.6;

/**
 * A ship on the line fights it with its jets. Pull harder than they can hold for long enough, by a
 * sudden snatch or by winding it round faster and faster, and they give out: it goes loose on the
 * rope, end over end, and whatever it hits meets a thrown hull. `yank` is the caller's `{ id, dv }`.
 */
export function stepRopeYank(yank, bus, state, player, target, attachmentId, telemetry, dt) {
  if (target.type !== 'ship' && target.type !== 'drone') return;
  if (yank.id !== attachmentId) {
    yank.id = attachmentId;
    yank.dv = 0;
  }
  const mass = resolvePhysicsBodySpec(target).mass;
  const stability = hullStabilityDv(target);
  yank.dv = yank.dv * Math.exp(-dt / YANK_MEMORY_S)
    + Math.max(0, finite(telemetry?.tension) / mass - stability * YANK_HOLD_PER_STABILITY) * dt;
  if (!(yank.dv > stability * YANK_TOPPLE_RATIO) || isTumbling(state, target)) return;
  yank.dv = 0;
  const dx = finite(player.pos.x) - finite(target.pos.x), dz = finite(player.pos.z) - finite(target.pos.z);
  const length = Math.hypot(dx, dz) || 1;
  const dir = { x: dx / length, z: dz / length };
  publishHitstunImpulse(bus, {
    source: 'tether_yank', victimId: target.id, attackerId: player.id,
    attackerMass: resolvePhysicsBodySpec(player).mass, victimMass: mass,
    deltaV: stability * YANK_TOPPLE_RATIO, dirX: dir.x, dirZ: dir.z,
    hitSide: signedHitSide(target, dir, { pos: telemetry?.targetWorld || target.pos }, target.id),
    provenance: Object.freeze({ schemaVersion: 1, kind: 'massline', source: 'yank', tag: 'massline_yank',
      attachmentId: String(attachmentId), actorId: player.id }),
    tick: state.tick,
  });
}
