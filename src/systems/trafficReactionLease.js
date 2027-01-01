// trafficReactionLease — one intent writer for world reactions on any hull.
//
// PL-03/05/06 reactions (rubberneckers, road rage, tailgater) steer a hull for a bounded beat.
// Traffic submits an ambient reaction through the pilot resolver. A hull carrying data.jobId
// belongs to npcJobsRuntime, so the reaction first leases the helm from that owner.
//
//   1. helpers.npcJobs.interrupt(jobId, threat) — the kernel parks the job in FLEE: progress,
//      routeIndex and the unfinished leg freeze exactly where they are (advance() never
//      progresses a fleeing job), and the stamp bounds the fallback flee if the lease is lost.
//   2. helpers.npcJobs.claimControl(jobId, { claimId, holder }) — the control lease suspends the
//      job runtime's own intent write, so the reaction's write is again the single writer. This
//      is the same lease trafficNearMiss's jink, the yard call-out and the heist pursuit use;
//      the reaction keeps its authored motion instead of inheriting the job's flee/hold reflex.
//   3. releaseTrafficReaction — releaseControl hands the hull back and resume(jobId) returns the
//      kernel to the exact phase/progress it left. The reaction ends by resuming the job.
//
// A hull that cannot be leased (a foreign controller holds it, the job is gone, or the jobs API
// is absent) answers nothing: the request returns false and the caller's reaction stays silent,
// so there is never a second intent writer on a job hull.

import { clamp, numberOr as finite } from '../core/math.js';
import { DRIVE_FAMILIES, resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { routeIntentSlot } from './aiPorts.js';
import { clearAITrigger } from './aiFireIntent.js';
import { clearHeading } from './workerCourse.js';

export const TRAFFIC_REACTION_HOLDER = 'traffic:reaction';

function reactionClaimId(entity) {
  return `traffic-reaction:${entity && entity.id}`;
}

function leaseBook(host) {
  if (!(host._trafficReactionLeases instanceof Map)) host._trafficReactionLeases = new Map();
  return host._trafficReactionLeases;
}

function releaseReactionLease(jobs, session) {
  if (!jobs || !session) return;
  const claim = typeof jobs.controlClaim === 'function' ? jobs.controlClaim(session.jobId) : null;
  if (claim && claim.claimId === session.claimId && typeof jobs.releaseControl === 'function') {
    jobs.releaseControl(session.jobId, session.claimId);
  }
  // The reaction is over: the job picks its route back up at the exact phase it left.
  if (typeof jobs.resume === 'function') jobs.resume(session.jobId);
}

// A session whose reaction stopped asking is dead weight on the hull. Sessions carry the
// caller-declared bound; past it, the lease goes back before it can freeze a worker in place.
function sweepReactionLeases(jobs, leases, now) {
  if (!leases.size) return;
  for (const [entityId, session] of leases) {
    if (Number.isFinite(session.untilSimT) && now < session.untilSimT) continue;
    leases.delete(entityId);
    releaseReactionLease(jobs, session);
  }
}

/**
 * Ride `offsetWu` behind another ship: match its speed, and stop short when it stops. Beside a
 * resting ship there is no wake, so the follower rests where it already is. With `threat`, it
 * keeps the lead between itself and that ship. Ask every turn.
 */
export function rideInWake(host, ship, lead, offsetWu, leaseS, threat = null) {
  const lvx = finite(lead.vel?.x), lvz = finite(lead.vel?.z);
  const leadSpeed = Math.hypot(lvx, lvz);
  const fromX = finite(ship.pos.x) - finite(lead.pos.x), fromZ = finite(ship.pos.z) - finite(lead.pos.z);
  const gap = Math.hypot(fromX, fromZ) || 1;
  let backX = fromX / gap, backZ = fromZ / gap;
  const outX = threat ? finite(lead.pos.x) - finite(threat.pos.x) : -lvx;
  const outZ = threat ? finite(lead.pos.z) - finite(threat.pos.z) : -lvz;
  const out = Math.hypot(outX, outZ);
  if (out > 5) {
    const across = backX * outX + backZ * outZ < 0;
    const side = Math.sign(outZ * fromX - outX * fromZ) || 1;
    // On the wrong side of the lead, it goes round him instead of back through him.
    backX = (across ? outZ * side : outX) / out;
    backZ = (across ? -outX * side : outZ) / out;
  }
  const dx = finite(lead.pos.x) + backX * offsetWu - finite(ship.pos.x);
  const dz = finite(lead.pos.z) + backZ * offsetWu - finite(ship.pos.z);
  const d = Math.hypot(dx, dz) || 1;
  const profile = resolvePropulsionProfile(ship, host.state);
  const main = Math.max(1, finite(profile.mainAccel)), strafe = Math.max(1, finite(profile.strafeAccel));
  const reverse = Math.max(1, finite(profile.reverseAccel));
  const closing = Math.min(d, Math.sqrt(Math.min(strafe, reverse) * d));
  const wantX = lvx + dx / d * closing, wantZ = lvz + dz / d * closing;
  const errX = wantX - finite(ship.vel?.x), errZ = wantZ - finite(ship.vel?.z);
  const rot = finite(ship.rot), c = Math.cos(rot), s = Math.sin(rot);
  const forward = errX * c + errZ * s, right = errZ * c - errX * s;
  return requestTrafficReaction(host, ship, {
    moveX: clamp(right / strafe * 2, -1, 1),
    moveZ: clamp(forward / (forward < 0 ? reverse : main) * 2, -1, 1),
    boost: leadSpeed > 120 && forward > main, brake: false, fire: false, fireGroup: null,
    aimAngle: Math.hypot(wantX, wantZ) > 8 ? Math.atan2(wantZ, wantX) : rot,
  }, leaseS);
}

/**
 * Write the reaction's intent bundle. The caller passes exactly the fields it wants changed;
 * every other field keeps its previous value so each module's historical write shape survives
 * (rubberneckers' strafe/throttle/aim extras included).
 */
function writeTrafficReactionIntent(host, entity, fields = {}) {
  const intent = routeIntentSlot(host.state, host.helpers, entity, 'traffic');
  if (!intent) return false;
  // Most of these are short bursts away from something, straight down one heading. Round the Helios seam one ran the
  // cutter into its own rocks at 170 a second, so a burst bends to stay clear of them, and brakes if nothing does.
  if (fields.moveZ > 0.5 && !fields.moveX && fields.brake === false && fields.aimAngle != null && entity.pos) {
    const clear = clearHeading(host.state, entity, fields.aimAngle);
    if (clear.brake) fields = { ...fields, moveZ: 0, boost: false, brake: true };
    else if (clear.turned) fields = { ...fields, aimAngle: clear.aim, boost: false };
  }
  intent.moveX ??= 0;
  intent.moveZ ??= 0;
  intent.boost ??= false;
  clearAITrigger(intent);
  intent.aimAngle ??= 0;
  if (fields.moveX != null) intent.moveX = fields.moveX;
  if (fields.moveZ != null) intent.moveZ = fields.moveZ;
  // A pulse plate only stores charge while boost is held and fires it all on release. A shooed Ironback
  // left at 470 a second and never came back to its work. It hurries on its jets.
  if (fields.boost != null) {
    intent.boost = fields.boost === true
      && resolvePropulsionProfile(entity, host.state).family !== DRIVE_FAMILIES.PULSE_PLATE;
  }
  if (fields.brake != null) intent.brake = fields.brake === true;
  if (fields.aimAngle != null) intent.aimAngle = fields.aimAngle;
  if (fields.strafe !== undefined) intent.strafe = fields.strafe;
  if (fields.throttle !== undefined) intent.throttle = fields.throttle;
  if (fields.aim !== undefined) intent.aim = fields.aim;
  return true;
}

/**
 * One tick of a world reaction's steering. `intent` is the field bundle the reaction wants the
 * hull to fly this tick; `durationS` is the reaction's remaining lifetime and only bounds the
 * interrupt fallback stamp + the lease session's expiry.
 *
 * Returns true when the reaction's intent is now the hull's single writer for the tick —
 * directly for an ambient hull, through the job owner's interrupt + control lease for a job
 * hull. Returns false when the hull belongs to a job that cannot be leased right now; the
 * caller must then leave the hull (and its job) alone.
 */
export function requestTrafficReaction(host, entity, intent, durationS) {
  if (!entity || !entity.data) return false;
  const jobs = host && host.helpers && host.helpers.npcJobs;
  const jobsLive = jobs && typeof jobs.claimControl === 'function'
    && typeof jobs.releaseControl === 'function'
    && typeof jobs.interrupt === 'function' && typeof jobs.resume === 'function';
  const now = finite(host && host.state && host.state.simTime, 0);
  // Whatever this request answers, stale sessions bound to an earlier tick go home first —
  // a reaction row that died without releasing must not hold a worker's hull forever.
  if (jobsLive) sweepReactionLeases(jobs, leaseBook(host), now);

  const jobId = entity.data.jobId;
  if (jobId == null) return writeTrafficReactionIntent(host, entity, intent);
  if (!jobsLive) return false;
  const leases = leaseBook(host);
  const boundS = Math.max(0.1, finite(durationS, 5));

  const claimId = reactionClaimId(entity);
  const held = leases.get(entity.id);
  if (held) {
    // Still ours only if the job still wears the claim we placed; anything else means the hull
    // changed jobs or owners underneath the reaction — drop the stale record and re-request.
    const live = held.jobId === jobId && typeof jobs.controlClaim === 'function'
      ? jobs.controlClaim(held.jobId)
      : null;
    if (live && live.claimId === held.claimId) {
      held.untilSimT = now + boundS;
      if (writeTrafficReactionIntent(host, entity, intent)) return true;
      releaseTrafficReaction(host, entity);
      return false;
    }
    // The hull changed jobs or somebody released/re-claimed underneath us: whatever claim the
    // old job still carries under our key is ours to hand back before the fresh request runs.
    leases.delete(entity.id);
    releaseReactionLease(jobs, held);
  }

  const existing = typeof jobs.controlClaim === 'function' ? jobs.controlClaim(jobId) : null;
  if (existing && existing.claimId !== claimId) return false; // another owner flies this hull

  if (!existing) {
    // Pause the job first — a controller borrows the hull, it does not buy the shift. Kernel
    // FLEE freezes progress so the job resumes exactly where the reaction found it; the stamp
    // bounds the fallback flee if the claim below is ever lost without a release.
    jobs.interrupt(jobId, {
      entityId: null,
      hold: false,
      slow: false,
      x: finite(entity.pos && entity.pos.x),
      z: finite(entity.pos && entity.pos.z),
      untilSimT: now + boundS,
    });
    const out = jobs.claimControl(jobId, { claimId, holder: TRAFFIC_REACTION_HOLDER });
    if (!out || out.granted !== true) {
      jobs.resume(jobId); // nobody is steering: hand the pause straight back
      return false;
    }
  }
  leases.set(entity.id, { jobId, claimId, untilSimT: now + boundS });
  if (writeTrafficReactionIntent(host, entity, intent)) return true;
  releaseTrafficReaction(host, entity);
  return false;
}

/**
 * End a reaction on a hull. Releases only the lease this module placed — a foreign claim, a
 * gone job, or an ambient hull all resolve without touching the hull's owner. Safe to call
 * unconditionally at any reaction end.
 */
export function releaseTrafficReaction(host, entity) {
  if (!host || !entity) return;
  const leases = host._trafficReactionLeases;
  const session = leases instanceof Map ? leases.get(entity.id) : null;
  if (!session) return;
  leases.delete(entity.id);
  const jobs = host.helpers && host.helpers.npcJobs;
  if (jobs) releaseReactionLease(jobs, session);
}
