// Map gaps, not visibility or fun. Supply a candidate file in the last slot to compare layouts.
// node design/overhaul/world/atlas/probes/road.mjs . design/overhaul/world 1 show moved.json
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { position, readPlaces } from './gates.mjs';

const [repo, world, , show, file] = process.argv.slice(2);
const { SECTORS } = await import(pathToFileURL(join(repo, 'src/data/sectors.js')));
const { zonesForSector } = await import(pathToFileURL(join(repo, 'src/data/sectorZones.js')));
const pages = readPlaces(world);
const moved = file ? JSON.parse(readFileSync(file, 'utf8')) : {};
const shape = o => ({ ...position(o), radius: o.radius ?? o.clusterRadius ?? 10 });
const median = values => {
  const sorted = [...values].sort((a, b) => a - b), n = sorted.length;
  return (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2;
};

function survey(legs, marks) {
  let gap = 0, total = 0, longest = 0, route = '';
  for (const { a, b, length } of legs) {
    const n = Math.ceil(length / 20), step = length / n;
    let run = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const hit = marks.some(o => Math.abs(o.x - x) <= 119.7 + o.radius && Math.abs(o.z - z) <= 71.1 + o.radius);
      total += step;
      if (hit) { run = 0; continue; }
      gap += step;
      run += step;
      if (run > longest) { longest = run; route = a.name + ' to ' + b.name; }
    }
  }
  return { percent: 100 * gap / total, longest, route };
}

const rows = [];
for (const s of SECTORS) {
  const gates = (s.gates ?? []).map(g => ({ ...shape(g), ...moved[s.id]?.[g.to], name: g.to }));
  const docks = (s.stations ?? []).map(d => ({ ...shape(d), name: d.name ?? d.id }));
  const legs = [];
  for (const [i, a] of gates.entries()) {
    for (const b of [...docks, ...gates.slice(i + 1)]) {
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length) legs.push({ a, b, length });
    }
  }
  if (!legs.length) continue;
  // The same gate positions define both the leg and the markers. Never leave an old endpoint behind.
  const page = pages.get(s.id);
  const base = [...gates, ...docks, ...(s.pois ?? []).map(shape), ...(page?.built ?? [])];
  const proposed = [...base, ...(page?.pieces ?? [])];
  const areas = [...(s.fields ?? []).map(shape), ...zonesForSector(s.id).map(zone => ({
    ...shape(zone), radius: Math.min(zone.radius ?? 10, 400)
  }))];
  const fixed = survey(legs, base), plan = survey(legs, proposed), broad = survey(legs, [...proposed, ...areas]);
  rows.push({
    sector: s.name, legs: legs.length, leg: median(legs.map(l => l.length)),
    base: fixed.percent, plan: plan.percent, withAreas: broad.percent,
    cruise: plan.longest / 195, tow: plan.longest / 80, route: plan.route
  });
  if (show && s.id === 'sector_helios_prime') {
    for (const l of legs.filter(l => l.a.name === 'sector_tethys_junction' && docks.includes(l.b))) {
      console.log('Helios from Tethys to', l.b.name, Math.round(l.length), 'WU, longest gap', Math.round(survey([l], proposed).longest), 'WU');
    }
  }
}
const columns = ['leg', 'base', 'plan', 'withAreas', 'cruise', 'tow'];
const present = fn => Object.fromEntries(columns.map(k => [k, +fn(k).toFixed(1)]));
if (show) console.table(rows.map(r => ({ sector: r.sector, ...present(k => r[k]) })));
console.log(rows.length, 'sectors,', rows.reduce((n, r) => n + r.legs, 0), 'legs. Sector medians', present(k => median(rows.map(r => r[k]))));
const worst = rows.reduce((a, b) => a.cruise > b.cruise ? a : b);
console.log('Longest gap with proposed pieces:', worst.sector, worst.route, worst.cruise.toFixed(1), 's at 195,', worst.tow.toFixed(1), 's at 80');
