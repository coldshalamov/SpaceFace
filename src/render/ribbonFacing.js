// Unit XZ tangent with optional slope. Keep the authored across axis end-on.
export function faceRibbonEye(out, tx, ty, tz, vx, vy, vz, mix = 1) {
  const cx = ty * vz - tz * vy, cy = tz * vx - tx * vz, cz = tx * vy - ty * vx;
  const size = Math.hypot(cx, cy, cz);
  if (!(size > 1e-6)) {
    out.nx = -tz; out.ny = 0; out.nz = tx;
    return;
  }
  out.nx = cx / size; out.ny = cy / size; out.nz = cz / size;
  if (mix >= 1) return;
  // Choose the nearer of the two equivalent sides before blending from overhead.
  const weight = tx * out.nz - tz * out.nx < 0 ? -mix : mix;
  const x = weight * out.nx - (1 - mix) * tz, y = weight * out.ny, z = weight * out.nz + (1 - mix) * tx;
  const length = Math.hypot(x, y, z) || 1;
  out.nx = x / length; out.ny = y / length; out.nz = z / length;
}
