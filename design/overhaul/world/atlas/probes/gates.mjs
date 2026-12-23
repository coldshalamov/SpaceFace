// Draft alternate endpoints, never writes sector data.
// node design/overhaul/world/atlas/probes/gates.mjs . design/overhaul/world - moved.json
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const position = o => o.pos ?? o.position ?? o.center ?? (o.x != null ? o : null);
const coordinates = s => [...s.matchAll(/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/g)].map(m => [+m[1], +m[2]]);
const circle = ([x, z], radius) => ({ x, z, radius });
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function footprints(where, size, reserve) {
  if (where.startsWith('anywhere')) return [];
  const points = coordinates(where);
  if (!points.length) return [];
  const rect = size.match(/^(\d+(?:\.\d+)?) x (\d+(?:\.\d+)?)/);
  const radius = rect ? Math.hypot(+rect[1], +rect[2]) / 2 : +(size.match(/^r (\d+(?:\.\d+)?)/)?.[1] ?? 10);
  const count = +(where.match(/(\d+) of them/)?.[1] ?? 0);
  const ring = where.match(/^(ring|spread) (\d+(?:\.\d+)?)/);
  if (ring) {
    const [x, z] = points[0], r = +ring[2];
    // Reserve the full disc for placement. A spread does not specify individual positions.
    if (reserve) return [circle(points[0], radius + r)];
    if (ring[1] === 'spread') return [];
    const n = count || 8;
    return Array.from({ length: n }, (_, i) => {
      const a = 2 * Math.PI * i / n;
      return circle([x + r * Math.cos(a), z + r * Math.sin(a)], radius);
    });
  }
  if (/^(line|path) /.test(where)) {
    const out = [];
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1], dx = points[i][0] - x, dz = points[i][1] - z;
      const length = Math.hypot(dx, dz), path = where.startsWith('path');
      const n = path ? Math.max(1, Math.ceil(length / 60)) : Math.max(1, count - 1);
      const padding = reserve && path ? length / (2 * n) : 0;
      for (let j = i === 1 ? 0 : 1; j <= n; j++) out.push(circle([x + dx * j / n, z + dz * j / n], radius + padding));
    }
    return out;
  }
  return [circle(points[0], radius)];
}

export function readPlaces(world, reserve = false) {
  const pages = new Map();
  for (const file of readdirSync(join(world, 'blocks')).filter(f => f.endsWith('.md'))) {
    const text = readFileSync(join(world, 'blocks', file), 'utf8').replaceAll('\r', '');
    const id = text.match(/^sector: (\S+)/m)?.[1], kind = text.match(/^kind: (\S+)/m)?.[1];
    if (!id || id === 'none' || kind === 'room') continue;
    const place = pages.get(id) ?? { road: false, pieces: [], built: [] };
    place.road ||= kind === 'road';
    pages.set(id, place);
    const section = text.split(/\n(?=## )/).find(s => s.startsWith("## What it's made of")) ?? '';
    const table = section.match(/^\| Piece \|[^\n]*\n\|[^\n]*\n((?:\|[^\n]*(?:\n|$))+)/m)?.[1] ?? '';
    for (const row of table.trim().split('\n')) {
      const [name, where, , size, type] = row.slice(1).split('|').map(s => s.trim());
      // The actual travel gates come from sectors.js. Vesta's moving gates are machinery.
      if (!size || /^Gate to /i.test(name) || type === 'takes it') continue;
      if (!reserve && type === 'people') continue;
      const target = !reserve && /\(built\)/i.test(name) ? place.built : place.pieces;
      for (const p of footprints(where, size, reserve)) {
        if (p.radius < 2000) target.push(p);
      }
    }
  }
  return pages;
}

function candidate(origin, centre, obstacles) {
  const clear = point => obstacles.every(o => distance(o, point) >= o.radius + 450);
  if (!clear(origin)) return origin;
  let best = origin;
  for (let step = 49; step >= 15; step--) {
    const snap = key => Math.round((centre[key] + (origin[key] - centre[key]) * step / 50) / 10) * 10;
    const point = { x: snap('x'), z: snap('z') };
    if (!clear(point)) break;
    if (distance(point, centre) < distance(best, centre)) best = point;
  }
  return best;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [repo, world, , output] = process.argv.slice(2);
  const { SECTORS } = await import(pathToFileURL(join(repo, 'src/data/sectors.js')));
  const pages = readPlaces(world, true), moved = {};
  for (const sector of SECTORS) {
    const place = pages.get(sector.id);
    if (!place || place.road) continue;
    const stations = (sector.stations ?? []).map(o => ({ ...position(o), radius: Math.max(90, o.radius ?? 0) }));
    const obstacles = [...place.pieces, ...stations];
    if (!obstacles.length) continue;
    const mean = key => obstacles.reduce((sum, p) => sum + p[key], 0) / obstacles.length;
    const centre = { x: mean('x'), z: mean('z') };
    for (const gate of sector.gates ?? []) {
      if (sector.id === 'sector_pallas_drift' && gate.to === 'sector_ceres_belt') continue;
      const origin = position(gate), point = candidate(origin, centre, obstacles);
      if (point === origin) continue;
      (moved[sector.id] ??= {})[gate.to] = point;
      console.log(sector.name, 'toward', gate.to, origin.x, origin.z, '=>', point.x, point.z);
    }
  }
  writeFileSync(output, JSON.stringify(moved, null, 2) + '\n');
}
