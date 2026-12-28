// Run from repo root: node <path>/sweep.mjs [previous.json]
// Defaults to comparing the prior live.json in place. Copy it to freeze a multi-pass baseline.
// Claim by page + roster digest. Pass 1 silhouette, 2 surface, 3 distance/cost. No verdicts.
// The role-based scripts/graphics-coverage.mjs has its own CLI, not a reusable parser.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const dir = '.devshots/graphics-finish';
const output = path.join(dir,'live.json');
const verify = process.argv[2]==='--stamp';
const previous = verify ? null : process.argv[2] || (fs.existsSync(output) ? output : null);
const read = f => JSON.parse(fs.readFileSync(f,'utf8'));
const hash = b => createHash('sha256').update(b).digest('hex');
const size = 12;
const pilots = read('assets/ships/render-packages/pilots.json').pilots;
const compare = (x,y) => x<y ? -1 : x>y ? 1 : 0;
pilots.sort((x,y) => compare(x.slot,y.slot) || compare(x.key,y.key));
const ids = pilots.map(p => p.key);
if (!ids.length || new Set(ids).size !== ids.length) throw Error('Empty or duplicate pilot IDs');
const roster = hash(JSON.stringify(pilots.map(p => [p.slot,p.key])));
const baseline = previous ? read(previous) : null;
if (previous && baseline?.schema !== 'pilot-sweep-1') throw Error('Expected a pilot-sweep-1 baseline');
const prior = new Map(baseline?.rows.map(x => [x.id,x.sha256]));
const removed = [...prior.keys()].filter(id => !ids.includes(id));

// Count one copy of each mesh referenced by drawable nodes, not scene instances.
// A mesh shared across different tiers appears once in the "shared" bucket.
function meshTiers(g) {
  const tiers = new Map();
  for (const n of g.nodes || []) {
    if (n.mesh == null) continue;
    const m = g.meshes[n.mesh];
    if ([n,m].some(x => x.extras?.nonRender || x.extras?.spaceface?.nonRender ||
      x.extras?.collision === true || /^(COLLISION|HIT_|SOCKET_)/i.test(x.name || ''))) continue;
    const tag = n.extras?.spacefaceLod ?? n.extras?.spaceface?.lod;
    const match = /^(?:lod)?(\d+)$/i.exec(String(tag)) ?? /(?:^|[^a-z0-9])lod[_ -]?(\d+)/i.exec([n.name,m.name].join(' '));
    const tier = match ? 'lod'+match[1] : 'untagged';
    if (!tiers.has(n.mesh)) tiers.set(n.mesh,new Set());
    tiers.get(n.mesh).add(tier);
  }
  return tiers;
}

// Core PBR plus glTF material extension texture references. UV overrides matter.
function maps(m) {
  return [m, m.pbrMetallicRoughness, ...Object.values(m.extensions || {})]
    .flatMap(v => Object.entries(v || {}))
    .filter(([k,v]) => k.endsWith('Texture') && Number.isInteger(v?.index));
}
function inspect(g) {
  const mats = new Map(), textures = new Set(), tiers = {};
  let primitives=0, triangles=0, otherModes=0, vertexColor=0, noNormal=0, noUV=0, missingUV=0;
  let noMapPrims=0, noMapTris=0, noMapVertex=0;
  for (const [i,tags] of meshTiers(g)) {
    const tier = tags.size>1 ? 'shared' : [...tags][0];
    const bucket = tiers[tier] ??= {primitives:0,triangles:0};
    for (const p of g.meshes[i].primitives) {
      const a = p.attributes, mode = p.mode ?? 4;
      const count = g.accessors[p.indices ?? a.POSITION].count;
      const tris = mode===4 ? Math.floor(count/3) : mode===5 || mode===6 ? Math.max(0,count-2) : 0;
      if (![4,5,6].includes(mode)) otherModes++;
      primitives++; triangles+=tris; bucket.primitives++; bucket.triangles+=tris;
      const key = p.material ?? -1;
      if (!mats.has(key)) {
        const material = key===-1 ? {} : g.materials[key];
        mats.set(key,{material,refs:maps(material)});
      }
      const {refs} = mats.get(key);
      for (const [,v] of refs) textures.add(v.index);
      if (a.COLOR_0 != null) vertexColor++;
      if (a.NORMAL == null) noNormal++;
      if (!Object.keys(a).some(k => k.startsWith('TEXCOORD_'))) noUV++;
      if (refs.some(([,v]) => a['TEXCOORD_'+(v.extensions?.KHR_texture_transform?.texCoord ?? v.texCoord ?? 0)] == null)) missingUV++;
      if (!refs.length) {
        noMapPrims++; noMapTris+=tris;
        if (a.COLOR_0 != null) noMapVertex++;
      }
    }
  }
  const used = [...mats.values()];
  const withMap = k => used.filter(x => x.refs.some(([name]) => name===k+'Texture')).length;
  const alpha = mode => used.filter(x => x.material.alphaMode===mode).length;
  const images = g.images || [];
  return {primitives,triangles,tiers,otherModes,vertexColor,noNormal,noUV,missingUV,
    noMapPrims,noMapTris,noMapVertex,materials:mats.size,noMap:used.filter(x => !x.refs.length).length,
    blend:alpha('BLEND'),mask:alpha('MASK'),base:withMap('baseColor'),normal:withMap('normal'),
    mr:withMap('metallicRoughness'),ao:withMap('occlusion'),emissive:withMap('emissive'),
    textures:textures.size,images:images.length,external:images.filter(i=>i.uri && !i.uri.startsWith('data:')).length,
    ktx2:images.filter(i=>i.mimeType==='image/ktx2'||/\.ktx2$/i.test(i.uri)).length};
}

const rows = pilots.map((p,i) => {
  const row = {page:1+Math.floor(i/size),id:p.key,slot:p.slot,file:path.posix.join(p.outputDir,'render.glb')};
  // Retain printed page numbers for cross-reference. Board-only use has no review assignment.
  if (p.key.startsWith('works-')) row.scope = 'skip board use, retain any shared flight use';
  try {
    const b = fs.readFileSync(row.file);
    row.bytes=b.length;
    row.sha256=hash(b);
    if (b.toString('ascii',0,4)!=='glTF' || b.readUInt32LE(4)!==2 || b.readUInt32LE(8)!==b.length ||
        b.toString('ascii',16,20)!=='JSON' || 20+b.readUInt32LE(12)>b.length) throw Error('Bad GLB header');
    const g = JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
    const old = prior.get(p.key);
    row.delta = !baseline ? 'baseline' : !prior.has(p.key) ? 'added' : !old ? 'unknown' :
      old===row.sha256 ? 'same' : 'changed';
    if (row.delta==='changed') row.previousSha256=old;
    Object.assign(row,inspect(g));
  } catch (e) { row.error=e.message; row.delta='error'; }
  return row;
});
const edition = hash(JSON.stringify(rows.map(r=>[r.id,r.sha256 ?? null])));
const meta = {edition,schema:'pilot-sweep-1',size,roster,previousRoster:baseline?.roster ?? null,removed,
  scope:'SHA256 of render.glb only, excluding external image bytes. Static mesh definitions across all tiers, no instance expansion or runtime draw estimates.',
  units:'vertexColor,noNormal,noUV,missingUV,noMapVertex count primitives. missingUV checks referenced UV sets. noMapTris counts triangles. noMap,blend,mask,base,normal,mr,ao,emissive count distinct used materials. Image counts cover GLB declarations.'};
if (verify) {
  if (rows.some(r => r.error)) throw Error('A current render package failed inspection');
  console.log(JSON.stringify({edition,roster}));
  process.exit(0);
}
fs.mkdirSync(dir,{recursive:true});
const temp=output+'.'+process.pid+'.tmp';
fs.writeFileSync(temp,JSON.stringify(meta).slice(0,-1)+',"rows":[\n'+rows.map(r=>JSON.stringify(r)).join(',\n')+'\n]}\n');
fs.renameSync(temp,output);
const totals={};
for(const row of rows) totals[row.delta]=(totals[row.delta]||0)+1;
console.log(output,rows.length,'rows',rows.at(-1).page,'pages',roster.slice(0,12),'edition',edition.slice(0,12),totals,'removed',removed.length);
console.log('Elapsed',process.uptime().toFixed(2),'s, peak RSS',Math.round(process.resourceUsage().maxRSS/1024),'MiB');
if (totals.error) process.exitCode=1;
