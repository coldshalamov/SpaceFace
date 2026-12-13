export function corsairWingPass(entity, tick) {
  const pass = entity?.data?.swarmWingPass;
  return pass && tick < pass.expiresAt && entity.alive !== false ? pass : null;
}

// The stock doctrine still owns target, phase, admission and expiry. Announce the same
// parallel lane the firing intent will use, including for a cue deferred during a hold.
export function corsairWingCue(doctrine, entity, tick) {
  const pass = corsairWingPass(entity, tick);
  if (!pass || !doctrine?.aimCommit) return doctrine;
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
