// SHIFT-04 — an unconfirmed contact leaves its top corner open.
//
// At the 11 px roster size a 1.6 px dash fuses into a solid line, so "dashed" alone does not tell a
// ghost from a confirmed contact once the team colour is taken away. The ghost outlines now also
// leave the top corner open (apex of the triangle and the diamond, top-right corner of the square).
//
// This reads the exact markup the roster injects: hud.js picks `ghost_${iff}` or `iff_${iff}` and
// writes `glyphSvg(name, 11)`. The outline is read back out of that markup and measured.
import assert from 'node:assert/strict';
import test from 'node:test';
import { glyphSvg } from '../src/ui/glyphs.js';

// The roster draws at 11 px on a 24-unit grid; strokes are 1.6 units with round caps, so a gap
// between two open ends shows only its centre-line distance minus one stroke width.
const STROKE = 1.6;
const PX_PER_UNIT = 11 / 24;

/** Read the stroke path data and the dash flag out of glyphSvg's markup. */
function outline(name) {
  const svg = glyphSvg(name, 11);
  const paths = [...svg.matchAll(/<path [^>]*?d="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(paths.length, 1, `${name}: one outline stroke`);
  return { d: paths[0], dashed: /stroke-dasharray=/.test(svg) };
}

/** A tiny absolute/relative M L H V Z parser: enough for these outlines. */
function polyline(d) {
  const tokens = d.match(/[MLHVZmlhvz]|-?\d*\.?\d+/g);
  const pts = [];
  let x = 0; let y = 0; let cmd = null; let closed = false;
  for (let i = 0; i < tokens.length;) {
    if (/[A-Za-z]/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') { closed = true; if (pts.length) pts.push(pts[0]); continue; }
    }
    const rel = cmd === cmd.toLowerCase();
    const n = () => Number(tokens[i++]);
    switch (cmd.toUpperCase()) {
      case 'M': case 'L': { const a = n(); const b = n(); x = rel ? x + a : a; y = rel ? y + b : b; break; }
      case 'H': { const a = n(); x = rel ? x + a : a; break; }
      case 'V': { const a = n(); y = rel ? y + a : a; break; }
      default: throw new Error(`unsupported path command ${cmd}`);
    }
    pts.push([x, y]);
    if (cmd === 'M') cmd = rel ? 'l' : 'L';
  }
  return { pts, closed };
}

function distanceToOutline(point, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]; const [bx, by] = pts[i];
    const dx = bx - ax; const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((point[0] - ax) * dx + (point[1] - ay) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(point[0] - (ax + t * dx), point[1] - (ay + t * dy)));
  }
  return best;
}

// The corner each silhouette leaves open: the apex, and the square's top-right corner.
const TOP_CORNER = { hostile: [12, 4.5], friendly: [12, 4.5], neutral: [19, 5] };

for (const iff of ['hostile', 'friendly', 'neutral']) {
  test(`ghost_${iff}: the top corner is open and the gap shows at roster size`, () => {
    const solid = polyline(outline(`iff_${iff}`).d);
    const ghost = outline(`ghost_${iff}`);
    const open = polyline(ghost.d);
    const corner = TOP_CORNER[iff];

    assert.ok(solid.closed, `iff_${iff} is a closed outline`);
    assert.ok(distanceToOutline(corner, solid.pts) < 0.01, `iff_${iff} passes through its top corner`);

    assert.equal(open.closed, false, `ghost_${iff} is an open outline, not the solid shape dashed`);
    assert.ok(distanceToOutline(corner, open.pts) > 2, `ghost_${iff} leaves its top corner empty`);
    const [first, last] = [open.pts[0], open.pts[open.pts.length - 1]];
    const gapUnits = Math.hypot(first[0] - last[0], first[1] - last[1]) - STROKE;
    assert.ok(gapUnits * PX_PER_UNIT >= 1.5,
      `ghost_${iff}: the opening is ${(gapUnits * PX_PER_UNIT).toFixed(2)} px at 11 px, so it shows`);
    assert.equal(ghost.dashed, true, 'the dashed "unconfirmed" cue is kept alongside the gap');
  });
}

test('the ghost keeps the confirmed contact\'s silhouette: same bounding box, only the corner differs', () => {
  for (const iff of ['hostile', 'friendly', 'neutral']) {
    const box = (name) => {
      const xs = polyline(outline(name).d).pts.map((p) => p[0]);
      const ys = polyline(outline(name).d).pts.map((p) => p[1]);
      return { w: Math.max(...xs) - Math.min(...xs), bottom: Math.max(...ys) };
    };
    const solid = box(`iff_${iff}`); const ghost = box(`ghost_${iff}`);
    assert.equal(ghost.w, solid.w, `${iff}: same width`);
    assert.equal(ghost.bottom, solid.bottom, `${iff}: same base line`);
  }
});

test('the ally chevron has no top corner, so its ghost stays dash-only', () => {
  const solid = outline('iff_ally'); const ghost = outline('ghost_ally');
  assert.equal(ghost.d, solid.d);
  assert.equal(ghost.dashed, true);
  assert.equal(solid.dashed, false);
});
