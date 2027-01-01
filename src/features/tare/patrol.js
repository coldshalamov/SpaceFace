import { distance, drive } from './bodies.js';

const RING = 0.75, OUT = 0.88, WIND = 0.84, INNER = 62, CENTER_Z = -325;

function ring(g, r) {
  return { x: g.eye.x * r, z: CENTER_Z + (g.eye.z - CENTER_Z) * r };
}

export function patrol(site, now, dt) {
  const p = site.pilot;
  if (!site.caught && p.pos.z <= -303 && Math.abs(p.pos.x) < 100) {
    site.bound = site.caught = now;
    for (const g of site.guards.slice(0, 6)) g.tied = !g.broken && !site.held(g);
    if (!site.guards.some(g => g.tied)) site.bound = null;
  }
  const awake = site.caught > 0 && p.pos.z < -160 && p.pos.z > -488;
  for (const g of site.guards) {
    if (g.broken || g.panic > now || site.held(g)) continue;
    const mate = site.guards[g.index ^ 1];
    const scared = (g.panic && now - g.panic < 2)
      || now - mate.lostAt < 4 || site.held(mate) || (mate.panic && now - mate.panic < 2)
      || distance(g.pos, p.pos) < 28
      || site.heads.some(h => !h.fixed && !h.sunk && distance(g.pos, h.pos) < 38);
    // Adjacent ships are a pair; each pair takes its turn sweeping in, standing
    // off inside the 70 m swing and pulling back slower than a 90 m/s ball.
    const u = awake ? (now - site.caught + (g.index >> 1) * 2) % 10 : -1;
    let { x: tx, z: tz } = ring(g, RING);
    let vmax = 52, flee = false;
    if (g.tied) ({ x: tx, z: tz } = ring(g, OUT));
    else if (scared) {
      ({ x: tx, z: tz } = ring(g, OUT));
      vmax = 66;
      flee = true;
    } else if (u >= 0 && u < 0.7) {
      ({ x: tx, z: tz } = ring(g, WIND));
      vmax = 46;
    } else if (u >= 0.7 && u < 3) {
      const d = distance(g.pos, p.pos) || 1;
      tx = p.pos.x + (g.pos.x - p.pos.x) / d * INNER;
      tz = p.pos.z + (g.pos.z - p.pos.z) / d * INNER;
      vmax = u < 2.2 ? 70 : 50;
    } else if (u >= 3 && u < 4.6) {
      vmax = 58;
      flee = true;
    }
    const x = tx - g.pos.x, z = tz - g.pos.z;
    const d = Math.hypot(x, z) || 1;
    const k = Math.min(2, vmax / d);
    drive(g, x * k, z * k, dt * 7);
    g.rot = flee ? Math.atan2(z, x) : Math.atan2(p.pos.z - g.pos.z, p.pos.x - g.pos.x);
  }
}
