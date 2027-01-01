import { rooms, doors } from './rooms.js';
import { body, clamp, push, speed, split } from './bodies.js';

// Cut matching mouths in both outlines. Render and contact use these same lips.
const mouths = [{ y: 125, width: 30 }, { y: 165, width: 30 }, ...doors,
  { y: 1245, width: 160 }, { y: 1335, width: 160 }];
export const walls = [];
for (const { outline, id } of rooms) {
  for (let i = 0; i < outline.length; i++) {
    const [x, y] = outline[i];
    const [end, top] = outline[(i + 1) % outline.length];
    const add = (a, b) => {
      if (a !== b || y !== top) walls.push({ id, x: a, z: -y, dx: b - a, dz: y - top });
    };
    const mouth = y === top && mouths.find(m => m.y === y);
    if (!mouth) add(x, end);
    else {
      const edge = Math.sign(x) * mouth.width / 2;
      add(x, edge);
      add(-edge, end);
    }
  }
}

export function confine(site, b) {
  if (site.well && !site.hall) {
    site.well.strike(site, b);
    if (b === site.pilot && !site.out && b.pos.z < -185) site.well.southClosed = true;
    if (site.well.southClosed && !site.out && Math.abs(b.pos.x) < 15 + b.radius &&
        Math.abs(b.pos.z + 165) < b.radius + 1) {
      const side = b.prevPos.z > -165 ? 1 : -1;
      b.pos.z = -165 + side * (1 + b.radius);
      if (side * b.vel.z < 0) push(b, 0, -1.05 * b.mass * b.vel.z);
    }
  }
  for (const { x, z, dx, dz } of walls) {
    if (Math.abs(b.pos.z - z) > Math.abs(dz) + b.radius) continue;
    const rx = b.pos.x - x, rz = b.pos.z - z;
    const t = clamp((rx * dx + rz * dz) / (dx * dx + dz * dz), 0, 1);
    const d = Math.hypot(rx - dx * t, rz - dz * t);
    if (d >= b.radius || !d) continue;
    const nx = (rx - dx * t) / d, nz = (rz - dz * t) / d;
    b.pos.x += nx * (b.radius - d);
    b.pos.z += nz * (b.radius - d);
    const vn = b.vel.x * nx + b.vel.z * nz;
    if (vn >= 0) continue;
    const j = -vn * (b.kind === 'head' ? 1.65 : 1.05) * b.mass;
    push(b, j * nx, j * nz);
    if (b.kind === 'guard' && vn < -85) split(site, b, j);
  }
  for (const door of site.doors) {
    if (door.open || door.broken || Math.abs(b.pos.z + door.y) > b.radius + 4
      || Math.abs(b.pos.x - door.x) > door.width / 2 + b.radius) continue;
    if (door.id === 3 && ['pilot', 'head'].includes(b.kind) && speed(b) * b.mass >= 38000) {
      door.broken = true;
      door.at = site.state.simTime;
      const panel = body(site, 'shutter', door.x, door.y, 700, 12, { life: 3, angVel: 0.7 });
      // The track only gives along the tunnel. Transfer that component of
      // momentum to the leaf, keeping the sideways travel of a swung head.
      const impulse = b.vel.z / (1 / b.mass + 1 / panel.mass);
      push(panel, 0, impulse);
      push(b, 0, -impulse);
      door.panel = panel;
      site.bursts.push({ x: door.x, z: -door.y, size: 23, at: door.at });
    } else {
      const side = Math.sign(b.prevPos.z + door.y) || 1;
      b.pos.z = -door.y + side * (b.radius + 4);
      if (side * b.vel.z < 0) push(b, 0, -1.4 * b.mass * b.vel.z);
    }
  }
}
