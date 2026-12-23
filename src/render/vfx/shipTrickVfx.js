// Every ship's trick draws one mark of its own, on the frame it happens: cut brass and neon laid in
// the world where the force went, never a glow round the ship. All of it is short streaks from the
// shared pool. With reduced motion the marks stand still and fade together.
const CYAN = '#74e4ff', BRASS = '#ffc24a', HOT = '#fff3d6', MAGENTA = '#ff5fd2', RED = '#ff5a3c';
const PRIORITY = 1;

/** One cut mark centred on x,z, lying along `a`, drifting along the unit vector dx,dz. */
function mark(owner, view, x, z, a, length, width, life, color, drift = 0, dx = 0, dz = 0) {
  const v = view.still ? 0 : drift;
  owner._spawnProjectileTrailStreak(x, 0.5, z, view.still ? 0.4 : life, width, length, view.opacity, color,
    dx * v, dz * v, Math.cos(a), Math.sin(a), PRIORITY);
}

/** Hitch: the catch. A run of gear teeth cut on the swing it is being flung round, ticking away ahead. */
export function presentCatch(owner, view, ship, anchor, dv) {
  const x = ship.pos.x - anchor.pos.x, z = ship.pos.z - anchor.pos.z;
  const radius = Math.hypot(x, z);
  if (!(radius > 1) || !dv) return;
  const side = Math.sign(dv), from = Math.atan2(z, x);
  const teeth = 6 + Math.round(Math.min(1, Math.abs(dv) / 60) * 6);
  const step = Math.min(0.2, 14 / radius);
  for (let i = 0; i < teeth; i++) {
    const a = from + side * step * (i + 1.4), tall = i % 3 === 0;
    const r = radius + (tall ? 2 : 0);
    mark(owner, view, anchor.pos.x + Math.cos(a) * r, anchor.pos.z + Math.sin(a) * r, a,
      tall ? 26 : 15, tall ? 6 : 4.2, 0.24 + i * 0.045, tall ? BRASS : CYAN);
  }
}

/** Shiv: the burn. A ruled rail down the locked course, with the divisions still ahead of it. */
export function presentBurn(owner, view, ship, heading) {
  const dx = Math.cos(heading), dz = Math.sin(heading), start = (ship.radius || 10) + 8;
  const { x, z } = ship.pos;
  for (const half of [-1, 1]) {
    const off = half * 7;
    mark(owner, view, x + dx * (start + 150) - dz * off, z + dz * (start + 150) + dx * off, heading, 300, 2.6, 0.5, MAGENTA);
  }
  for (let i = 0; i < 9; i++) {
    const at = start + 12 + i * 34, long = i % 2 === 0;
    mark(owner, view, x + dx * at, z + dz * at, heading + Math.PI / 2, long ? 26 : 14, long ? 5 : 3,
      0.22 + i * 0.04, long ? HOT : MAGENTA);
  }
}

/** Hornet: the let-go. Hazard chevrons punched into the air where it was standing, points forward. */
export function presentFling(owner, view, ship, vx, vz, launchDv) {
  const speed = Math.hypot(vx, vz);
  if (!(speed > 0)) return;
  const dx = vx / speed, dz = vz / speed, heading = Math.atan2(dz, dx);
  const size = 15 + Math.min(1, launchDv / 90) * 15, start = (ship.radius || 14) + 4;
  for (let i = 0; i < 4; i++) {
    const back = start + i * size * 0.62;
    for (const half of [-1, 1]) {
      const a = heading + half * 2.36, reach = size * 0.5;
      mark(owner, view, ship.pos.x - dx * back + Math.cos(a) * reach, ship.pos.z - dz * back + Math.sin(a) * reach, a,
        size * 1.1, 5.2 - i * 0.7, 0.5 - i * 0.07, i % 2 ? HOT : BRASS, speed * 0.25, dx, dz);
    }
  }
}

/** Mule: the bowl. Three plates sheared off the bow with the ship it threw, or a crumpled stack where it stopped. */
export function presentBowl(owner, view, at, nx, nz, side, stopped) {
  const dx = -nx, dz = -nz, heading = Math.atan2(dz, dx);
  if (stopped) {
    for (let i = 0; i < 5; i++) {
      mark(owner, view, at.x - dx * i * 5, at.z - dz * i * 5, heading + Math.PI / 2 + (i % 2 ? 0.16 : -0.16),
        40 - i * 5, 3.6, 0.55 - i * 0.05, i ? RED : HOT);
    }
    return;
  }
  // The mouldboard's edge goes with them, broadside on.
  mark(owner, view, at.x + dx * 6, at.z + dz * 6, heading + Math.PI / 2, 58, 7, 0.28, HOT, 190, dx, dz);
  for (let i = -1; i <= 1; i++) {
    const a = heading + (side || 0) * 0.4 + i * 0.42, ax = Math.cos(a), az = Math.sin(a);
    mark(owner, view, at.x + ax * 16, at.z + az * 16, a, 34, 8, 0.4, i ? BRASS : HOT, 230, ax, az);
  }
}
