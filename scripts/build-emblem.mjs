#!/usr/bin/env node
// The ORRERY emblem — the SpaceFace orrery mark (design/frontend/ORRERY.md §5): a compass rose under
// a sun, planets on their orbits, a rock on the outer one, and the Line run out to it.
//
//   node scripts/build-emblem.mjs           # write assets/ui/emblem/orrery-emblem.svg
//   node scripts/build-emblem.mjs --check   # exit 1 if the committed file is not what this draws
//
// Drawn with the instrument hand (src/ui/orrery/insignia.js) on a 100-unit face: every ring shares
// the centre, the graduations divide the circle, the rose is one point turned eight times. It
// replaces a generated engraving whose rings were not concentric with each other and whose planets
// were scribbled blobs. Bone ink on nothing: the loading ring shows it at half opacity.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { insignia } from '../src/ui/orrery/insignia.js';

const OUT = fileURLToPath(new URL('../assets/ui/emblem/orrery-emblem.svg', import.meta.url));
const W = { structure: 1.05, form: 0.62, hairline: 0.42 };
const p = insignia(50, 50);

// The rim, and its graduation: 72 cuts, every sixth long.
p.ring(49.2, W.structure);
p.ring(44, W.form);
p.ticks(46.6, 72, { every: 6, len: 1.7, majorLen: 3.4, weight: W.hairline, majorWeight: W.form });

// The sight lines out to the rim, and the bubble each one ends in.
p.repeat(4, (a) => { p.stroke(p.path([p.at(23.4, a), p.at(45.4, a)]), W.hairline); p.hollow(...p.at(46.8, a), 1.1, W.hairline); });

// Two orbits. The outer one is cut into dots — the far track an instrument engraves as a trace.
p.hollow(50, 50, 38.5, W.hairline, { 'stroke-dasharray': '0.9 2.7' });
p.ring(30, W.form);

// The inner dial: its own ring and graduation.
p.ring(22.6, W.form);
p.ticks(22.6, 48, { every: 12, len: 1.3, majorLen: 2.6, weight: W.hairline, majorWeight: W.hairline });

// The rose: four long points on the cardinals, half solid and half open, four short ones between.
p.repeat(4, (a) => p.point(a, 6.4, 20.2, 4, { waist: 9.8, weight: W.form }));
p.repeat(4, (a) => p.point(a, 6.4, 14.8, 2.9, { waist: 8.6, right: false, weight: W.form }), { rot: 45 });

// The sun: a disc, a core, and twenty-four rays, every sixth one long.
p.hollow(50, 50, 4.5, W.form); p.dot(50, 50, 1.5);
p.rays(24, 6, 9.9, { every: 6, far: 8.2, weight: W.form, minorWeight: W.hairline });

// An engraved sphere: a disc with its equator drawn across it.
const sphere = (deg, r, size) => {
  const [x, y] = p.at(r, deg);
  p.hollow(x, y, size, W.form); p.disc(x, y, size, size * 0.36, 0, W.hairline);
};
sphere(318, 30, 2.7);
sphere(222, 30, 2.2);

// A rock on the outer orbit: nine facets, no two alike, each a true straight cut. It sits clear of
// the rose's short point at 135 and of the sight line at 90.
const ROCK = 112, rockAt = p.at(38.5, ROCK), facets = [4.3, 3.3, 4.6, 3.5, 4.1, 3.1, 4.5, 3.4, 3.9];
const rock = facets.map((r, i) => p.on(rockAt[0], rockAt[1], r, i * 40 + 14));
p.line(rock, W.form, true);
p.stroke(p.path([rock[1], [rockAt[0] - 0.6, rockAt[1] + 0.4], rock[5]]) + p.path([[rockAt[0] - 0.6, rockAt[1] + 0.4], rock[7]]), W.hairline);

// The Line: run out from the sun to the rock's near facet — the game's own verb, on its own mark.
const toward = ROCK * Math.PI / 180, gap = facets[7] + 0.9;
p.stroke(p.path([p.at(5.2, ROCK), [rockAt[0] - Math.sin(toward) * gap, rockAt[1] + Math.cos(toward) * gap]]), W.form);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" stroke="#e8e2d4" stroke-linecap="butt" stroke-linejoin="miter" role="img" aria-label="SpaceFace orrery emblem">`
  + p.parts.map(({ tag, ...attrs }) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`.replace(' fill="currentColor"', '')).join('') + '</svg>\n';

if (process.argv.includes('--check')) {
  if (readFileSync(OUT, 'utf8') !== svg) { console.error(`emblem: ${OUT} is not what scripts/build-emblem.mjs draws — run it`); process.exitCode = 1; }
  else console.log('emblem: up to date');
} else { writeFileSync(OUT, svg); console.log(`emblem: wrote ${OUT} (${svg.length} bytes)`); }
