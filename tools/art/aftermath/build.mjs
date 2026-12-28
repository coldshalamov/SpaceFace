// Rebuild the severed wreck props used in flight. Source bodies keep
// their original local frame, salvage sockets, envelopes and scene names.
// node tools/art/aftermath/build.mjs [output directory] [one id ...]
import { NodeIO, Document, Accessor, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Matrix3, Triangle, Box3 } from 'three';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { V, yard } from '../cathedral/yard.mjs';
import { faceMap, paint, coat } from './paint.mjs';
import { battery, truss } from './bastion.mjs';
import { engine, pilotHouse, hopper } from './barge.mjs';
import { tank } from './bottle.mjs';
import { radiator } from './radiator.mjs';
import { corvetteDrive } from './corvetteDrive.mjs';
import { corvetteBow } from './corvetteBow.mjs';
import { sealedInteriors } from './structure.mjs';

const types={
  aft_radiator_panel:radiator,
  wreck_corvette_engine:corvetteDrive, wreck_corvette_forward:corvetteBow,
  wreck_corvette_turret:battery, aft_weapon_spar:truss, aft_cargo_module:hopper,
  aft_engine_section:engine, aft_cockpit_section:pilotHouse, aft_pressure_tank:tank,
};
const folder=fileURLToPath(new URL('../../../assets/incubator/wreck_aftermath_pack/source/',import.meta.url));
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const maps=await paint();
const ids=process.argv.length>3 ? process.argv.slice(3) : Object.keys(types);

for(const id of ids) {
  if (!Object.hasOwn(types,id)) throw Error('No plan for '+id);
  const file=id+'.glb';
  // Two campaign wrecks have adopted collision skins. Keep the original
  // physical sections as immutable donors so re-dressing them never moves
  // a hazard or changes where a tether, shot or ram connects.
  const fixed = types[id] === corvetteBow || types[id] === corvetteDrive;
  const path = fixed ? join(folder,'../structure',file) : join(folder,file);
  const old=(await io.read(path)).getRoot();
  const bounds=getBounds(old.listScenes()[0]);
  const extent=V(...bounds.max).sub(V(...bounds.min));
  const target=V(...bounds.min).add(V(...bounds.max)).multiplyScalar(.5);
  // Keep the setup reproducible after a trip through a float32 asset.
  const doc=new Document(), buf=doc.createBuffer();
  if (fixed) doc.getRoot().getAsset().extras = {
    wreckStructure: {
      path: 'assets/incubator/wreck_aftermath_pack/structure/'+file,
      sha256: createHash('sha256').update(await readFile(path)).digest('hex'),
    },
  };
  const root=doc.createNode(id);
  doc.createScene('Scene').addChild(root);
  for(const node of old.listNodes()) {
    if(node.getName().startsWith('SOCKET_')) {
      root.addChild(doc.createNode(node.getName()).setTranslation(node.getWorldTranslation())
        .setRotation(node.getWorldRotation()).setScale(node.getWorldScale()));
    }
  }
  const cover = sealedInteriors();
  const geo=yard(0,{originX:0,originZ:0,slots:16,faceMap,onClosedBeam:cover.onClosedBeam});
  types[id](geo);
  cover.trim(geo.sections);
  const box=new Box3(), p=[], n=[], t=[], uv=[], ix=[];
  for(const part of geo.sections) {
    const base=p.length/3;
    for(const i of part.ix) ix.push(i+base);
    for(const [out,vals] of [[p,part.p],[n,part.n],[t,part.t],[uv,part.uv]]) {
      for(const v of vals) out.push(v);
    }
  }
  const center=box.setFromArray(p).getCenter(V()), scale=extent.divide(box.getSize(V()));
  if ((fixed && scale.toArray().some(k => Math.abs(k-1)>.02))
      || Math.max(...scale.toArray())>1.25 || Math.min(...scale.toArray())<.82) {
    throw Error(id+' is out of trim '+scale.toArray().join(','));
  }
  const normal=new Matrix3().set(1/scale.x,0,0,0,1/scale.y,0,0,0,1/scale.z);
  const v=V();
  for(let i=0; i<p.length/3; i++) {
    v.fromArray(p,3*i).sub(center).multiply(scale).add(target).toArray(p,3*i);
    v.fromArray(n,3*i).applyMatrix3(normal).normalize().toArray(n,3*i);
    v.fromArray(t,4*i).multiply(scale).normalize().toArray(t,4*i);
  }
  const tri=new Triangle(), surface=V();
  for(let i=0;i<ix.length;i+=3) {
    tri.a.fromArray(p,ix[i]*3);
    tri.b.fromArray(p,ix[i+1]*3);
    tri.c.fromArray(p,ix[i+2]*3);
    if(!(tri.getArea()>.000001) || tri.getNormal(surface).dot(v.fromArray(n,ix[i]*3))<.55) {
      throw Error(id+' invalid face '+i/3+' at '+tri.a.toArray().join(','));
    }
  }
  if(!uv.every(u=>Number.isFinite(u)&&u>=0&&u<=1)) throw Error('Out of range UV');
  const prim=doc.createPrimitive().setMaterial(coat(doc,maps));
  const put=(a,type)=>doc.createAccessor().setType(Accessor.Type[type]).setArray(a).setBuffer(buf);
  prim.setIndices(put(Uint16Array.from(ix),'SCALAR'));
  if(p.length>=65536*3) throw Error('Index overflow');
  for(const [name,arr,type] of [['POSITION',p,'VEC3'],['NORMAL',n,'VEC3'],['TANGENT',t,'VEC4'],['TEXCOORD_0',uv,'VEC2']]) {
    prim.setAttribute(name,put(Float32Array.from(arr),type));
  }
  root.addChild(doc.createNode(id+'_rupture').setMesh(doc.createMesh('Section_13').addPrimitive(prim)));
  const out=join(process.argv[2]||folder,file);
  await io.write(out,doc);
  console.log(id,ix.length/3,'tris',scale.toArray().map(k=>k.toFixed(3)).join(' '));
}
