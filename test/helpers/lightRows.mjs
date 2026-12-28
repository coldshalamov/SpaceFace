// Hand-built light rows and ticks, the way the render table hands them to lightSwarm.
export const lightBody = ({ slot = 0, x = 0, z = 0, hx = 1, hz = 0, skin = 1, kind = 1, phase = 0, pattern = 0, flags = 0,
  hull = 1, warn = 0, tx = 0, tz = 0, burn = 0, radius = 10, reach = 0, cold = 0 } = {}) =>
  [slot, 0, x, z, hx, hz, skin, kind + 8 * phase + 64 * pattern + flags, hull, 0, warn, tx, tz, 0, burn, radius, 0, reach, cold, 0];
export const lightTick = (rows, simTime = 1, extra = {}) => ({ simTime, epoch: 1, lifecycleGeneration: 1,
  lightOriginX: 0, lightOriginZ: 0, lightCount: rows.length, lightShotCount: 0,
  light: new Float32Array(rows.flat()), lightShots: new Float32Array(0), ...extra });
export function drawRows(swarm, rows, simTime = 1, extra = {}, reducedMotion = true) {
  const tick = lightTick(rows, simTime, extra);
  swarm.update({ slotA: tick, slotB: tick, alpha: 1 }, { x: 0, z: 0 }, false, reducedMotion);
  return swarm;
}
