// One speed and phase for all the nacelles of a ship. Integrate the
// angle so opening the throttle cannot jump the blades between frames.
export function createDriveSpool(angle = 0) {
  const rotor = { angle, drive: 0, working: 0 };
  let clock = null, spool = 0;
  return function step(velocity, t) {
    const speed = Math.hypot(Number.isFinite(velocity?.x) ? velocity.x : 0,
      Number.isFinite(velocity?.z) ? velocity.z : 0, Number.isFinite(velocity?.y) ? velocity.y : 0);
    const dt = clock == null ? 0 : Math.min(.25, Math.max(0, t - clock));
    clock = t;
    rotor.drive = Math.min(1, speed / 135);
    rotor.working = Math.min(1, speed / 6);
    // Wind down more slowly than the drive spins up. Settle completely
    // at berth so the final fraction of a degree can sleep.
    if (dt > 0 && (rotor.working || spool)) {
      const rate = rotor.working > spool ? 5 : 2.5;
      if (rotor.working !== spool) spool += (rotor.working - spool) * (1 - Math.exp(-rate * dt));
      if (!rotor.working && spool < .002) spool = 0;
      rotor.angle = (rotor.angle + (1.5 + rotor.drive * 8) * spool * dt) % (2 * Math.PI);
    }
    return rotor;
  };
}
