// The legacy refinery simplifier removed entire paint loops. Surviving orange
// triangles span the whole wall, so an overlay would leave orange spikes.
// Rebuild just the affected upper shells from their surviving collar seams.
const TAU = Math.PI * 2;
const CROWN = 'MOTION_REFINERY_CROWN_';
const radius = ({ x, z }, p) => Math.hypot(p[0] - x, p[2] - z);
const unit = v => v.map(x => x / Math.hypot(...v));

// The source nodes each carry their own uniform position decode transform.
// Work in assembly metres, leaving those transforms and all pivots in place.
function surface(node) {
  const mesh = node?.getMesh();
  const m = node?.getWorldMatrix();
  if (!mesh || node.getSkin() || mesh.listPrimitives().length !== 1 ||
      !(m[0] > 0 && m[0] === m[5] && m[0] === m[10]) ||
      [1, 2, 4, 6, 8, 9].some(i => m[i] !== 0)) return;
  const [part] = mesh.listPrimitives();
  const position = part.getAttribute('POSITION');
  const indices = part.getIndices()?.getArray();
  if (!indices || !position || part.getMode() !== 4 || part.listTargets().length ||
      part.listSemantics().some(s => !['POSITION', 'NORMAL', 'TANGENT', 'TEXCOORD_0'].includes(s))) return;
  const points = Array.from({ length: position.getCount() }, (_, i) =>
    position.getElement(i, []).map((x, j) => x * m[0] + m[12+j]));
  const faces = [];
  for (let i = 0; i < indices.length; i += 3) faces.push([indices[i], indices[i+1], indices[i+2]]);
  return { part, m, points, faces, removed: new Set(), vertices: [], triangles: [] };
}

// UV seams split indices even on a single paint loop. Join by position.
function bands({ points, faces }) {
  const adjacent = new Map();
  for (const face of faces) {
    const triangle = face.map(i => points[i]);
    if (!triangle.every(p => p[1] > 17)) continue; // leave the lower deck markings alone
    for (const p of triangle) {
      const key = p.join();
      if (!adjacent.has(key)) adjacent.set(key, []);
      adjacent.get(key).push(...triangle);
    }
  }
  const result = [];
  for (const start of adjacent.keys()) {
    const ring = [], todo = [start];
    while (todo.length) {
      const key = todo.pop(), neighbors = adjacent.get(key);
      if (!neighbors) continue;
      adjacent.delete(key);
      ring.push(key.split(',').map(Number));
      for (const p of neighbors) todo.push(p.join());
    }
    const mid = axis => {
      const values = ring.map(p => p[axis]);
      return (Math.min(...values) + Math.max(...values)) / 2;
    };
    const band = { x: mid(0), y: mid(1), z: mid(2) };
    const profile = row => ({
      y: row.reduce((sum, p) => sum + p[1], 0) / row.length,
      r: row.reduce((sum, p) => sum + radius(band, p), 0) / row.length,
    });
    band.lo = profile(ring.filter(p => p[1] < band.y));
    band.hi = profile(ring.filter(p => p[1] > band.y));
    result.push(band);
  }
  return result;
}

function rebuild(band, hero, steel, paint, far) {
  const { x, y, z, lo, hi } = band;
  const inside = p => radius(band, p) < lo.r + 0.5;
  const top = hero.points.filter(p => inside(p) && p[1] > y);
  const peak = Math.max(...top.map(p => p[1]));
  const domed = Math.hypot(x, z) > 20;
  const shoulder = domed
    ? Math.max(...top.filter(p => Math.abs(radius(band, p) - hi.r) < 0.01).map(p => p[1]))
    : peak;
  if (!(hi.y < shoulder && shoulder <= peak)) return false;

  const seam = [];
  for (const surface of [steel, paint]) {
    for (const face of surface.faces) {
      const t = face.map(i => surface.points[i]);
      if (!t.some(p => p[1] > y) || !t.every(inside)) continue;
      // A newer export with intact paint should pass straight through.
      if (surface === paint && !t.some(p => p[1] < lo.y - 1)) return false;
      surface.removed.add(face);
      // Take one endpoint per oriented bottom edge, including UV splits.
      if (t.filter(p => p[1] < y).length === 2) {
        const p = t.find((p, i) => p[1] < y && t[(i+1)%3][1] > y);
        seam.push({ p, a: Math.atan2(p[2]-z, p[0]-x) });
      }
    }
  }
  if (seam.length < 6 || seam.some(({ p }) =>
    Math.abs(radius(band, p) - lo.r) > 0.5 || p[1] >= lo.y - 1)) return false;

  const sides = far ? 8 : 12;
  const slope = (lo.r - hi.r) / (hi.y - lo.y);
  const ring = (height, r) => Array.from({ length: sides }, (_, i) => {
    const a = TAU * i / sides;
    return { a, p: [x + r*Math.cos(a), height, z + r*Math.sin(a)] };
  });
  // At distance carry the stripe to the shoulder of the dome. This saves
  // a complete ring of triangles on each side of the paint boundary.
  const bottom = ring(lo.y, lo.r);
  const upper = ring(far && domed ? shoulder : hi.y, hi.r);
  const rim = far && domed ? upper : ring(shoulder, hi.r - slope*(shoulder - hi.y));
  const add = (surface, p, normal, tangent, uv) => surface.vertices.push({
    POSITION: p.map((v, j) => (v - surface.m[12+j]) / surface.m[0]),
    NORMAL: unit(normal), TANGENT: [...unit(tangent), 1], TEXCOORD_0: uv,
  }) - 1;

  // Stitch rings of unequal valence in angular order. Duplicate the texture
  // seam once so the continuous four-metre panel grain never wraps backwards.
  function wall(surface, lower, higher) {
    const rows = [lower, higher].map(row => {
      const sorted = row.slice().sort((a, b) => a.a - b.a);
      const start = sorted.reduce((a, b) => Math.abs(a.a) < Math.abs(b.a) ? a : b);
      const cut = sorted.indexOf(start);
      return [...sorted.slice(cut), ...sorted.slice(0, cut+1).map(v => ({ ...v, a: v.a + TAU }))]
        .map(({ p, a }) => {
          const c = Math.cos(a), s = Math.sin(a);
          const index = add(surface, p, [c, slope, s], [-s, 0, c], [a*lo.r/4, -p[1]/4]);
          return { a, index };
        });
    });
    const [a, b] = rows;
    const midpoint = (row, i) => row[i+1] ? row[i].a + row[i+1].a : Infinity;
    let i = 0, j = 0;
    while (i+1 < a.length || j+1 < b.length) {
      surface.triangles.push(a[i].index, b[j].index,
        midpoint(a, i) < midpoint(b, j) ? a[++i].index : b[++j].index);
    }
  }
  wall(steel, seam, bottom);
  wall(paint, bottom, upper);
  if (rim !== upper) wall(steel, upper, rim);

  // One closed dished head replaces both overlapping interior lids and
  // the old dome. The flat stack ends remain tucked under their own caps.
  const cap = (p, n) => add(steel, p, n, [n[1], -n[0], 0], [p[0]/4, -p[2]/4]);
  if (!domed) {
    const lid = rim.map(({ p }) => cap(p, [0, 1, 0]));
    for (let i = 2; i < sides; i++) steel.triangles.push(lid[0], lid[i], lid[i-1]);
  } else {
    const edge = rim.map(({ p, a }) => cap(p, [Math.cos(a), 0.32, Math.sin(a)]));
    const arc = ring(shoulder + (peak - shoulder)*0.71, hi.r*0.71)
      .map(({ p, a }) => cap(p, [Math.cos(a)*(peak-shoulder), hi.r, Math.sin(a)*(peak-shoulder)]));
    const tip = cap([x, peak, z], [0, 1, 0]);
    for (let i = 0; i < sides; i++) {
      const j = (i+1) % sides;
      steel.triangles.push(edge[i], arc[i], edge[j], edge[j], arc[i], arc[j], arc[i], tip, arc[j]);
    }
  }
  return true;
}

function apply({ part, faces, removed, triangles, vertices }) {
  const kept = faces.filter(t => !removed.has(t)).flat();
  const used = [...new Set(kept)];
  const remap = new Map(used.map((id, i) => [id, i]));
  const indices = part.getIndices();
  part.setIndices(indices.clone().setArray(new (indices.getArray().constructor)([
    ...kept.map(id => remap.get(id)), ...triangles.map(id => used.length + id),
  ])));
  for (const semantic of part.listSemantics()) {
    const source = part.getAttribute(semantic);
    // The repaired moving stripes can extend past their collapsed bounds.
    // Let the compiler quantize their new extent instead of clipping to it.
    const Type = semantic === 'POSITION' ? Float32Array : source.getArray().constructor;
    const out = source.clone().setArray(new Type((used.length + vertices.length) * source.getElementSize()));
    if (semantic === 'POSITION') out.setNormalized(false);
    used.forEach((id, i) => out.setElement(i, source.getElement(id, [])));
    vertices.forEach((v, i) => out.setElement(used.length + i, v[semantic]));
    part.setAttribute(semantic, out);
  }
}

export function restoreRefineryBands(document, assetId) {
  if (assetId !== 'SF_PLACE_STATION_REFINERY') return 0;
  const nodes = document.getRoot().listNodes();
  const pending = [];
  let count = 0;
  for (const prefix of ['', CROWN]) {
    const read = (tier, material) => surface(nodes.find(n => n.getName() === 'LOD' + tier + '_' + prefix + material));
    const warning = read(0, 'Warning');
    if (!warning) return 0;
    const source = bands(warning);
    if (source.length !== (prefix ? 4 : 9)) return 0;
    for (const tier of [1, 2]) {
      const paint = read(tier, 'Warning');
      if (!paint) return 0;
      pending.push(paint);
      for (const material of prefix ? ['Hull'] : ['Hull', 'Hull_graphite']) {
        const hero = read(0, material), steel = read(tier, material);
        if (!hero || !steel) return 0;
        pending.push(steel);
        for (const band of source) {
          const center = Math.hypot(band.x, band.z) < 1;
          if (center !== (material === 'Hull_graphite')) continue;
          if (!rebuild(band, hero, steel, paint, tier === 2)) return 0;
          count++;
        }
      }
    }
  }
  // Fail closed on shared instances. Never write into LOD0 or a second role.
  for (const { part } of pending) {
    if (nodes.filter(n => n.getMesh()?.listPrimitives().includes(part)).length !== 1) return 0;
  }
  for (const surface of pending) apply(surface);
  return count;
}
