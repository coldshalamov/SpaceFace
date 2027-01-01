import { ManeuverKind } from './contracts.js';
import { PALLET_JACK, PALLET_JACK_ENEMY } from '../data/palletJack.js';

// One maneuver/flight owner. This shapes its intent, never writes a force or velocity.
export function palletJackDecision(decision, state, entityId = decision?.entityId) {
  const e = state.entities.get(entityId), view = e?.data?.palletJack;
  if (e?.data?.lootTableId !== PALLET_JACK.enemyId || !view) return decision;
  const hold = ['negotiating', 'drop'].includes(view.phase);
  const windup = ['target', 'grab', 'acquiring'].includes(view.phase);
  const slot = view.flightPoint || e.pos;
  const tracking = view.phase === 'approach' || windup;
  let velocity = hold ? { x: 0, z: 0 } : view.flightVelocity || { x: 0, z: 0 };
  if (view.phase === 'approach') {
    const dx = slot.x - e.pos.x, dz = slot.z - e.pos.z;
    // Spend at most one second of forward acceleration on closure, then
    // ease off as the socket comes within a braking run of the cargo.
    const gain = Math.min(0.28, PALLET_JACK_ENEMY.accel / Math.max(1, Math.hypot(dx, dz)));
    // Damp sideways slip before inserting the forks. The broad hull cannot
    // slide over a pod to acquire it from the side.
    const c = Math.cos(view.faceAngle), s = Math.sin(view.faceAngle);
    const slip = (e.vel.z - velocity.z) * c - (e.vel.x - velocity.x) * s;
    // A long chase arrives faster than the forks can stop. Brake for the excess,
    // or the tug runs over its slot and knocks the load out of its own jaws.
    const closing = (e.vel.x - velocity.x) * c + (e.vel.z - velocity.z) * s;
    const excess = Math.max(0, closing - Math.max(0, dx * c + dz * s) * 0.7);
    const clearance = PALLET_JACK.forkHalfWidth - PALLET_JACK.cargoRadiusMax;
    const standOff = Math.min(e.radius, Math.max(0, Math.abs(dz * c - dx * s) - clearance));
    velocity = {
      x: velocity.x + (dx - c * standOff) * gain + s * slip - c * excess,
      z: velocity.z + (dz - s * standOff) * gain - c * slip - s * excess,
    };
  }
  return { ...decision, targetId: null, fire: false, allowedActionId: null,
    maneuver: { ...(decision.maneuver || {}), entityId: e.id, kind: ManeuverKind.FORMATION,
      // Track the observed moving fork slot throughout approach. A cargo body is
      // not always in the combat contact set; a blind intercept overshoots it.
      targetId: tracking ? view.targetEntityId ?? null : null,
      formationSlot: { ...slot },
      flightPoint: tracking ? { ...slot } : null,
      matchFormationVelocity: tracking,
      formationVelocity: velocity,
      enemyMindOwned: true, breakFormation: true, formationBound: 0,
      faceAngle: view.faceAngle ?? e.rot, turnRate: PALLET_JACK_ENEMY.turnRate,
      speedLimit: tracking ? PALLET_JACK_ENEMY.maxSpeed : hold ? 8 : view.loaded ? 35 : 55,
      reason: 'pallet-jack-physical-freight' },
  };
}
