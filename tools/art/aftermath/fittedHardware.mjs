// Rebuild the mining pipe, ram plating and point-defense antenna surface passes.
// From the repository root, run node tools/art/aftermath/fittedHardware.mjs .devshots/fit
// The staged sources land in .devshots/fit/after/assets/ships/parts/greebles.
// Use the ordinary SG-04 and render-package publishers to release them.
import {NodeIO,getBounds} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import assert from 'node:assert/strict';
import {yard} from '../cathedral/yard.mjs';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const home=process.argv[2]; if(!home) throw Error('Pass an output folder under .devshots/'); assert(/^\.devshots\/[\w/-]+$/.test(home));
const colors=[
 [.16,.22,.27], // nickel grey
 [.055,.08,.106], // gasket
 [.79,.79,.66], // exposed alloy
 [1,.45,.055], // yellow oxide
 [.56,.105,.044], // wear red
 [.25,.32,.34],
];
for(const key of ['greeble_pipes','greeble_armor_plates','greeble_antennas']){
 const file='assets/ships/parts/greebles/'+key+'.glb',doc=await io.read(file),root=doc.getRoot(),scene=root.listScenes()[0];
 const bound=getBounds(scene),buffer=root.listBuffers()[0];
 const node=root.listNodes().find(n=>n.getMesh()?.listPrimitives()[0].getMaterial().getName()==='Material_Hull');
 const prim=node.getMesh().listPrimitives()[0],shift=node.getWorldTranslation();
 const pos=prim.getAttribute('POSITION');
 const [count,tris]=({greeble_pipes:[96,108],greeble_armor_plates:[344,324],greeble_antennas:[443,752]})[key];
 // Only the generated tail is replaceable. The original artist mesh and its
 // winding, UV seams and socket frames remain the immutable prefix.
 assert(pos.getCount()===count||prim.getAttribute('COLOR_0')?.getCount()===pos.getCount());
 const g=yard(0,{originX:0,originZ:0,slots:6,faceMap:(m,w,h)=>[.1,.1,w/3,h/3]});
 const {beam,plate}=g;
 const dark=1,silver=2,amber=3,oxide=4,grey=5;
 if(key==='greeble_pipes'){
   // Dielectric saddles make contact under every run. Broken elbow seats
   // inside the outboard block instead of hovering over the backing plate.
   for(const x of [.3,2.46]){
     plate(dark,[x,.18,0],.34,.16,2.63);
     plate(silver,[x,.24,.01],.2,.08,2.36);
   }
   plate(grey,[3.39,.19,.14],.73,.22,1.31);
   // Capture both ends of each run, including the dogleg return on the near edge.
   plate(0,[.032,.234,-.03],.48,.31,2.18);
   plate(oxide,[.186,.345,-.18],.24,.27,.43);
   plate(0,[3.29,.31,.26],.41,.36,.49);
   plate(oxide,[2.653,.242,1.008],.33,.286,.30);
   plate(0,[3.614,.224,-.92],.30,.26,.34);
   for(const z of [-1.23,1.23])plate(0,[1.68,.152,z],4,.084,.19);
   for(const x of [1.02,1.5,1.98]){
     beam(amber,[x,.205,1.135],[x+.13,.205,1.334],.18,.03);
   }
   plate(oxide,[.57,.231,-.1],.33,.22,.61);
   plate(grey,[3.14,.19,-.9],.46,.17,.51);
   plate(silver,[3.14,.29,-.9],.27,.08,.46);
   plate(amber,[3.60,.315,.08],.16,.055,1.19);
 }else if(key==='greeble_armor_plates'){
   // Three floating applique panels now share two load-carrying straps.
   plate(dark,[1.12,.012,.1],2.7,.124,.64);
   plate(grey,[1.2,.09,-.69],.37,.135,1.52);
   plate(oxide,[1.22,.11,.11],.72,.09,.91);
   for(const [x,y,z,w,h] of [[0,.14,0,1.75,1.27],[2.2,.24,.3,1.21,.91],[.8,.19,-1,.87,.68]]){
     plate(0,[x,y+.008,z],w,.028,h);
     for(const s of [-1,1])plate(silver,[x,y+.029,z+s*h*.44],w,.03,.058);
     for(let i=0;i<3;i++){
       const u=x-w*.29+i*.17;
       beam(amber,[u,y+.033,z-h*.32],[u+.108,y+.033,z-h*.1],.088,.028);
     }
   }
 }else{
   // Folded feet and a leaning brace tie the two mast bases to the frame.
   plate(dark,[1,.32,0],1.01,.24,.83);
   plate(silver,[1,.46,0],.62,.12,.56);
   plate(amber,[1,.6,0],.32,.19,.33);
   plate(oxide,[.22,.34,-.66],.39,.23,.47);
   for(const side of [-1,1]){
     plate(grey,[1,.29,side*.92],2.51,.13,.24);
     beam(grey,[1.53,.34,.91*side],[1,.99,0],.14,.15);
     for(let i=0;i<3;i++)plate(amber,[.45+.27*i,.363,side*.92],.13,.026,.2);
   }
 }
 const values=[];
 for(let i=0;i<count;i++){
   const [x,y,z]=pos.getElement(i,[]),n=prim.getAttribute('NORMAL').getElement(i,[]);
   const tint=key==='greeble_antennas'&&y>1 ? grey : Math.abs(n[1])>.9 ? 0 : 1;
   values.push(...colors[tint]);
 }
 const attrs=Object.fromEntries(prim.listSemantics().filter(s=>s!=='COLOR_0').map(s=>[s,Array.from(prim.getAttribute(s).getArray().subarray(0,count*prim.getAttribute(s).getElementSize()))]));
 const indices=Array.from(prim.getIndices().getArray().subarray(0,tris*3));
 for(const [m,part] of g.sections.entries()){
   const base=attrs.POSITION.length/3;
   for(const i of part.ix)indices.push(base+i);
   for(let i=0;i<part.p.length;i++)attrs.POSITION.push(part.p[i]-shift[i%3]);
   attrs.NORMAL.push(...part.n);attrs.TEXCOORD_0.push(...part.uv);attrs.TEXCOORD_1.push(...part.uv);
   attrs.TANGENT?.push(...part.t);
   for(let i=0;i<part.p.length/3;i++)values.push(...colors[m]);
 }
 for(const [s,a] of Object.entries(attrs))prim.getAttribute(s).setArray(Float32Array.from(a));
 prim.setAttribute('COLOR_0',(prim.getAttribute('COLOR_0')||doc.createAccessor()).setType('VEC3').setArray(Float32Array.from(values)).setBuffer(buffer));
 prim.getIndices().setArray(Uint16Array.from(indices));
 const machine=root.listMaterials().find(m=>m.getName()==='Material_Mechanical');
 machine.setBaseColorFactor([.26,.30,.34,1]);
 const final=getBounds(scene);
 for(const side of ['min','max'])for(let i=0;i<3;i++)assert(Math.abs(bound[side][i]-final[side][i])<.0001,key+' bounds '+JSON.stringify({bound,final}));
 const dest=join(home,'after',file);
 mkdirSync(dirname(dest),{recursive:true});await io.write(dest,doc);console.log(key,indices.length/3,bound);
}


