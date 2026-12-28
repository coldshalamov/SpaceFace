// node tools/art/cathedral/build.mjs [destination.glb]
// Re-skin and rebuild the Concord wreck around the shipped socket tree.
// SCULTA may be set to the native executable. Uses no renderer or Blender.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Box3, Triangle } from 'three';
import { yard, V, CENTER_X, CENTER_Z } from './yard.mjs';
import { paintWreck } from './skin.mjs';
import { cruiser } from './cruiser.mjs';
import { nave } from './nave.mjs';
import { sealedInteriors } from '../aftermath/structure.mjs';

const id = 'place_landmark_wreck_cathedral';
const source = fileURLToPath(new URL('../../../assets/ships/parts/places/'+id+'.glb',import.meta.url));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const rootDoc = await io.read(source);
const root = rootDoc.getRoot();

async function cutFrame() {
  const dir = mkdtempSync(join(tmpdir(), 'sf-cathedral-'));
  const out = join(dir, 'vault.glb');
  try {
    const pattern = fileURLToPath(new URL('./vigil-rib.sculta',import.meta.url));
    execFileSync(process.env.SCULTA || 'sculta', ['eval','--strict','--out',out,pattern], { stdio:'inherit' });
    const scan = await io.read(out);
    const [shape] = scan.getRoot().listMeshes()[0].listPrimitives();
    return { vertices:shape.getAttribute('POSITION').getArray(), indices:shape.getIndices().getArray() };
  } finally {
    rmSync(out,{force:true});
    rmdirSync(dir);
  }
}

// All levels must leave this entire rectangular prism clear. Checking
// the triangles also catches sagging cables spanning the shipping lane.
const centre = V(CENTER_X,0,CENTER_Z);
const channel = new Box3(V(-320,-35,-92).add(centre),V(320,39,16).add(centre));
const frame = await cutFrame();
const bounds = new Box3();
const lodTriangles = {};
const groups = root.listMaterials();
const tri = new Triangle();

for (const lod of [0,1,2]) {
  // One full 14-bit position cell across the 608 m hull, diagonally,
  // allows both surfaces to round towards each other in the release mesh.
  const cover = sealedInteriors(.07);
  const geometry = yard(lod, {onClosedBeam:cover.onClosedBeam});
  nave(geometry,frame);
  cruiser(geometry);
  cover.trim(geometry.sections);
  const bb = new Box3();
  let count = 0;
  for (const node of root.listNodes()) {
    if(!node.getMesh() || !node.getName().startsWith('LOD'+lod+'_')) continue;
    node.setTranslation([0,0,0]).setRotation([0,0,0,1]).setScale([1,1,1]);
    const [geo] = node.getMesh().listPrimitives();
    const m = groups.indexOf(geo.getMaterial());
    const {p,n,t,uv,ix} = geometry.sections[m];
    if(!ix.length) throw new Error('Empty group '+node.getName());
    for(const [key,values] of [['POSITION',p],['NORMAL',n],['TANGENT',t],['TEXCOORD_0',uv]]) {
      geo.getAttribute(key).setArray(Float32Array.from(values));
    }
    geo.getIndices().setArray(p.length/3>65535 ? Uint32Array.from(ix) : Uint16Array.from(ix));
    const vertices=geo.getAttribute('POSITION').getArray();
    for(let j=0;j<ix.length;j+=3) {
      tri.a.fromArray(vertices,ix[j]*3);
      tri.b.fromArray(vertices,ix[j+1]*3);
      tri.c.fromArray(vertices,ix[j+2]*3);
      if(tri.getArea()<.0001 || channel.intersectsTriangle(tri)) {
        const points = [tri.a,tri.b,tri.c].map(point=>point.sub(centre).toArray().map(x=>x.toFixed(2)));
        throw Error(node.getName()+' '+(tri.getArea()<.0001 ? 'degenerate face' : 'in hangar')+': '+points.join(' / '));
      }
      bb.expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c);
    }
    count += ix.length/3;
  }
  const middle = bb.getCenter(V()).sub(centre);
  console.log('LOD',lod,count,'triangles',bb.min.clone().sub(centre).toArray(),bb.max.clone().sub(centre).toArray());
  if(Math.max(Math.abs(middle.x),Math.abs(middle.z))>.0001) throw Error('Unequal extent around gameplay axis');
  if(lod===0) bounds.copy(bb);
  if(!count || (lod && count>=lodTriangles['lod'+(lod-1)])) throw Error('Invalid LOD chain');
  lodTriangles['lod'+lod] = count;
}

for(const m of groups) m.setDoubleSided(false);
await paintWreck(groups);

const info = root.getAsset().extras.spacefaceAsset;
if(info.partId!==id) throw Error('Unexpected socket contract');
delete info.flythroughClearanceProbe;
Object.assign(info,{
  authoringIntent:'Concord rescue cruiser, nine pressure frames, broken after the last crew crossing',
  lodTriangles,
  lod0Aabb:{ min:bounds.min.toArray(), max:bounds.max.toArray(), size:bounds.getSize(V()).toArray() },
  authoredFlythroughEnvelopeM:{
    axis:'+X/-X', minimumClearWidth:108, minimumClearHeight:74,
    designedChannel:{ y:[-35,39],z:[channel.min.z,channel.max.z] },
  },
  flythroughClearanceProbe:{ method:'All source triangles against the entire clear prism at all three LODs', hitCount:0 },
});
for(const parent of [root.listScenes()[0],root.listNodes().find(n=>n.getName()==='SF_PLACE_LANDMARK_WRECK_CATHEDRAL_ROOT')]) {
  const extras = parent.getExtras();
  extras.spacefaceAsset = info;
  extras.spacefaceAssetJson = JSON.stringify(info);
  if(extras.spacefaceBuild) extras.spacefaceBuild = {packet:info.packet,subslice:info.subslice,script:'tools/art/cathedral/build.mjs'};
}
await io.write(process.argv[2] || source,rootDoc);
