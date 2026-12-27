// Copy the event witness, never the live body or the planar damage packet.
// An explicit zero on a raised hull is a measured contact, not a missing Y.
export function combatEventPosition(pos, fallbackY = 0) {
  const y = Number.isFinite(pos.y) ? pos.y : fallbackY;
  return Number.isFinite(y) && (y !== 0 || fallbackY !== 0)
    ? { x: pos.x, y, z: pos.z }
    : { x: pos.x, z: pos.z };
}

// Standalone kills lack the campaign presentation receipt. Keep their center
// distinct from the breach after the worker retires the victim.
export function fallbackKillPose(target, hitPos) {
  const pose = { pos: combatEventPosition(target.pos) };
  if (hitPos) pose.breachPoint = combatEventPosition(hitPos, target.pos.y);
  if (Number.isFinite(target.vel?.y) && target.vel.y !== 0) {
    pose.targetVelocity = combatEventPosition(target.vel);
  }
  return pose;
}
