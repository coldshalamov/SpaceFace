import { clamp } from '../../core/math.js';

// Barrel stroke, in seconds for a medium gun.
const BARREL_LOAD_S = 0.03;
const BARREL_HOLD_S = 0.035;
const BARREL_RETURN_S = 0.16;

function resetBarrelStroke(data, barrel) {
  data.barrelRecoilX = 0;
  data.barrelStrokeT = -1;
  barrel.position.x = data.barrelBaseX;
  if (data.turretHead === barrel) barrel.position.y = data.barrelBaseY;
  barrel.position.z = data.barrelBaseZ;
}

// Compress, hold, return. The base pose is captured once per fitted weapon and the stroke is a
// function of its own age, so it cannot drift and cannot double up.
export function stepBarrelStroke(data, barrel, kick, dt, reset) {
  if (data.barrelBaseX == null) {
    data.barrelBaseX = barrel.position.x;
    data.barrelRecoilX = 0;
  }
  if (data.barrelBaseZ == null) {
    data.barrelBaseY = barrel.position.y || 0;
    data.barrelBaseZ = Number.isFinite(barrel.position.z) ? barrel.position.z : 0;
    data.barrelStrokeT = -1;
    data.barrelFrom = 0;
    data.barrelPeak = 0;
    data.barrelPace = 1;
    data.barrelAxisX = 1;
    data.barrelAxisY = 0;
    data.barrelAxisZ = 0;
  }
  if (reset) resetBarrelStroke(data, barrel);
  if (kick) {
    data.barrelFrom = data.barrelRecoilX || 0;
    data.barrelPeak = Math.min(-Math.max(0.14, kick * 0.7), data.barrelFrom);
    data.barrelPace = clamp(0.6 + kick * 1.6, 0.7, 1.4);
    data.barrelStrokeT = 0;
    // A turret head is its own barrel, so its offset is written in the mount's frame. Latch the
    // line it fired on; the head may keep turning.
    const turn = data.turretHead === barrel && barrel.rotation;
    const yaw = turn?.y || 0, pitch = turn?.z || 0;
    const planar = Math.cos(pitch);
    data.barrelAxisX = Math.cos(yaw) * planar;
    data.barrelAxisY = Math.sin(pitch);
    data.barrelAxisZ = -Math.sin(yaw) * planar;
  }
  if (!(data.barrelStrokeT >= 0)) return;
  data.barrelStrokeT += dt;
  const age = data.barrelStrokeT / data.barrelPace;
  if (age < BARREL_LOAD_S) {
    const left = 1 - age / BARREL_LOAD_S;
    data.barrelRecoilX = data.barrelFrom + (data.barrelPeak - data.barrelFrom) * (1 - left * left);
  } else if (age < BARREL_LOAD_S + BARREL_HOLD_S) {
    data.barrelRecoilX = data.barrelPeak;
  } else {
    const u = (age - BARREL_LOAD_S - BARREL_HOLD_S) / BARREL_RETURN_S;
    if (u >= 1) {
      resetBarrelStroke(data, barrel);
      return;
    }
    data.barrelRecoilX = data.barrelPeak * (1 - u * u * (3 - 2 * u));
  }
  barrel.position.x = data.barrelBaseX + data.barrelAxisX * data.barrelRecoilX;
  if (data.turretHead === barrel) barrel.position.y = data.barrelBaseY + data.barrelAxisY * data.barrelRecoilX;
  barrel.position.z = data.barrelBaseZ + data.barrelAxisZ * data.barrelRecoilX;
}
