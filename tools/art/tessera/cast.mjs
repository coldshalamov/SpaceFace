import * as T from 'three';
import {Document,NodeIO} from '@gltf-transform/core';
import {mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
export const job='.devshots/opening-0101/build/p8-rack/';
export const V=T.Vector3;
export function foundry(){
  const doc=new Document(), scene=doc.createScene(),buf=doc.createBuffer(),materials=new Map();
  function cast(name,g,color,metal=.38,rough=.61,extras={}){
    const mesh=doc.createMesh(name),p=doc.createPrimitive();
    const key=[color,metal,rough].join();
    if(!materials.has(key)) materials.set(key,doc.createMaterial(String(color))
      .setBaseColorFactor([...new T.Color(color).toArray(),1]).setMetallicFactor(metal).setRoughnessFactor(rough));
    p.setMaterial(materials.get(key));
    for(const [key,attr] of Object.entries(g.attributes)){
      if(key==='uv')continue;
      const a=doc.createAccessor().setBuffer(buf).setType(attr.itemSize===1?'SCALAR':'VEC'+attr.itemSize).setArray(attr.array);
      p.setAttribute(key==='bend'?'_BEND':key==='color'?'COLOR_0':key.toUpperCase(),a);
    }
    mesh.addPrimitive(p);
    scene.addChild(doc.createNode(name).setMesh(mesh).setExtras(extras));
  }
  async function save(path){await mkdir(dirname(path),{recursive:true});await new NodeIO().write(path,doc);}
  return {cast,save,doc,scene};
}
export function join(parts){
  const data=[];
  for(const part of parts){
    const g=part.index?part.toNonIndexed():part;
    for(const x of g.attributes.position.array)data.push(x);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(data,3));g.computeVertexNormals();
  return g;
}
export function pipe(points,r,n=6,steps=points.length-1){
  return new T.TubeGeometry(new T.CatmullRomCurve3(points.map(v=>new V(...v))),steps,r,n);
}
