import { walls } from './rock.js';

// Same chainage as the rock lips. Local +Z goes into the stone.
export function bankLayout(span, start, index) {
  const count = start < 80 ? 8 : 6;
  const width = Math.min(15, span * .45);
  return Array.from({ length: count }, (_, i) => {
    const n = start + i;
    const tier = (2 * i + index * 5) % 13 - 5;
    const u = ((i + index) % 2 ? 1 : -1) * span * .225;
    const open = n % 17 === 3 || n % 29 === 0;
    return { n, tier, y: tier * 8, u, open, width, depth: open ? -3 : -5 };
  });
}

export function wellBanks(visit) {
  let start = 0, index = 0;
  for (const { id, x, z, dx, dz } of walls) {
    if (id !== 'well') continue;
    const span = Math.hypot(dx, dz);
    if (dz) {
      const cells = bankLayout(span, start, index);
      const yaw = -Math.atan2(dz, dx);
      const place = (u, y, depth) => ({
        x: x + dx / 2 + (u * dx - depth * dz) / span, y,
        z: z + dz / 2 + (u * dz + depth * dx) / span,
        yaw: yaw + Math.PI, quarter: Math.round((yaw + Math.PI) * 2 / Math.PI),
      });
      visit(start, cells, place, span);
      start += cells.length;
    }
    index++;
  }
}

export function trackBay(i) {
  const yaw = i * Math.PI / 40;
  return { x: 127 * Math.sin(yaw), z: 127 * Math.cos(yaw) - 325, yaw, leg: i % 20 === 15 };
}
