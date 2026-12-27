// Two sides of the same service cut. X follows the haul road. The last two
// columns follow the north and south skins at flight height, in fitted units.
// The outcrop at the entrance is high and narrow. The exit drops into rubble.
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { BufferGeometry, Float32BufferAttribute, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const SURVEYS = [
  // x, foot, crest, north lip, south lip
  [-117, 17, 58, 44,  -9], [-107,  9, 68, 49,  3],
  [ -94,  1, 72, 57,  13], [ -85, -6, 77, 62, 21],
  [ -79,-24, 74, 62,  32], [ -73,-39, 80, 61, 40],
  [ -57,-59, 70, 68,  64], [ -46,-65, 67, 73, 69],
  [ -38,-69, 72, 76,  82], [ -28,-70, 77, 79, 85],
  [ -14,-79, 81, 81,  87], [  -4,-87.02,87.02,85,87.79],
  [   9,-82, 84, 86,  86], [  20,-77, 86, 87.79,84],
  [  37,-76, 79, 86,  81], [  48,-73, 80, 85, 76],
  [  59,-66, 67, 76,  72], [  73,-64, 54, 60, 68],
  [  84,-61, 57, 53,  66], [  98,-59, 62, 52, 60],
  [ 107,-50, 64, 50,  50], [ 115,-31, 53, 47, 37],
];

const RAW = 0, RIFT = 1, CUT = 2, ORE = 3, SCRAPE = 4;
const PAINT = [
  RAW, RAW, RAW, ORE, RAW, RAW, CUT, RAW, CUT, ORE, RIFT, RAW, CUT,
  CUT, CUT, RAW, RAW, RAW, ORE, RAW, RAW, RAW, RAW, RAW, RAW, RAW, ORE,
  RAW, RAW, RAW, RAW, RAW,
];

function section(index, south) {
  const [x, foot, peak, northZ, southZ] = SURVEYS[index];
  // A detached slab carried the south lip down toward the entrance.
  const top = peak - (south && x > 0 && x < 59 ? (x === 9 ? 14 : 30)
    : x < -85 ? 12 : !south && x >= -46 && x <= -14 ? 14 : 0);
  const bottom = foot + (x === -4 ? 0 : 5 * Math.sin(index * 3.7));
  const front = south ? southZ : northZ, back = south ? -northZ : -southZ;
  const w = front - back, h = top - bottom;
  const points = [];
  // Joint lines wander through the crust, then run straight through the
  // machine cut. Keep the crown outside the reserved winch footprint.
  const phase = south ? 1.69 : -.7;
  const fold = Math.sin(x * .046 + phase);
  const grain = Math.sin(index * 13.99 + phase);
  const seat = south ? x >= -46 && x <= 9 : x >= -4 && x <= 48;
  const bench = seat ? ((south ? 38 : 41) - bottom) / h
    : .68 + (south ? -.065 : .065) * fold;
  const seam = seat ? (-9 - bottom + 2 * fold) / h
    : .426 + .042 * fold + (south ? -.036 : .03) * grain;
  const wall = seat ? (south ? 86 : 85) : front - 1.4;
  const step = south ? .13 + .12 * (1 - fold) : .13 + .055 * (1 + fold);
  function add(y, z, drift = 0) {
    points.push([x + drift, bottom + y * h, front - z * w]);
  }
  add(0, .47 + .07 * grain);
  add(.04, .25 - .095 * fold, grain);
  add(.12, .16 + .075 * grain, fold * 3);
  add(.20 + grain * .03, .08, 2 * fold);
  add(.24 + grain * .03, .064, 2 * fold);
  add(.28, .04 + grain * .034, grain);
  add(.302, .07 + grain * .018, grain);
  add(.315, .025);
  add(seam - .045, .009);
  add(seam, 0);
  add(seam + .037 + .01 * grain, .003);
  add(seam + .046, .018);
  add(seam + .062, (front - wall) / w);
  add(bench, (front - wall) / w);
  add(bench + .007, (front - wall + 2.2) / w);
  add(bench + .013, step);
  add(bench + .043, step + .01);
  add(bench + .055, step + .056);
  add(.87 + grain * .023, step + .05, grain);
  add(.902 + grain * .031, step + .077, grain);
  add(.951, step + .088, grain * 2);
  add(.954 - .04 * grain, .49 + .038 * fold, -2 * grain);
  add(1, .585 + .036 * grain, -2 * fold);
  add(.898 + .083 * grain, .73, -grain);
  add(.805 + .09 * fold, .86 + .041 * grain, grain * 2);
  add(.659 + .065 * grain, .964, fold);
  add(.56 + .055 * fold, .987, fold * 2);
  add(.516 + .055 * fold, 1, fold * 2);
  add(.42, .93 + .05 * grain, grain);
  add(.30 + .054 * fold, .875 + .055 * grain, grain * 2);
  add(.14 + .045 * fold, .791, -grain);
  add(.065, .64 + .032 * fold, -grain * 2);
  // Crust shears in long flakes. Keep the machine plane plumb.
  for (let j = 0; j < points.length; j++) {
    const p = points[j];
    const r = Math.sin(1.3 * index + phase + 5.28 * j);
    if (j === 12 || j === 13) continue;
    p[0] += (2.75 * Math.sin(p[1] * .083 + phase) + r * 1.2) * Math.min(1,(117 - Math.abs(x))/12);
    if (j >= 18 && j <= 24 && j !== 22) p[1] -= (1+r) * 3;
    if (j >= 17 && j < 22) p[2] += r * 2;
  }
  return points;
}

// Drill holes left by the last blast. The south side broke free inward
// along the seam, biting much further into the ledge than the north.
function split(a, b, t, depth, drilled) {
  return a.map(([x,y,z], j) => {
    const p = b[j];
    const weight = drilled
      ? (j === 12 || j === 13 ? 1 : j === 14 || j === 11 ? .21 : 0)
      : j < 5 ? j * .09 : j < 21 ? .74 + .26 * Math.sin(j * .77)
        : j < 25 ? (25-j) * .18 : 0;
    const f = drilled ? t : t + .17 * Math.sin(j * .62 + x*.42);
    return [
      x + (p[0] - x) * f,
      y + (p[1] - y) * f - depth * weight * (j > 14 ? .65 : .04),
      z + (p[2] - z) * f - depth * weight * (j > 19 ? .22 : 1),
    ];
  });
}

function buildShoulder(south) {
  const out = [[], [], [], [], []];
  const rows = SURVEYS.map((_, i) => section(i, south));
  const count = PAINT.length;
  function join(a, b, fault = false, drilled = false) {
    for (let j = 0; j < count; j++) {
      if (drilled && j >= 11 && j <= 13) continue;
      const k = (j + 1) % count;
      const paint = fault && j >= 7 && j <= 17 ? RAW : PAINT[j];
      out[paint].push(a[j], b[j], b[k], a[j], b[k], a[k]);
    }
  }
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i], b = rows[i+1];
    if ((south ? [3,6,13,18] : [2,5,9,16,19]).includes(i)) {
      const depth = south ? 12 : 8;
      const left = split(a,b,.35,0,false), core = split(a,b,.48,depth,false), right = split(a,b,.62,1,false);
      join(a,left); join(left,core,true); join(core,right,true); join(right,b);
    } else if (south ? i === 12 || i === 14 : i === 6 || i === 7) {
      // Only subdivide the bored face. Fan the two narrow shoulder
      // bevels into the original ledge. The shallow outer trials barely
      // scratched the shale, the pair inside them cut to depth.
      join(a,b,false,true);
      const panel = [a];
      const finishes = [CUT];
      for (let n = 0; n < 2; n++) {
        const t = .23 + .47*n;
        const deep = n === (i === (south ? 12 : 6) ? 1 : 0);
        const shade = deep ? RIFT : SCRAPE;
        panel.push(split(a,b,t-.079,0,true), split(a,b,t,deep ? 1.55 : .45,true), split(a,b,t+.079,0,true));
        finishes.push(shade,shade,CUT);
      }
      panel.push(b);
      for (let j = 0; j < panel.length-1; j++) {
        const p = panel[j], q = panel[j+1], edge = j < 3 ? a : b;
        out[finishes[j]].push(p[12],q[12],q[13],p[12],q[13],p[13]);
        out[RAW].push(edge[11],q[12],p[12],p[13],q[13],edge[14]);
      }
      out[RAW].push(a[11],b[11],panel[3][12],panel[3][13],b[14],a[14]);
    } else join(a,b);
  }
  const lip = [-120,37,south ? -28 : 28];
  const heel = [120,10,5];
  for (let j = 0; j < count; j++) {
    const k = (j + 1) % count;
    out[RAW].push(lip,rows[0][j],rows[0][k],heel,rows.at(-1)[k],rows.at(-1)[j]);
  }
  return out;
}

// Sample the actual blind corners and ledges. Bias toward the centre of
// the triangle so a vertex on a hard crease sees its own side of the crack.
const rays = Array.from({length: 24}, (_, i) => {
  const a = i * 2.3999632297, r = Math.sqrt((i + .5) / 24);
  return [Math.cos(a)*r, Math.sin(a)*r, Math.sqrt(1-r*r)];
});

function cavitySampler(positions) {
  const surface = new BufferGeometry();
  surface.setAttribute('position', new Float32BufferAttribute(positions,3));
  const tree = new MeshBVH(surface);
  const u = new Vector3(), v = new Vector3(), ray = new Ray();
  return (p, center, n) => {
    if (Math.abs(n.y) < .9) u.set(0,1,0); else u.set(1,0,0);
    u.cross(n).normalize();
    v.crossVectors(n,u);
    ray.origin.copy(p).lerp(center, .1).addScaledVector(n,.09);
    let shade = 0;
    for (const [x,y,z] of rays) {
      ray.direction.copy(u).multiplyScalar(x).addScaledVector(v,y).addScaledVector(n,z);
      const hit = tree.raycastFirst(ray, DoubleSide, .05, 23);
      if (hit) shade += 1 - hit.distance/23;
    }
    return Math.min(1,shade / (rays.length * .84));
  };
}

// Linear light and the four channels of the shared geological finish.
// The saw leaves a cleaner, pale bench over an iron-rich seam. The cold
// side has a blue slate rind and less oxide in the vein.
function stone(p, paint, shade, south) {
  const {x,y,z} = p;
  const step = .5 + .5 * Math.sin(x*.16 + y*.035 + z*.17);
  const grain = .5 + .5 * Math.sin(.17*x + y*.77 - z*.12 + step*2.3);
  const bed = Math.sin(.041*x + .165*y - .095*z + .57*step);
  const ore = paint === ORE ? .76 + .22*grain : Math.max(0, bed - .76) * 2.3;
  const cut = paint === CUT;
  const base = cut ? .86 : .46 + .22 * grain + .12 * bed;
  const light = (paint === RIFT ? .51 : paint === SCRAPE ? .87 : 1) * (1 - .81 * shade);
  const color = south
    ? [.65*base + .34*ore, .92*base + .11*ore, 1.08*base - .13*ore]
    : [base + .37*ore, base*.91 - .16*ore, base*.79 - .28*ore];
  return [...color.map(c => light * c), 1 - .76*shade,
    (cut ? .78 : .96) - .28*ore, .018 + .48*ore, cut ? .52 : .78 + .18*grain];
}

// Int16 XYZ at 1/256 wu, signed normals and UVs. The colour and
// geological response fit seven normalized bytes. Every chip has its
// own normal and AO, so an index would repeat almost the entire stream.
function bake(south) {
  const pieces = buildShoulder(south);
  const points = pieces.flat().map(([x,y,z]) => new Vector3(x,y,south ? -z : z).multiplyScalar(256).round().multiplyScalar(1/256));
  const sample = cavitySampler(points.flatMap(p => p.toArray()));
  const rows = [], paintData = [];
  const n = new Vector3(), edge = new Vector3(), center = new Vector3();
  const norm = f => Math.round(Math.max(-1, Math.min(1, f)) * 32767);
  let first = 0, radius = 0;
  const envelope = new Vector3();
  for (const [paint, tris] of pieces.entries()) {
    for (let j=0; j<tris.length; j+=3) {
      const a = points[first+j], b = points[first+j+(south?2:1)], c = points[first+j+(south?1:2)];
      n.subVectors(b,a).cross(edge.subVectors(c,a)).normalize();
      if (!n.lengthSq()) throw new Error('Collapsed facet ' + first + ':' + j);
      center.copy(a).add(b).add(c).divideScalar(3);
      const side = Math.abs(n.x)>Math.abs(n.y) && Math.abs(n.x)>Math.abs(n.z);
      const top = !side && Math.abs(n.y)>Math.abs(n.z);
      const u = side ? 'z' : 'x', v = top ? 'z' : 'y';
      // Slide every chart by a whole number of repeats to fit signed UVs.
      const ou = Math.round(center[u]/64*1.65)/1.65, ov = Math.round(center[v]/64*1.65)/1.65;
      for (const p of [a,b,c]) {
        const response = stone(p,paint,sample(p,center,n),south);
        const xyz = p.toArray().map(x => Math.round(x*256));
        rows.push(...xyz, ...[...n.toArray(), p[u]/64-ou, p[v]/64-ov].map(norm));
        paintData.push(...response.map(v => Math.round(Math.max(0,Math.min(1,v))*255)));
        envelope.max(new Vector3(...xyz.map(Math.abs)));
        radius = Math.max(radius, p.length());
      }
    }
    first += tris.length;
  }
  console.log(south?'south':'north', points.length, 'vertices', points.length/3, 'triangles');
  const header = [points.length, ...envelope.toArray(), Math.ceil(radius * 256)];
  return Buffer.concat([Buffer.from(new Int16Array([...header,...rows]).buffer),Buffer.from(paintData)]);
}

const target = new URL('../../assets/background/ninth-mouth-stone.bin',import.meta.url);
const packed = gzipSync(Buffer.concat([Buffer.from('SF09'),bake(false),bake(true)]),{level:9});
writeFileSync(target,packed);
console.log(packed.length,'bytes');
