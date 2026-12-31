import * as L from './battleLayout.js';
import { couplingScale, fieldAffectsBody } from '../fields/fieldKernel.js';
import { shoveFrontDv, shoveHitsFor, shovePunchAt } from '../../combat/hullTopple.js';
import { resolveHitstunLaw } from '../../combat/impulseKernel.js';
import { hullStabilityDv } from '../../data/hullStability.js';

// bt_zones already integrates the continuous repulsor. Deliver only its
// travelling impulse here, before the crowd can steer or fire this step.
export function shoveLightFront(pack, field, deployment, owner, hits, now, dt) {
  const p = deployment?.swarmFeelPhases;
  if (!pack || !owner || !(p?.punchPressure > 0)) return;
  const elapsed = now - (Number.isFinite(deployment.deployedAt) ? deployment.deployedAt : field.createdAt);
  if (!(elapsed >= 0 && elapsed <= p.punchS && p.punchS > 0 && dt > 0)) return;
  const reached = field.radius * Math.min(1, (elapsed + dt) / p.punchS);
  const seen = shoveHitsFor(hits, field.id).light;
  const profile = { type: 'drone', mass: 1, team: 1, dynamic: true };
  if (!fieldAffectsBody(field, profile)) return;
  const attackerMass = owner.physicsBody?.mass || owner.mass || 16;
  pack.visit(field.center, reached, (table, i) => {
    const { mark, body, k } = table.world;
    const generation = mark.GEN[i];
    if (seen.get(i) === generation || mark.PHASE[i] === L.LATCHED || !(body.INVM[i] > 0)) return;
    const dx = table.x(i) - field.center.x, dz = table.z(i) - field.center.z;
    const r = Math.hypot(dx, dz);
    const punch = shovePunchAt(p, elapsed, dt, r, field.radius);
    if (!(punch > 0)) return;
    const kind = mark.KIND[i] * L.K_W;
    if (k[kind + L.K_BITS] & L.B_ROOTED) return;
    const mass = k[kind + L.K_MASS];
    if (!(mass > 0)) return;
    profile.mass = mass;
    const ux = dx / r, uz = dz / r;
    const dv = shoveFrontDv(owner, profile, mass, ux, uz, punch, couplingScale(profile), false);
    if (!(dv > 0)) return;
    pushLightHull(table, i, ux, uz, dv, attackerMass, true);
    seen.set(i, generation);
  });
}

// A projectile and a pressure front can both turn a rolling ship. Neither
// restarts its stun or catches the approaching component a second time.
export function pushLightHull(table, i, ux, uz, dv, attackerMass, credited, leverArm = null) {
  const { mark, body, k } = table.world;
  const kind = mark.KIND[i] * L.K_W;
  const mass = k[kind + L.K_MASS];
  const law = body.TUMBLE[i] > 0 ? null : resolveHitstunLaw({ deltaV: dv, victimMass: mass, attackerMass,
    victimCruise: k[kind + L.K_SPEED], stabilityDv: hullStabilityDv({ mass }), shove: true, leverArm });
  // Match tumbleStates' outbound floor. Catch only a toppling hull's
  // approach, leaving tangential and outbound momentum alone.
  const topples = law?.durationS > 0;
  const inbound = topples ? Math.max(0, -body.VX[i] * ux - body.VZ[i] * uz) : 0;
  table.push(i, ux * (dv + inbound), uz * (dv + inbound), 0, credited);
  if (!topples) return;
  // A contact arm is measured about physical +Y. A light row turns in
  // game yaw (the opposite sign), including when promoted to a full hull.
  const cross = leverArm == null ? body.HZ[i] * ux - body.HX[i] * uz : -leverArm;
  const side = Math.abs(cross) > 1e-6 ? Math.sign(cross) : (i % 2 ? 1 : -1);
  table.tumble(i, law.durationS, side * (law.flipSpin ?? law.entrySpin) / (2 * Math.PI));
}
