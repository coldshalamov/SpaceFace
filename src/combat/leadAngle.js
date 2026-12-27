// The one deterministic lead / intercept solver, for weapon fire, enemy gunnery, turrets and the
// HUD lead pip. `solveLeadSolution` is the single solution record; `solveLeadAngle` is its angle.
//
// Frames: the shot leaves at `projSpeed` along the aim line. By default it is aim-true (the
// shooter's own velocity is not added to the shot), so the line points at where the target will be.
// With `inheritShooterVelocity` the shot carries the shooter's velocity: the intercept is solved in
// the shooter's frame and the aim line points along the relative path (this replaces the old
// two-pass distance iteration in enemy fire control).
function leadTime(px, pz, rvx, rvz, ps, py, rvy) {
  const a = rvx * rvx + rvz * rvz + rvy * rvy - ps * ps;
  const b = 2 * (px * rvx + pz * rvz + py * rvy);
  const c = px * px + pz * pz + py * py;
  let t = 0;
  if (c > 1e-9) {
    if (Math.abs(a) < 1e-9) {
      const linearT = Math.abs(b) > 1e-9 ? -c / b : -1;
      if (linearT > 0) t = linearT;
    } else {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const root = Math.sqrt(disc);
        const t0 = (-b - root) / (2 * a);
        const t1 = (-b + root) / (2 * a);
        if (t0 > 0 && t1 > 0) t = Math.min(t0, t1);
        else if (t0 > 0) t = t0;
        else if (t1 > 0) t = t1;
      }
    }
  }
  return t;
}

function solve(shooter, tgt, projSpeed, opts, out) {
  const sp = (shooter && shooter.pos) || { x: 0, z: 0 };
  const sv = (shooter && shooter.vel) || { x: 0, z: 0 };
  const tp = (tgt && tgt.pos) || { x: 0, z: 0 };
  const tv = (tgt && tgt.vel) || { x: 0, z: 0 };
  const px = tp.x - sp.x, pz = tp.z - sp.z;
  // Socket offsets alone are cosmetic in overhead. A chase participant
  // (or a mount explicitly solving in space) opts into the vertical axis.
  const spatial = opts?.spatial || shooter?._chaseFlight || tgt?._chaseFlight;
  if (!Number.isFinite(projSpeed)) {
    if (out) { out.valid = false; out.timeS = 0; out.aimPoint = { x: tp.x, z: tp.z }; out.angle = Math.atan2(pz, px); }
    if (out && spatial) out.aimPoint.y = tp.y || 0;
    return Math.atan2(pz, px);
  }
  const rvx = (tv.x || 0) - (sv.x || 0), rvz = (tv.z || 0) - (sv.z || 0);
  const py = spatial ? (tp.y || 0) - (sp.y || 0) : 0;
  const rvy = spatial ? (tv.y || 0) - (sv.y || 0) : 0;
  const t = leadTime(px, pz, rvx, rvz, Math.max(1, projSpeed), py, rvy);
  const maxTimeS = opts && Number.isFinite(opts.maxTimeS) ? opts.maxTimeS : Infinity;
  const valid = t > 0 && t <= maxTimeS;
  const useT = valid ? t : 0;
  const inherit = !!(opts && opts.inheritShooterVelocity);
  const aimx = px + (inherit ? rvx : tv.x) * useT;
  const aimz = pz + (inherit ? rvz : tv.z) * useT;
  const angle = Math.atan2(aimz, aimx);
  if (out) { out.valid = valid; out.timeS = useT; out.aimPoint = { x: sp.x + aimx, z: sp.z + aimz }; out.angle = angle; }
  if (out && spatial) out.aimPoint.y = (tp.y || 0) + (inherit ? rvy : tv.y || 0) * useT;
  return angle;
}

/**
 * The solution record: { valid, timeS, aimPoint, angle }. `valid` is false when no physical
 * intercept exists inside `opts.maxTimeS` (the angle is then the plain bearing, the safe
 * fallback). A non-finite projSpeed is an instant weapon: bearing only. The HUD pip and the
 * tether preview read this record; enemy and turret fire read its angle.
 */
export function solveLeadSolution(shooter, tgt, projSpeed, opts) {
  const out = { valid: false, timeS: 0, aimPoint: null, angle: 0 };
  solve(shooter, tgt, projSpeed, opts, out);
  return out;
}

/** The angle alone, with no allocation (the per-shot hot path). */
export function solveLeadAngle(shooter, tgt, projSpeed, opts) {
  return solve(shooter, tgt, projSpeed, opts, null);
}
