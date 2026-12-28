// Offline static GLB triage. Run at project root with installed dependencies.
import { mkdir } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix3, Matrix4, Vector3 } from 'three';
import sharp from 'sharp';

sharp.concurrency(1);
const { values: opt, positionals: files } = parseArgs({ allowPositionals: true, options: {
  out: { type: 'string' }, lod: { type: 'string' }, shared: { type: 'boolean' }, help: { type: 'boolean' },
}});
if (opt.help || !/\.png$/i.test(opt.out ?? '') || !files.length || files.length > 6 ||
    files.some(f => !/\.glb$/i.test(f)) || (opt.lod != null && !/^\d+$/.test(opt.lod))) {
  console.error(`node proof.mjs --out=.devshots/private/proof.png [--lod=0] [--shared] file.glb [up to 5 more]
  Default fits each file independently and selects the smallest internal LOD tag plus common geometry.
  --shared uses one frame per view across all inputs, preserving relative origins and sizes.
  Static default scene, triangles only. No PBR, textures, emissive, opacity, fitting or motion.
  Both sides shown. Back faces and zero-area UVs are inspection leads. Check signal palettes.
  UV map flags inspect core material slots on raw UV0. Keep package-relative images available.`);
  process.exit(opt.help ? 0 : 2);
}
if (!resolve(opt.out).startsWith(resolve('.devshots') + sep)) throw Error('Use an output path in .devshots/ for offline proofs');
// Keep HOOK and MOUNT here. Those names can describe visible tow hardware.
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const V = Vector3;
const helper = x => {
  const e = x.getExtras();
  return e.nonRender || e.spaceface?.nonRender || e.collision === true ||
    /^(?:LOD\d+_)?(?:COLLISION|COLLIDER|SOCKET|HIT)(?:$|_)/i.test(x.getName());
};
const level = x => {
  const e = x.getExtras();
  const tag = x.getName().match(/lod[\s_-]*(\d+)/i)?.[1] ?? e.spacefaceLod ?? e.spaceface?.lod;
  return String(tag).match(/^(?:lod)?(\d+)$/i)?.[1];
};
async function decode(file) {
  const root = (await io.read(file)).getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw Error('No scene');
  const meshes = [], levels = new Set();
  function visit(node, inherited) {
    if (helper(node)) return;
    const mesh = node.getMesh(), own = level(node);
    if (mesh && !helper(mesh)) {
      const tag = own ?? level(mesh) ?? inherited;
      if (tag != null) levels.add(+tag);
      meshes.push({ node, mesh, tag });
    }
    for (const child of node.listChildren()) visit(child, own ?? inherited);
  }
  for (const child of scene.listChildren()) visit(child);
  const lod = opt.lod != null ? +opt.lod : levels.size ? Math.min(...levels) : 0;
  if (levels.size ? !levels.has(lod) : lod !== 0) throw Error(`No internal LOD ${lod}. Available: ${[...levels].join(', ') || 'untagged'}`);
  const groups = [], materials = new Set(), mappedUvIssues = new Map();
  let tris = 0, vertices = 0, missing = 0, collapsed = 0, degenerate = 0, painted = 0;
  const point = new V(), normal = new V(), ab = new V(), ac = new V();
  for (const { node, mesh, tag } of meshes) {
    if (tag != null && +tag !== lod) continue;
    if (node.getSkin() || node.getExtension('EXT_mesh_gpu_instancing')) throw Error('Skin or GPU instance data unsupported');
    const world = new Matrix4().fromArray(node.getWorldMatrix()), flip = world.determinant() < 0;
    const nm = new Matrix3().getNormalMatrix(world);
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4 || p.listTargets().length) throw Error('Expected static triangles without morph targets');
      const pos = p.getAttribute('POSITION'), norm = p.getAttribute('NORMAL');
      const uv = p.getAttribute('TEXCOORD_0'), color = p.getAttribute('COLOR_0');
      const mat = p.getMaterial(), rgb = mat?.getBaseColorFactor() ?? [1,1,1];
      materials.add(mat);
      const count = pos.getCount(), idx = p.getIndices()?.getArray() ?? Uint32Array.from({ length: count }, (_, i) => i);
      if (idx.length % 3) throw Error('Incomplete triangle');
      const v = new Float64Array(count * 11), tmp = [];
      for (let i = 0, j = 0; i < count; i++, j += 11) {
        // getElement decodes normalized positions, normals, UVs and byte vertex colors.
        point.fromArray(pos.getElement(i, tmp)).applyMatrix4(world).toArray(v, j);
        if (norm) normal.fromArray(norm.getElement(i, tmp)).applyNormalMatrix(nm).toArray(v, j + 3);
        if (color) color.getElement(i, tmp);
        for (let k = 0; k < 3; k++) v[j + 6 + k] = rgb[k] * (color ? tmp[k] : 1);
        if (uv) { uv.getElement(i, tmp); v[j+9] = tmp[0]; v[j+10] = tmp[1]; }
      }
      if (!v.every(Number.isFinite)) throw Error('Invalid vertex attributes');
      const flags = new Uint8Array(idx.length / 3);
      const previous = missing + collapsed;
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t]*11, b = idx[t+1]*11, c = idx[t+2]*11;
        if (Math.max(a,b,c) >= v.length) throw Error('Index out of bounds');
        point.fromArray(v,a);
        ab.fromArray(v,b).sub(point); ac.fromArray(v,c).sub(point);
        if (!ab.cross(ac).lengthSq()) { degenerate++; continue; }
        if (!uv) { missing++; flags[t/3] = 1; }
        else if (Math.abs((v[b+9]-v[a+9])*(v[c+10]-v[a+10]) - (v[c+9]-v[a+9])*(v[b+10]-v[a+10])) < 1e-12) {
          collapsed++; flags[t/3] = 2;
        }
      }
      const issueCount = missing + collapsed - previous;
      if (issueCount && mat && ['BaseColor','Normal','MetallicRoughness','Occlusion','Emissive'].some(role =>
        mat['get'+role+'TextureInfo']()?.getTexCoord() === 0)) {
        const key = mat.getName() || '(unnamed)';
        mappedUvIssues.set(key, (mappedUvIssues.get(key) ?? 0) + issueCount);
      }
      groups.push({ v, idx, flags, flip, norm: !!norm, two: !!mat?.getDoubleSided() });
      vertices += count; tris += idx.length / 3;
      if (color) painted += idx.length / 3;
    }
  }
  if (tris <= degenerate) throw Error('No renderable triangles');
  const stats = { lod: levels.size ? lod : 'untagged', tris, vertices, groups: groups.length,
    materials: materials.size, painted, missing, collapsed, degenerate, mappedUvIssues: Object.fromEntries(mappedUvIssues) };
  console.log(file, JSON.stringify(stats));
  return { file, groups, stats };
}

// Source coordinates, Y up, ship nose +X. Orthographic projection. Nearer = higher Z.
const views = [[1,0.8,1.35], [0,1,0], [-1,0,0]].map((a,i) => {
  const eye = new V(...a).normalize(), up = i === 1 ? new V(0,0,-1) : new V(0,1,0);
  const right = up.cross(eye).normalize(), down = right.clone().cross(eye);
  return { eye, right, down, w: i ? 270 : 388, h: i ? 148 : 308 };
});
function frame(rows, {right,down,w,h}) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const p = new V();
  for (const { groups } of rows) for (const { v, idx } of groups) for (const i of idx) {
    p.fromArray(v,i*11);
    const x = p.dot(right), y = p.dot(down);
    x0 = Math.min(x0,x); x1 = Math.max(x1,x); y0 = Math.min(y0,y); y1 = Math.max(y1,y);
  }
  return { x: (x0+x1)/2, y: (y0+y1)/2, scale: 1.88 / Math.max((x1-x0)/w,(y1-y0)/h,1e-12) };
}
const light = new V(0.35,1,0.55).normalize();
const gamma = Uint8Array.from({length:8193}, (_,i) => Math.round(255 * (i <= 25 ? 12.92*i/8192 : 1.055*(i/8192)**(1/2.4)-0.055)));
const srgb = f => gamma[Math.min(8192,Math.max(0,Math.round(8192*f)))];
async function project(groups, {eye,right,down,w,h}, fit, detail) {
  const W = w*2, H = h*2, depth = new Float64Array(W*H).fill(-Infinity);
  const planes = Array.from({length: detail ? 3 : 1}, () => new Uint32Array(W*H).fill(0xff211811));
  const p = new V(), face = new V(), edge = new V();
  for (const {v,idx,flags,flip,norm,two} of groups) {
    const screen = new Float64Array(v.length/11*3);
    for (let i = 0, j = 0; i < v.length; i += 11, j += 3) {
      p.fromArray(v,i);
      screen[j] = w + (p.dot(right)-fit.x)*fit.scale;
      screen[j+1] = h + (p.dot(down)-fit.y)*fit.scale;
      screen[j+2] = p.dot(eye);
    }
    for (let t = 0; t < idx.length; t += 3) {
      const i = idx[t]*3, j = idx[t+1]*3, k = idx[t+2]*3;
      const ax = screen[i], ay = screen[i+1], bx = screen[j], by = screen[j+1], cx = screen[k], cy = screen[k+1];
      const area = (bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
      if (Math.abs(area) < 1e-9) continue;
      const back = flip ? area < 0 : area > 0;
      const a = idx[t]*11, b = idx[t+1]*11, c = idx[t+2]*11;
      p.fromArray(v,a);
      face.fromArray(v,b).sub(p).cross(edge.fromArray(v,c).sub(p)).normalize().multiplyScalar(flip ? -1 : 1);
      const winding = two ? 0xff4fa6fa : 0xff5555fd;
      const x0 = Math.floor(Math.min(ax,bx,cx)), x1 = Math.ceil(Math.max(ax,bx,cx));
      const y0 = Math.floor(Math.min(ay,by,cy)), y1 = Math.ceil(Math.max(ay,by,cy));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const u = ((x+.5-ax)*(cy-ay)-(y+.5-ay)*(cx-ax))/area;
        const z = ((y+.5-ay)*(bx-ax)-(x+.5-ax)*(by-ay))/area;
        const r = 1-u-z;
        if (Math.min(u,z,r) < -1e-9) continue;
        const at = y*W+x, d = screen[i+2]*r+screen[j+2]*u+screen[k+2]*z;
        if (depth[at] >= d) continue;
        depth[at] = d;
        if (!detail) { planes[0][at] = 0xffeddcbb; continue; }
        const mix = n => v[a+n]*r+v[b+n]*u+v[c+n]*z;
        const n = norm ? p.set(mix(3),mix(4),mix(5)).normalize() : face;
        const shade = .28 + .84*Math.max(0,n.dot(light)*(back ? -1 : 1));
        planes[0][at] = 0xff000000 | srgb(mix(6)*shade) | srgb(mix(7)*shade)<<8 | srgb(mix(8)*shade)<<16;
        const odd = (Math.floor(mix(9)*16) ^ Math.floor(mix(10)*16)) & 1;
        planes[1][at] = flags[t/3] === 1 ? 0xff7b6757 : flags[t/3] === 2 ? 0xffbd44ff : odd ? 0xff936d23 : 0xffd6fcec;
        // Signed normal direction in cool tones leaves red and gold unambiguous.
        planes[2][at] = back ? winding : (0xff000000 | (80+70*n.x) | (155+85*n.y)<<8 | (193+60*n.z)<<16);
      }
    }
  }
  return Promise.all(planes.map(async buf => ({
    input: await sharp(Buffer.from(buf.buffer), {raw:{width:W,height:H,channels:4}}).resize(w,h).raw().toBuffer(),
    raw:{width:w,height:h,channels:4},
  })));
}

const rows = [];
for (const file of files) {
  try { rows.push(await decode(file)); }
  catch (e) { throw Error(`${file} — ${e.message}`, { cause: e }); }
}
const frames = opt.shared && views.map(view => frame(rows, view));
const width = 1500, height = 98 + rows.length*391, labels = [];
const sheet = Buffer.alloc(width*height*4, Buffer.from([8,15,23,255]));
const xml = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function label(x,y,s,size=15,color='#b0c4d3') {
  labels.push(`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-family="Arial, sans-serif">${xml(s)}</text>`);
}
label(20,30,'GLB   /   SURFACE PROOF',22,'#87e3d4');
label(330,29,`${opt.shared ? 'Shared frame' : 'Fit per file'}   •   +Y up, +X nose    /    Static, opaque, two-sided    /    No maps, emission, animation or runtime fit`,16);
label(20,66,'Base × vertex RGB   /   normal lighting',17,'#ebf2fa');
label(420,66,'Top +Y    /    Aft −X',17,'#ebf2fa');
label(702,66,'UV0 ×16   /   slate missing, pink collapsed',17,'#ebf2fa');
label(1102,66,'Normals   /   red back, gold two-sided back',17,'#ebf2fa');
const paths = files.map(file => file.replaceAll('\\','/').split('/'));
let prefix = 0;
while (paths.every(p => prefix < p.length-2 && p[prefix] === paths[0][prefix])) prefix++;
for (const [i,row] of rows.entries()) {
  const y = 78+i*391, s = row.stats;
  const rel = paths[i].slice(prefix).join('/');
  const name = rel.length > 72 ? rel.slice(0,27)+'…'+rel.slice(-44) : rel;
  label(20,y+22,`${String(i+1).padStart(2,'0')}   ${name}`,18,'#91e2d4');
  label(825,y+22,`${s.lod === 'untagged' ? 'Untagged' : 'Internal LOD '+s.lod}    /    ${s.tris.toLocaleString('en-US')} tris    /    ${s.vertices} vertices    /    ${s.groups} primitives    /    ${s.materials} materials`,16,'#eef5ff');
  const draw = j => project(row.groups, views[j], frames ? frames[j] : frame([row], views[j]), j === 0);
  const [rgb,uv,faces] = await draw(0);
  for (const [{input,raw},left,dy] of [[rgb,20,0],[(await draw(1))[0],420,0],[(await draw(2))[0],420,160],[uv,702,0],[faces,1102,0]]) {
    for (let line = 0; line < raw.height; line++) {
      input.copy(sheet, 4*((y+36+dy+line)*width+left), line*raw.width*4, (line+1)*raw.width*4);
    }
  }
  label(20,y+367,`Triangles    /    Vertex color ${s.painted}       •       UV absent ${s.missing}       •       UV area ≈ 0  ${s.collapsed}       •       Geometry area = 0  ${s.degenerate}`);
  const mapped = Object.values(s.mappedUvIssues).reduce((n,k) => n+k,0);
  if (mapped) label(935,y+367,`${mapped} mapped   /   check log for intentional palette lookups`,15,'#ff9dce');
}
const text = Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${labels.join('')}</svg>`);
await mkdir(dirname(opt.out), {recursive:true});
await sharp(sheet,{raw:{width,height,channels:4}}).composite([{input:text}]).png({compressionLevel:2}).toFile(opt.out);
const usage = process.resourceUsage();
console.log(`${opt.out}    ${process.uptime().toFixed(2)} s elapsed    CPU ${((usage.userCPUTime+usage.systemCPUTime)/1e6).toFixed(2)} s    peak RSS ${Math.round(usage.maxRSS/1024)} MiB`);
