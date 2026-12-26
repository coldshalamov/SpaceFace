// node tools/art/bake-rescue-boulder.mjs
import { writeFileSync } from 'node:fs';
import { Box3, Vector3 } from 'three';

// Split the first throwable along two intersecting beds. The cut walls are
// graphite-dark, with pale feldspar in the shallow chips. The same seam goes
// all the way round the stone and stays put as the player swings it.
const v = (x, y, z) => new Vector3(x, y, z);
const up = v(0, 1, 0), right = v(1, 0, 0);


function clip(rock, normal, depth, layer) {
  const out = [], cap = [];
  for (const face of rock) {
    const points = [];
    let a = face.loop[face.loop.length - 1], da = a.dot(normal) - depth;
    for (const b of face.loop) {
      const db = b.dot(normal) - depth;
      if ((da > 0) !== (db > 0)) {
        const p = a.clone().lerp(b, da / (da - db));
        points.push(p);
        if (da > 0) cap.push(p);
      }
      if (db <= 0) points.push(b);
      a = b;
      da = db;
    }
    if (points.length >= 3) out.push({ ...face, loop: points });
  }
  if (cap.length >= 3) {
    const x = normal.clone().cross(Math.abs(normal.y) > .93 ? right : up).normalize();
    const y = normal.clone().cross(x);
    const c = cap.reduce((s, p) => s.add(p), new Vector3()).divideScalar(cap.length);
    const cx = c.dot(x), cy = c.dot(y);
    const angle = p => Math.atan2(p.dot(y) - cy, p.dot(x) - cx);
    cap.sort((a, b) => angle(a) - angle(b));
    out.push({ loop: cap, normal, layer });
  }
  return out;
}

function split(rock, normal, depth) {
  return [clip(rock, normal, depth, 1), clip(rock, normal.clone().negate(), -depth, 1)];
}

function fracture(level) {
  let seed = 7566;
  const roll = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let rock = [];
  for (const n of [v(1,0,0), v(-1,0,0), v(0,1,0), v(0,-1,0), v(0,0,1), v(0,0,-1)]) {
    const x = n.clone().cross(n.y ? right : up);
    const y = n.clone().cross(x);
    const loop = [[1,1], [-1,1], [-1,-1], [1,-1]].map(([a,b]) =>
      n.clone().addScaledVector(x,a).addScaledVector(y,b));
    rock.push({ loop, normal:n, layer:0 });
  }
  const sides = level === 2 ? 34 : level === 1 ? 65 : 126;
  for (let i = 0; i < sides; i++) {
    const t = (i + .43) * 2.39996;
    const z = ((i * 53 + 7) % 127) / 63 - 1, r = Math.sqrt(1 - z * z);
    const n = v(Math.cos(t) * r, z, Math.sin(t) * r);
    rock = clip(rock, n, .788 + roll() * .21, i % 4 === 3 ? 2 : 0);
  }
  // The quarry face broke obliquely across a tabular inclusion.
  rock = clip(rock, v(-.62,-.71,.33).normalize(), .614, 2);
  rock = clip(rock, v(.44,.845,-.25).normalize(), .615, 1);
  seed = 6659;
  const bed = v(.41,.86,.34).normalize();
  let cells = split(rock, bed, -.18);
  cells.push(...split(cells.shift(), v(.52,.83,.19).normalize(), -.44));
  cells.push(...split(cells.shift(), v(.36,.79,.49).normalize(), .27));
  // From large split slabs to the much smaller chips at the crushed end.
  const count = level === 2 ? 5 : level === 1 ? 15 : 40;
  while (cells.length < count) {
    const cell = cells.shift();
    const n = v(roll() - .5, roll() * .6 - .3, roll() - .5).normalize();
    const a = cell.flatMap(face => face.loop);
    const c = a.reduce((s, p) => s.add(p), new Vector3()).divideScalar(a.length);
    cells.push(...split(cell, n, c.dot(n)));
  }
  const stages = [[], [], []];
  for (const cell of cells) {
    const hull = bounds(cell), center = hull.getCenter(new Vector3());
    const crush = .917 + roll() * .079;
    const reach = .898 + roll() * .184;
    const slip = v(roll() - .5, roll() - .5, roll() - .5).multiplyScalar(.09);
    for (const { loop, normal, layer } of cell) {
      const face = loop.map(p => p.clone().lerp(center, 1 - crush).multiplyScalar(reach).add(slip));
      stages[layer === 0 && reach < .976 ? 1 : layer].push({ face, normal });
    }
  }
  // Recess a solid dark core behind the cuts. The clearance between slabs
  // exposes shaded rock, never pinholes through to the stars.
  for (const side of rock) stages[1].push({ face: side.loop.map(p => p.clone().multiplyScalar(.782)), normal: side.normal });
  const fit = bounds(cells.flat());
  const size = fit.getSize(new Vector3()), center = fit.getCenter(new Vector3());
  for (const surfaces of stages) for (const {face} of surfaces) {
    for (const p of face) {
      p.sub(center).divide(size).multiplyScalar(.921);
      p.z += .24 * p.y;
      p.y = .88 * p.y + .19 * p.x;
      p.x -= .27 * p.z;
    }
  }
  return stages;
}

function bounds(faces) {
  const box = new Box3();
  for (const {loop} of faces) for (const p of loop) box.expandByPoint(p);
  return box;
}

// Emit face loops instead of triangle soup. Vertices shared by faces have
// identical quantisation. Capture the normal after the final shear.
function bakeLayer(layer) {
  const bytes = [], edge = new Vector3(), n = new Vector3();
  let count = 0, elements = 0;
  for (const {face} of layer) {
    const points = [];
    for (const p of face) {
      const q = p.clone().multiplyScalar(32767).round();
      if (!points.some(other => other.equals(q))) points.push(q);
    }
    if (points.length < 3) continue;
    n.set(0,0,0);
    for (let i = 0; i < points.length; i++) {
      n.add(edge.crossVectors(points[i], points[(i + 1) % points.length]));
    }
    if (n.lengthSq() === 0) continue;
    n.normalize().multiplyScalar(127).round();
    bytes.push(points.length, n.x, n.y, n.z);
    for (const p of points) {
      for (const value of p.toArray()) {
        if (Math.abs(value) > 32767) throw new Error('Clipped rescue boulder vertex');
        bytes.push(value & 255, value >> 8);
      }
    }
    count += points.length;
    elements += 3 * (points.length - 2);
  }
  return [count, elements, Buffer.from(bytes).toString('base64')];
}

const layers = [0, 1, 2].flatMap(lod => fracture(lod).map(bakeLayer));
const source = '// Generated by tools/art/bake-rescue-boulder.mjs. Three rock layers per LOD.\n'
  + 'export const BEDROCK = [\n' + layers.map(row => '  ' + JSON.stringify(row) + ',').join('\n') + '\n];\n';
writeFileSync(new URL('../../src/render/rescueBoulderMesh.generated.js', import.meta.url), source);
console.log('Rescue boulder', source.length, 'bytes, triangles by layer', layers.map(row => row[1] / 3));
