// node --max-old-space-size=1024 tools/art/bake-ceres-cut.mjs
// Ceres shaft six. The surface chutes were salvaged. The cast cable house and
// a loaded section beyond the saw cut are too heavy to recover.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { BufferGeometry, Float32BufferAttribute, Ray, DoubleSide, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mulberry32 } from '../../src/core/rng.js';

const castings = {};
const dir = mkdtempSync(join(tmpdir(), 'ceres-cut-'));
const file = join(dir, 'skids.glb');
try {
  const pattern = fileURLToPath(new URL('./ceres-cut.sculta', import.meta.url));
  execFileSync(process.env.SCULTA || 'sculta', ['eval', '--scene', '--strict', '--out', file, pattern]);
  const src = await new NodeIO().read(file);
  for (const part of src.getRoot().listMeshes()) {
    const primitive = part.listPrimitives()[0];
    castings[part.getName()] = {
      vertices: primitive.getAttribute('POSITION').getArray(), indices: primitive.getIndices().getArray(),
    };
  }
} finally {
  rmSync(file, { force: true });
  rmdirSync(dir);
}

const TAU = Math.PI * 2;
const rand = mulberry32(61179), spread = width => (rand() - .5) * width;
const iron = [55, 62, 66], shadow = [26, 28, 33], alloy = [95, 99, 97], lip = [124, 115, 92];
const ochre = [125, 81, 37], oxide = [93, 48, 29], white = [158, 145, 112];
const amber = [237, 135, 49, true], arc = [131, 204, 220, true], red = [190, 58, 18, true];
const rock = [65, 63, 63], ore = [108, 81, 57], basalt = [35, 39, 46];
const tint = (col, k) => col.map(x => x * k);
const faces = [];
const V = (x, y, z) => new Vector3(x, y, z);
const pivot = V(0, 1, 0);
function tri(a, b, c, paint) {
  const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  faces.push({ points: [a, b, c], n, paint });
}
function quad(a, b, c, d, paint) {
  tri(a, b, c, paint);
  tri(a, c, d, paint);
}
function fit(name, s, y, t, yaw, scale, col) {
  const { vertices, indices } = castings[name];
  const pts = Array.from({ length: vertices.length / 3 }, (_, i) => {
    const p = V().fromArray(vertices, i * 3).multiplyScalar(scale);
    return p.applyAxisAngle(pivot, yaw).add(V(s, y, t));
  });
  for (let i = 0; i < indices.length; i += 3) tri(pts[indices[i]], pts[indices[i+1]], pts[indices[i+2]], col);
}
function bar(a, b, width, depth, col, cap = true) {
  const d = b.clone().sub(a).normalize();
  const w = d.clone().cross(Math.abs(d.y) < .999 ? pivot : V(0, 0, 1)).normalize();
  const u = w.clone().cross(d).multiplyScalar(depth * .5);
  w.multiplyScalar(width * .5);
  const edge = v => [v.clone().add(w).add(u), v.clone().sub(w).add(u), v.clone().sub(w).sub(u), v.clone().add(w).sub(u)];
  const A = edge(a), B = edge(b);
  for (let i = 0; i < 4; ++i) quad(A[i], B[i], B[(i+1)%4], A[(i+1)%4], col);
  if (!cap) return;
  quad(...A, col);
  quad(B[0], B[3], B[2], B[1], col);
}
const box = (s, y, t, l, h, w, col) => bar(V(s-l*.5,y,t), V(s+l*.5,y,t), w, h, col);

// Each worked face has a broken crown, a light seam, an undercut and a dark foot.
// Two neighbouring pieces share the seam elevation but fracture at different angles.
function bench(s, y, t, rx, rz, h, paint, count = 9) {
  const az = spread(.73), tip = spread(.42);
  const ring = (k, z, dy) => Array.from({ length: count }, (_, i) => {
    const theta = (i + spread(.27)) * TAU / count;
    const r = k * (1 + spread(.22));
    const p = V(rx * r * Math.cos(theta), 0, rz * r * Math.sin(theta));
    p.y = p.x * tip * .24 - p.z * .13 + dy + h * spread(.11);
    p.z += z;
    return p.applyAxisAngle(pivot, az).add(V(s,y,t));
  });
  const top = V(s - rx*.28, y+h*(.07+.06*Math.cos(s)), t);
  const crown = ring(.71, 0, 0), seam = ring(.98, 0, -h*.31);
  // The inside edge was drilled in a line. Clip the two inner rings at
  // different setbacks, leaving teeth, stepped benches and an ore ledge.
  const sign = Math.sign(t);
  const lipLine = t - sign * rz * (.56 + .22*Math.sin(s));
  const clip = (v, setback) => {
    const offset = (v.z-lipLine)*sign + (v.x-s)*.16 + setback;
    if (offset < 0) v.z -= sign * offset;
  };
  for (let i=0; i<count; ++i) {
    const v = crown[i];
    clip(v, -2 + Math.sin(i + s)*3);
    clip(seam[i], 6 + Math.cos(i + s)*2);
    v.y += .14 * h * Math.sin((s + v.x)*.051);
  }
  const lower = seam.map(p => p.clone().add(V(spread(3), -h*(.033+rand()*.043), spread(2))));
  const foot = ring(.76, sign*rz*.24, -h);
  for (let i = 0; i < count; ++i) {
    const j = (i+1)%count, stone = tint(paint, .81+rand()*.28);
    tri(top, crown[j], crown[i], stone);
    quad(crown[i], crown[j], seam[j], seam[i], stone);
    quad(seam[i], seam[j], lower[j], lower[i], rand() < .73 ? ore : basalt);
    quad(lower[i], lower[j], foot[j], foot[i], tint(stone, .55));
    tri(foot[i], foot[j], V(s,y-h,t), basalt);
  }
}
function spall(s, y, t, size) {
  const n = 4 + Math.floor(rand()*3);
  const r = size * (.27 + rand()*.59);
  const a = spread(1.1);
  const ring = Array.from({length:n}, (_,i) => {
    const u = (i+spread(.32))*TAU/n;
    return V(Math.cos(u)*size, spread(size*.53), Math.sin(u)*r).applyAxisAngle(pivot,a).add(V(s,y,t));
  });
  const hi = V(s-size*.38,y+size*.33,t), lo = V(s+size*.32,y-size*.63,t+r*.21);
  for (let i=0; i<n; ++i) {
    const j = (i+1)%n;
    tri(hi, ring[j], ring[i], rand()<.11 ? ore : rock);
    tri(lo, ring[i], ring[j], basalt);
  }
}

// The mine ran into a brittle sulphide layer. Both walls are low on the screen-value scale;
// the widest gap straddles the route from the Helios gate to Ceres Refinery.
for (const row of [
  [315,-392,-200,151,67,92,basalt], [174,-312,-164,134,52,93,rock],
  [-10,-286,-193,112,74,86,rock], [-151,-299,-194,97,61,87,rock],
  [-250,-336,-239,90,39,49,basalt], [-429,-420,-188,76,55,47,rock],
  [-612,-513,-208,78,44,60,basalt], [-712,-472,-200,42,24,44,rock],
  [390,-422,297,171,59,83,basalt], [276,-315,252,125,53,70,rock],
  [115,-273,286,124,80,113,rock], [19,-306,247,96,51,83,rock],
  [-160,-408,339,113,63,77,rock], [-309,-377,315,145,85,128,rock],
  [-415,-368,281,91,60,72,rock], [-610,-320,255,161,95,73,rock],
  [-824,-403,215,114,46,76,basalt],
]) bench(...row);
for (const t of [-176,262]) {
  // Thin offcuts next to the teeth, larger ones settling on the apron far below.
  for (let i=0; i<83; ++i) {
    const s = -245 + spread(1230), size = 2.8 + 25 * rand() ** 3;
    spall(s, -350 + spread(166) - size * 3, t + spread(136) - Math.sign(t)*43, size);
  }
  for (let i=0; i<14; ++i) {
    const s = spread(260), size = 1.7 + 4 * rand();
    spall(s, -278 + spread(65), t + spread(37) - Math.sign(t)*64, size);
  }
}

const lastRock = faces.length;

// Return side, viewed in plan. The cable has lost tension between the last
// two rollers. The stranded cars cut long pockets out of the service light.
function cable(start, end, sag, width, paint) {
  let a = start;
  for (let i=1; i<=8; ++i) {
    const v = i/8, b = start.clone().lerp(end, v);
    b.y -= sag * 4*v*(1-v);
    bar(a,b,width,width,paint,false);
    a = b;
  }
}
function spool(s, y, t, r) {
  const point = (k,a,h) => V(s+k*r*Math.cos(a), y+h, t+k*r*Math.sin(a));
  for (let i=0; i<14; ++i) {
    const a=i*TAU/14, b=(i+1)*TAU/14, col=i%7===0 ? white : iron;
    const band = (k,l,h,g,c) => quad(point(k,a,h),point(k,b,h),point(l,b,g),point(l,a,g),c);
    band(.85,.98,5,5,col);
    band(.98,.98,5,2,ochre);
    band(.89,.89,2,-7,shadow);
    band(.24,.24,7,0,oxide);
    band(.24,.89,0,0,shadow);
    band(.22,.25,7.1,7.1,lip);
    tri(point(0,0,7.4),point(.12,b,7.4),point(.12,a,7.4),iron);
    tri(point(0,0,7),point(.24,b,7),point(.24,a,7),alloy);
    if (i%2===0) {
      // Crossbars terminate inside both hubs. Leave the buried ends open.
      bar(point(.15,a,3),point(.91,a,3),r*.12,5.2,i%4===0 ? white : alloy,false);
      band(.35,.39,4.2,4.2,ochre);
      band(.79,.815,5.1,5.1,lip);
    }
    if (i===2 || i===9) band(.87,.96,5.2,5.2,amber);
    if (i===4 || i===11) band(.27,.32,6.2,6.2,white);
  }
}
// Recessed work lights illuminate only the equipment within reach.
const lamps = [];
function beacon(s,y,t,l,w,paint,size) {
  box(s,y,t,l,1.6,w,paint);
  lamps.push([V(s,y+3,t), paint.map(v => v*.58), size]);
}
function pier(s,y,t,signal) {
  box(s-8,y-18,t,56,36,26,iron);
  fit('shoe',s,y,t,0,.09,ochre);
  box(s-21,y+3,t,6,4,25,white);
  beacon(s-21,y+5.8,t,3,9,signal,22);
  for (const sign of [-1,1]) bar(V(s+17,y+2,t+sign*7),V(s+8,y+2,t+sign*11),2.2,2,lip);
  for (let j=0;j<4;j++) box(s-7+j*4,y+2.5,t-10,2.1,1.2,5,shadow);
}
pier(176,-271,-139,arc);
pier(-120,-257,-158,red);
cable(V(-113,-256,-148), V(184,-270,-137),57,2.8,alloy);
cable(V(-113,-256,-140), V(184,-270,-129),69,1.8,iron);
for (const [s,y,t] of [[-64,-285,-146],[111,-309,-139]]) {
  box(s,y-9,t,35,10,16,shadow);
  box(s,y-3,t,29,6,13,oxide);
  for (const d of [-11,-4,4,11]) box(s+d,y,t,1.8,1.6,14,d===-11 ? lip : iron);
  beacon(s+11,y+1,t-5,4.5,2.5,amber,24);
}
fit('truss',-60,-250,-126,-.29,.108,iron);
box(-132,-254,-136,43,12,53,iron);
spool(-118,-243,-141,19);
// Dismantled return rail, still drawing power through a flexible hose.
beacon(-95,-244,-127,7,3,arc,37);
beacon(-84,-245,-124,4,3,arc,27);
cable(V(-111,-248,-117), V(-44,-250,-118), 22, 1.6, oxide);
fit('cap',-137,-245,-121,-.32,.066,ochre);
for(const d of [-1,1]) {
  bar(V(-95,-247,-138+d*6),V(4,-247,-109+d*6),1.6,1.4,d<0?lip:white);
  bar(V(6,-250,-105+d*8),V(19,-267,-103+d*8),1.6,2.5,oxide);
}
// Opposite face. The orange cutter is a separate generation of hardware,
// socketed to a stepped wall. One life rail stops at the broken web.
pier(83,-244,239,amber);
fit('truss',116,-239,196,.93,.093,ochre);
fit('truss',12,-265,228,-.08,.096,iron);
spool(149,-231,150,26);
box(84,-236,231,28,11,18,iron);
for (let i=0; i<7; ++i) box(75+i*3,-230,229,1.65,2.7,11,lip);
beacon(86,-228,236,18,2.9,amber,34);
bar(V(86,-235,220),V(134,-234,158),1.7,1.8,lip);
bar(V(98,-235,225),V(145,-234,164),2.2,1.8,white);
beacon(129,-231,173,5,3,amber,27);
beacon(77,-241,218,6,4,arc,29);
cable(V(67,-242,231),V(-161,-354,260),32,2.1,alloy);
cable(V(67,-242,226),V(-161,-354,255),28,1.7,iron);
pier(-354,-335,283,arc);
fit('truss',-420,-335,261,-.2,.12,iron);
spool(-476,-330,252,15);

// Ceres is stationary. Resolve direct key occlusion and cosine-weighted ambient
// against the entire cut, including truss perforations. No shadow map at run time.
const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(
  faces.flatMap(f => f.points.flatMap(p => p.toArray())), 3));
const bvh = new MeshBVH(geometry);
const sun = V(.57, .71, -.37).normalize();
const dirs = Array.from({length:48}, (_,i) => {
  const y = (i+.5)/24-1, r = Math.sqrt(1-y*y), theta = i * 2.39996323;
  return V(r*Math.cos(theta),y,r*Math.sin(theta));
});
const ray = new Ray();
function exposure(p, n, centroid) {
  ray.origin.copy(p).lerp(centroid,.061).addScaledVector(n, .16);
  let open = 0, weight = 0;
  for (const d of dirs) {
    const w = n.dot(d);
    if (w <= 0) continue;
    ray.direction.copy(d);
    const h = bvh.raycastFirst(ray, DoubleSide, .01, 61);
    open += w * (h ? h.distance / (h.distance + 17) : 1);
    weight += w;
  }
  const facing = Math.max(0, n.dot(sun));
  ray.direction.copy(sun);
  const lit = facing && !bvh.raycastFirst(ray, DoubleSide, .01, 650);
  const local = [0,0,0];
  for (const [at, color, reach] of lamps) {
    const r = ray.origin.distanceToSquared(at);
    if (r >= reach*reach) continue;
    ray.direction.subVectors(at, ray.origin).normalize();
    const facingBulb = n.dot(ray.direction);
    const distance = Math.sqrt(r);
    if (facingBulb < 0 || bvh.raycastFirst(ray, DoubleSide, .01, distance)) continue;
    const falloff = (1-distance/reach)**2 * (.54+.46*facingBulb);
    for (let i=0;i<3;i++) local[i] += color[i]*falloff;
  }
  return { ao: open/weight, lit: lit ? Math.pow(facing, .72) : 0, local };
}
const palette = new Map(), vertices = [], indices = [];
// Use the already-resident belt strata at one scale. Subtract whole tile
// repeats per face to retain precision and allow signed normalized UVs.
const repeat = 1.65;
function chart(n, manufactured) {
  // Metal carries baked enamel and a faint brushed finish. Use only the
  // neutral swatch in the slate chart, so a mineral vein never crosses a rail.
  if (manufactured) return p => [
    (95 + Math.sin(p.x*.022 + p.y*.015)*6)/1024, (122 + Math.sin(p.z*.018)*4)/1024,
  ];
  if (Math.abs(n.y) >= .65) return p => [(p.x + p.z*.19) / 148, (p.z - p.x*.07) / 109];
  // Quarry walls show the exposed strata in cross-section. Project into
  // the vertical plane instead of smearing the crown down the cut.
  return Math.abs(n.z) > Math.abs(n.x)
    ? p => [(p.x + p.y*.13) / 119, (p.y - p.x*.085) / 92]
    : p => [(p.z + p.y*.085) / 126, (p.y + p.z*.095) / 92];
}
const round = n => Math.max(0, Math.min(255, Math.round(n)));
const linear = b => Math.round(32767 * ((round(b)/255+.055)/1.055) ** 2.4);
for (let face = 0; face < faces.length; ++face) {
  const {points,n,paint} = faces[face];
  if (n.y < -.42 || n.lengthSq()<.95) continue;
  const centre = points[0].clone().add(points[1]).add(points[2]).multiplyScalar(1/3);
  const tex = chart(n, face >= lastRock);
  const projected = points.map(tex);
  const origin = [0,1].map(i => {
    const axis = projected.map(uv => uv[i]);
    return Math.round((Math.max(...axis) + Math.min(...axis)) / 2);
  });
  for (const p of points) {
    const uv = tex(p).map((v,i) => Math.round((v-origin[i])*32767/repeat));
    if (uv.some(x => Math.abs(x)>32767)) throw Error('Split the long face at the seam');
    const {ao,lit,local} = exposure(p,n,centre);
    const haze = Math.min(.91, Math.max(0, (-p.y-230)/425));
    const rgb = [0,1,2].map(i => {
      if (paint[3]) return linear(paint[i]);
      const shade = .11 + (.21+.063*i)*ao + lit*(.79-.084*i);
      const value = paint[i]*shade + [2,4,7][i] + local[i];
      return linear(value*(1-haze) + haze*[13,16,21][i]);
    });
    const vert = [...p.toArray().map(v=>Math.round(v*16)), ...rgb, ...uv], key = vert.join('/');
    if (!palette.has(key)) {
      palette.set(key, vertices.length/8);
      vertices.push(...vert);
    }
    indices.push(palette.get(key));
  }
}
if (vertices.length / 8 > 65535) throw Error('Split the quarry before exceeding the short index range');
const output = new Uint16Array(6 + vertices.length + indices.length);
geometry.computeBoundingSphere();
const { center, radius } = geometry.boundingSphere;
output.set([6, vertices.length/8, ...center.toArray().map(n => Math.round(n*16)), Math.ceil(radius*16)+2]);
output.set(vertices, 6);
output.set(indices, vertices.length+6);
const packed = gzipSync(output, { level: 9 });
writeFileSync(new URL('../../assets/background/ceres-cut.bin',import.meta.url), packed);
console.log('Shaft six', output[1], 'vertices,', indices.length/3, 'triangles,', packed.length, 'packed bytes');
