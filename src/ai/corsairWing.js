import { ManeuverKind } from './contracts.js';

// The stock doctrine still owns target, phase, admission and expiry. Announce the same
// parallel lane the firing intent will use, including for a cue deferred during a hold.
export function corsairWingCue(doctrine, entity, tick) {
  const pass = entity?.data?.swarmWingPass;
  if (!pass || tick >= pass.expiresAt || !doctrine?.aimCommit) return doctrine;
  const { angle, rightX, rightZ } = pass;
  const line = doctrine.attackLine;
  // A parallel shot still has a muzzle width. A zero-width corridor gets
  // rejected by the warning renderer, making the passage invisible.
  const capRad = line?.range > 0 ? Math.atan2(Math.min(14, entity.radius || 12), line.range)
    : doctrine.aimCommit.capRad;
  return { ...doctrine,
    aimCommit: { ...doctrine.aimCommit, bearing: angle, capRad },
    attackLine: line && { ...line, heading: angle, dir: { x: rightZ, z: -rightX } },
  };
}

// The ordinary steering planner still owns acceleration, separation and obstacle avoidance.
export function corsairWingDecision(behavior, state, entityId) {
  if (!(state?.run?.wave >= 10)) return behavior;
  const hull = state.entities?.get(entityId);
  const pass = hull?.data?.swarmWingPass;
  if (!pass || state.tick >= pass.expiresAt || hull.alive === false) return behavior;
  return { ...behavior, maneuver: {
    kind: ManeuverKind.FORMATION, entityId, targetId: null, enemyMindOwned: true, breakFormation: true,
    formationSlot: { x: pass.x, z: pass.z }, formationVelocity: { x: 0, z: 0 },
    faceAngle: pass.angle, reason: 'corsair-lineup',
  } };
}
