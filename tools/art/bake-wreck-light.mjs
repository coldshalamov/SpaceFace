// node --max-old-space-size=1024 tools/art/bake-wreck-light.mjs [infirmary|vigilant]
// Trace only on the authoring machine. The real-time integrator samples
// one trilinearly filtered 3-D texture per occupied step, in linear light.
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshBVH } from 'three-mesh-bvh';
import * as T from 'three';
import { WRECK_LIGHT_LAYOUTS } from '../../src/render/nocturne/wreckLightLayout.js';
import { buildHull } from '../../src/render/arenaSets/cryoCathedral.js';
import { CRYO_SPACE_LEVEL } from '../../src/data/cryoLevel.js';
import { CENTER_X, CENTER_Z } from './cathedral/yard.mjs';

const V = (...xyz)=>new T.Vector3(...xyz);
const saturate = x=>Math.min(1,Math.max(0,x));
const ease = x=>x*x*(3-2*x);

async function geometry(key) {
  if(key==='infirmary') return buildHull(CRYO_SPACE_LEVEL()).steel;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read('assets/ships/parts/places/place_landmark_wreck_cathedral.glb');
  const p = [], ix = [];
  for(const node of doc.getRoot().listNodes()) {
    if(!node.getMesh() || !node.getName().startsWith('LOD0_')) continue;
    const [g] = node.getMesh().listPrimitives();
    const attr = g.getAttribute('POSITION');
    const mat = new T.Matrix4().fromArray(node.getWorldMatrix());
    const v=V(), a = [0,0,0], base = p.length/3;
    for(let j=0;j<attr.getCount();j++) {
      v.fromArray(attr.getElement(j,a)).applyMatrix4(mat);
      p.push(v.x-CENTER_X,v.y,v.z-CENTER_Z);
    }
    for(const i of g.getIndices().getArray()) ix.push(i+base);
  }
  const mesh=new T.BufferGeometry();
  mesh.setAttribute('position',new T.Float32BufferAttribute(p,3));
  mesh.setIndex(ix);
  return mesh;
}

function lamp([pos,aim,width,length,circuit,gain]) {
  const source = V(...pos), axis=V(...aim).sub(source);
  const distance=axis.length();
  axis.normalize();
  const across=V(1,0,0).addScaledVector(axis,-axis.x).normalize();
  const along=across.clone().cross(axis);
  // A long tube, a slightly bent reflector and the dark fins against it.
  const samples = [-5.4,-.7,4.7].map(x=>source.clone().addScaledVector(across,x));
  return { source, distance, across, along, axis, samples, width, length, circuit, gain };
}

// The Vigil's fourth channel is the sky reaching the *room*, independent
// of which circuits are alive. Keep the raking shaft through the broken
// roof. A small sky disc softens distant shadows and stays crisp against
// the steel. A much wider hemisphere distinguishes an open patch of deck
// from the dark joint at the foot of a rib inside the same shadow.
function vaultSky(tree, sun) {
  const tangent = V().crossVectors(sun, V(0,1,0)).normalize();
  const bitangent = V().crossVectors(tangent, sun);
  const disc = [tangent, bitangent].flatMap(axis =>
    [-.072,.072].map(r => sun.clone().addScaledVector(axis,r).normalize()));
  const sky = Array.from({length:12}, (_, i) => {
    const angle = i*2.399963229728653, r = Math.sqrt((i+.5)/12);
    return V(r*Math.cos(angle),Math.sqrt(1-r*r),r*Math.sin(angle));
  });
  const ray = new T.Ray();
  return p => {
    ray.origin.copy(p);
    ray.direction.copy(sun);
    let beam = tree.raycastFirst(ray,T.DoubleSide,.78,234) ? 0 : .44;
    for (const dir of disc) {
      ray.direction.copy(dir);
      if (!tree.raycastFirst(ray,T.DoubleSide,.78,234)) beam += .14;
    }
    let open = 0;
    for (const dir of sky) {
      ray.direction.copy(dir);
      const hit = tree.raycastFirst(ray,T.DoubleSide,.78,86);
      // Close occluders cut almost all fill, remote ones admit a
      // little reflected light. Leave the emergency pools independent.
      open += hit ? .34*ease(hit.distance/86) : 1;
    }
    open /= sky.length;
    return Math.round(255*(.68*beam*(.65+.35*open) + .32*open*open));
  };
}

function bake(key,layout,mesh) {
  const [nx,ny,nz]=layout.size;
  const [cx,cy,cz]=layout.center;
  const [hx,hy,hz]=layout.half;
  const tree = new MeshBVH(mesh);
  const ray=new T.Ray(), p=V();
  const data=new Uint8Array(nx*ny*nz*4);
  const lights=layout.lamps.map(lamp);
  const energy=new Float32Array(3);
  const dc=V(), off=V(), keyDirection=V(.61,.78,-.32).normalize();
  const sky = key === 'vigilant' ? vaultSky(tree,keyDirection) : null;
  const litCount=new Uint32Array(3);
  for(let z=0;z<nz;z++) for(let y=0;y<ny;y++) for(let x=0;x<nx;x++) {
    p.set(cx+hx*((2*x+1)/nx-1), cy+hy*((2*y+1)/ny-1), cz+hz*((2*z+1)/nz-1));
    const k=((z*ny+y)*nx+x)*4;
    energy.fill(0);
    for(const l of lights) {
      dc.subVectors(p,l.source);
      const d=dc.dot(l.axis);
      if(d<0 || d>l.distance*1.23) continue;
      const t=d/l.distance, u=dc.dot(l.across)/(10.6+l.width*t), v=dc.dot(l.along)/(4.2+l.length*t);
      const r2=u*u+v*v;
      if(r2>=1.14) continue;
      // Shutter and the damaged slat cast soft-edged bands as the reflector
      // diverges. They modulate a smooth geometric falloff, never a solid cone.
      const spread=ease(saturate((1.14-r2)*1.35));
      const frame=1-.74*ease(saturate((.12-Math.abs(u+.34+v*.15))/.084))
        -.67*ease(saturate((.09-Math.abs(u-.26-v*.05))/.065));
      const missing=1-.84*ease(saturate((v-u*.19-.28)*5))*ease(saturate((u-.03)*4));
      let visible=0;
      // Start each ray just below the emitter grille. The actual clock,
      // braces, broken arches, deck, cables, etc. can all block this light.
      for(const sample of l.samples) {
        off.subVectors(p,sample);
        const dist=off.length();
        ray.set(sample,off.normalize());
        if(dist<2 || !tree.raycastFirst(ray,T.DoubleSide,1.4,dist-.9)) visible++;
      }
      const power=visible/3 * spread * frame * missing * l.gain;
      energy[l.circuit]+=power * (1.5/(.21+t*t)) * ease(saturate((1.23-t)/.20));
    }
    for(let c=0;c<3;c++) {
      data[k+c]=Math.round(255*Math.sqrt(saturate(energy[c]*.125)));
      if(data[k+c]) litCount[c]++;
    }
    // Raking skylight leaking through a damaged roof and its side braces.
    if (sky) data[k+3] = sky(p);
    else {
      ray.set(p,keyDirection);
      const hit=tree.raycastFirst(ray,T.DoubleSide,.78,234);
      data[k+3]=hit ? Math.round(55*saturate(hit.distance/72)) : 255;
    }
  }
  if(litCount.some(n=>n<1000)) throw Error('Obscured emitter in '+key+' '+litCount);
  const stored=gzipSync(data,{level:9});
  const path=new URL('../..'+layout.path,import.meta.url);
  writeFileSync(path,stored);
  console.log(key,mesh.index.count/3,'triangles',litCount,'baked bytes',stored.length,'resident bytes',data.length);
}
for(const [key,spec] of Object.entries(WRECK_LIGHT_LAYOUTS)) {
  if(process.argv[2] && process.argv[2]!==key) continue;
  bake(key,spec,await geometry(key));
}
