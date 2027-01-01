import { playerAimLeadSpeed, solveMountLead } from '../../src/combat/aimAssist.js';

export function gunLead({ state, pilot }, target) {
  return solveMountLead(pilot.pos, pilot.vel, target, playerAimLeadSpeed(state), true).aimPoint;
}

// Close from range, go across the bow and ease off before losing the angle.
export function passAcross(h) {
  const { hold, up, pilot } = h;
  const down = new Set();
  function key(code, on) {
    if (down.has(code) === on) return;
    if (on) { hold(code); down.add(code); }
    else { up(code); down.delete(code); }
  }
  return (foe, side = 1) => {
    const x = foe.pos.x - pilot.pos.x, z = foe.pos.z - pilot.pos.z;
    const distance = Math.hypot(x, z);
    const bearing = Math.atan2(z, x) + side * (distance > 255 ? 0.7 : distance < 130 ? 2.4 : 1.45) - pilot.rot;
    const error = Math.atan2(Math.sin(bearing), Math.cos(bearing));
    const speed = Math.hypot(pilot.vel.x, pilot.vel.z);
    key('KeyA', error < -0.22);
    key('KeyD', error > 0.22);
    key('KeyX', speed > 150 && distance < 220);
    key('KeyW', Math.abs(error) < 0.72 && (speed < 130 || distance > 240));
  };
}

export function steer({ pilot, hold, up }, point) {
  const x = point.x - pilot.pos.x, z = point.z - pilot.pos.z;
  const angle = Math.atan2(z, x) - pilot.rot;
  const error = Math.atan2(Math.sin(angle), Math.cos(angle));
  const brake = Math.hypot(x, z) < 10 + Math.hypot(pilot.vel.x, pilot.vel.z) * 0.25;
  (error < -0.2 ? hold : up)('KeyA');
  (error > 0.2 ? hold : up)('KeyD');
  (brake ? hold : up)('KeyX');
  (!brake && Math.abs(error) < 0.6 ? hold : up)('KeyW');
}
