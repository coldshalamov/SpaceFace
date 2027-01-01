import {stripDrum} from './reel.mjs';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {copyToDocument} from '@gltf-transform/functions';
import {MeshoptSimplifier as opt} from 'meshoptimizer';
import * as T from 'three';
import {V} from './cast.mjs';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
await opt.ready;

// Keep the actual Forge atlas islands. Only weld for the decimation, recover
// normal, tangent and paint from the side that faces the new triangle.
function trim(p,ratio){
  const a=p.getAttribute('POSITION'),n=p.getAttribute('NORMAL');
  const xyz=a.getArray(),indices=p.getIndices(),src=indices.getArray();
  const weld=opt.generatePositionRemap(xyz,3),adj=new Map();
  for(let j=0;j<weld.length;j++){
    const k=weld[j];
    if(!adj.has(k))adj.set(k,[]);
    adj.get(k).push(j);
  }
  const [dst]=opt.simplify(Uint32Array.from(src,i=>weld[i]),xyz,3,
    Math.floor(src.length*ratio/3)*3,.22,['Prune']);
  const v=i=>new V().fromArray(xyz,dst[i]*3);
  for(let j=0;j<dst.length;j+=3){
    const normal=v(j+1).sub(v(j)).cross(v(j+2).sub(v(j)));
    const facing=i=>normal.dot(new V().fromArray(n.getArray(),i*3));
    for(let k=j;k<j+3;k++)dst[k]=adj.get(dst[k]).reduce((a,b)=>facing(a)>facing(b)?a:b);
  }
  if(dst.length)indices.setArray(new src.constructor(dst));
}
export async function hull(f,level,label,repair){
  const path='assets/ships/parts/wholeships/kestrel'+(level?'_lod'+level:'')+'.glb';
  const src=await io.read(path);
  const nodes=src.getRoot().listNodes().filter(n=>n.getMesh()&&n.getName().startsWith('LOD'+level+'_')&&!/SECONDARY_POD|POD_ARM|POD_HATCH/.test(n.getName()));
  const map=copyToDocument(f.doc,src,nodes.map(n=>n.getMesh()));
  let total=0;
  for(const node of nodes){
    if(level===2&&/STRUT|DISH|IRIS|HOOK_NAV|MOTION_KESTREL_MINING|HOOK_DRIVE_CORE|Beacon|Lights_Warm|BrushedMetal|CAP_HOOK|Livery/.test(node.getName()))continue;
    const name=node.getName(),mesh=map.get(node.getMesh());
    for(const p of mesh.listPrimitives()){
      const pos=p.getAttribute('POSITION');
      if(repair&&level!==2)stripDrum(p,name);
      if(repair&&level===0&&/MOTION_KESTREL_CANOPY|MOTION_KESTREL_MINING|ARMOR_CAP/.test(name))trim(p,.57);
      if(level===0&&/DISH_STEM|IRIS_|STRUT/.test(name))trim(p,.66);
      if(level===2||level===1&&p.getIndices().getCount()>700&&!/DISH/.test(name))trim(p,level===2 ? (/Armor|Mechanical/.test(name) ? .36 : .31) : repair&&!/_(Armor|Hull|Mechanical)$/.test(name)?.58:.63);
      if(repair&&/_(Armor|Hull|MechanicalDark)$/.test(name)){
        const uv=p.getAttribute('TEXCOORD_0');
        const pitch=name.endsWith('_Hull')?.87:name.endsWith('_Armor')?1.18:.71;
        for(let i=0;i<uv.getCount();i++){
          const [u,v]=uv.getElement(i,[]);
          uv.setElement(i,[u*pitch,v*pitch]);
        }
      }
      total+=p.getIndices().getCount()/3;
      if(/Mechanical|Armor|Hull/.test(name)){
        const colors=new Uint8Array(pos.getCount()*3);
        for(let j=0;j<pos.getCount();j++){
          const [x,y,z]=pos.getElement(j,[]);
          const soot=.63*Math.max(0,1-Math.abs(x+11.3)/3.6)*(.5+.5*Math.cos(z*6)**2)
            +.49*Math.exp(-((x+1.54)**2+(z+5)**2)/2);
          const light=Math.max(.13,1-soot-.11*Math.max(0,-y));
          colors.set([255*light,255*light,255*light],3*j);
        }
        p.setAttribute('COLOR_0',f.doc.createAccessor().setBuffer(f.doc.getRoot().listBuffers()[0])
          .setType('VEC3').setNormalized(true).setArray(colors));
      }
    }
    f.scene.addChild(f.doc.createNode(label+name.slice(4)).setMesh(mesh).setMatrix(node.getWorldMatrix()));
  }
  console.log(label,'Hitch',total);
}

export async function cork(shop,level){
  // Back section of the real drill casing. Turn the bit inward on the port side.
  const src=await io.read('assets/ships/parts/places/place_mining_drone.glb');
  for(const node of src.getRoot().listNodes()){
    if(!node.getName().match(/^LOD2_(Armor|Hull|Mechanical|MechanicalDark)$/))continue;
    const p=node.getMesh().listPrimitives()[0],a=p.getAttribute('POSITION'),data=[];
    const indices=p.getIndices().getArray();
    for(let j=0;j<indices.length;j+=3){
      const tri=Array.from(indices.slice(j,j+3),k=>a.getElement(k,[]));
      if(tri.every(v=>v[0]>1.41))continue;
      for(const [x,y,z] of tri)data.push(-1.54-z,1.12+y,-7.1+x);
    }
    if(!data.length)continue;
    const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(data,3));
    shop.add(node.getName().endsWith('Hull')?0xcd4818:node.getName().endsWith('Armor')?0x393638:0x66594c,g);
  }
}
